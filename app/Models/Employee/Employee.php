<?php

namespace App\Models\Employee;

use App\Enums\Employee\EmployeeStatus;
use App\Models\Concerns\RecordsActors;
use App\Models\Permission\GroupRole;
use App\Models\User;
use App\Support\SuperAdmins;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\BelongsToMany;
use Illuminate\Database\Eloquent\Relations\HasMany;
use Illuminate\Database\Eloquent\Relations\HasOne;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Storage;

class Employee extends Model
{
    use RecordsActors;

    /** The longest employee code the form and the import accept; the column itself is wider. */
    public const CODE_MAX = 10;

    /** English letters, digits and hyphens, with at least one letter or digit; D stops $ from allowing a final line break. */
    public const CODE_PATTERN = '/^(?=.*[A-Za-z0-9])[A-Za-z0-9-]+$/D';

    // Set by rememberSuperAdmin()
    private ?bool $superAdminFlag = null;

    protected $fillable = [
        'code', 'first_name', 'last_name', 'first_name_th', 'last_name_th', 'photo_path',
        'department_id', 'section_id', 'position_id',
        'manager_id', 'email', 'phone', 'username',
        'joined_at', 'status', 'resign_reason', 'last_day',
    ];

    /**
     * An empty string is not an address — it is a blank field. The unique index on `email`
     * would read two of them as the same value and refuse the second employee, so blank has
     * to reach the database as NULL (which a unique index lets repeat). Normalising on the
     * model rather than at each caller is what keeps that true for every write path.
     */
    public function setEmailAttribute(?string $value): void
    {
        $this->attributes['email'] = blank($value) ? null : trim($value);
    }

    /** Same reason as email: the username mirror is unique too, so blank has to mean NULL. */
    public function setUsernameAttribute(?string $value): void
    {
        $this->attributes['username'] = blank($value) ? null : trim($value);
    }

    /** Composed full name (EN) for display — first + last. */
    public function getNameAttribute(): string
    {
        return trim(($this->first_name ?? '').' '.($this->last_name ?? ''));
    }

    /** Composed full Thai name for display, or null when no Thai name is set. */
    public function getNameThAttribute(): ?string
    {
        $th = trim(($this->first_name_th ?? '').' '.($this->last_name_th ?? ''));

        return $th !== '' ? $th : null;
    }

    /**
     * Authenticated URL of the employee photo (private disk), or null when none
     * uploaded.
     *
     * The route is /files/employees/{id}/photo whatever the photo happens to be,
     * and the response is cached for five minutes — so replacing a photo left the
     * browser showing the old bytes from an unchanged URL. The `v` tag is derived
     * from the stored filename, which is random per upload: a new photo yields a
     * new URL and a fresh fetch, while an unchanged photo keeps its URL and stays
     * cached.
     */
    public function getPhotoUrlAttribute(): ?string
    {
        if (! $this->photo_path) {
            return null;
        }

        return route('files.employee-photo', ['employee' => $this, 'v' => substr(sha1($this->photo_path), 0, 8)], false);
    }

    protected function casts(): array
    {
        return [
            'joined_at' => 'date',
            'last_day' => 'date',
            'status' => EmployeeStatus::class,
        ];
    }

    protected static function booted(): void
    {
        static::creating(function (Employee $employee) {
            if (blank($employee->code)) {
                $employee->code = static::nextFreeCode();
            }
        });

        // Every delete path takes the photo file with it, once the delete commits
        static::deleting(function (Employee $employee) {
            $photoPath = $employee->photo_path;
            if ($photoPath) {
                DB::afterCommit(fn () => Storage::disk('local')->delete($photoPath));
            }
        });
    }

    public function groupRoles(): BelongsToMany
    {
        return $this->belongsToMany(GroupRole::class, 'group_role_employee');
    }

    /**
     * The next EMP-#### nobody holds.
     *
     * Counting from `max(id)` is only a starting point, never an answer: the moment
     * anybody types a code in by hand — the CSV import does exactly that — the numbers
     * and the ids drift apart, and the next one along can already be taken. Stepping
     * over what exists is what stops that from reaching the database as a unique-key
     * violation, which the caller has no way to report against a row.
     *
     * @param  array<string, true>  $reserved  extra upper-cased codes to treat as taken
     *                                         (codes about to be written in the same run)
     */
    public static function nextFreeCode(array $reserved = []): string
    {
        return static::nextFreeCodes(1, $reserved)[0];
    }

    /**
     * The next $count free codes in order, resolved in ONE query — what a bulk import
     * needs, so 500 new employees do not cost 500 scans of the code column.
     *
     * @param  array<string, true>  $reserved  upper-cased codes to treat as taken
     * @return list<string>
     */
    public static function nextFreeCodes(int $count, array $reserved = []): array
    {
        $taken = static::query()->where('code', 'like', 'EMP-%')->pluck('code')
            ->mapWithKeys(fn (string $code) => [strtoupper($code) => true])
            ->all() + $reserved;

        $next = (static::max('id') ?? 1040) + 1;
        $codes = [];
        while (count($codes) < $count) {
            while (isset($taken['EMP-'.$next])) {
                $next++;
            }
            $codes[] = 'EMP-'.$next;
            $taken['EMP-'.$next] = true;
        }

        return $codes;
    }

    /** The login account linked to this employee, or null if none. */
    public function user(): HasOne
    {
        return $this->hasOne(User::class);
    }

    /**
     * Backwards-compatible accessor for the linked login account. Delegates to
     * the user() FK relation. Null for employees with no system account.
     */
    public function linkedUser(): ?User
    {
        return $this->user;
    }

    /** True when only a Super admin may manage this employee, see SuperAdmins::protectsEmployee(). */
    public function isSuperAdmin(): bool
    {
        return $this->superAdminFlag ?? SuperAdmins::protectsEmployee($this);
    }

    /** Stores a flag read in bulk by SuperAdmins::protectedEmployeeIds(), so lists skip the per-row query. */
    public function rememberSuperAdmin(bool $isSuperAdmin): void
    {
        $this->superAdminFlag = $isSuperAdmin;
    }

    /**
     * The person has left for good — resigned AND their last working day is behind them.
     *
     * This is what closes their login account (LoginRequest at the door,
     * BlockResignedEmployees on every request after it), so the two must read one rule:
     * a resignation recorded today for a last day next month must NOT lock somebody out
     * of the system they still work in. The block starts the day AFTER the last day, so
     * the last day itself is an ordinary working day.
     *
     * No last day recorded means the resignation carried no notice period, and access
     * ends with it.
     *
     * NOT the rule the approval chain uses. WorkflowResolverService::canHoldAStep() passes
     * over anybody whose status is Resigned from the moment it is recorded, so a request
     * routes to their replacement straight away — the two differ on purpose, and neither
     * should be "corrected" to match the other.
     */
    public function hasLeft(): bool
    {
        return $this->status === EmployeeStatus::Resigned
            && ($this->last_day === null || $this->last_day->isBefore(today()));
    }

    /** Why this employee cannot sign an approval step: 'left', 'no_account', or null when they can. */
    public function approvalBlock(): ?string
    {
        if ($this->hasLeft()) {
            return 'left';
        }

        return $this->user === null ? 'no_account' : null;
    }

    public function department(): BelongsTo
    {
        return $this->belongsTo(Department::class);
    }

    /** The section (หน่วยงาน) this employee belongs to, or null if unassigned. */
    public function section(): BelongsTo
    {
        return $this->belongsTo(Section::class);
    }

    public function position(): BelongsTo
    {
        return $this->belongsTo(Position::class);
    }

    /** This employee's direct manager (null at the top of the tree). */
    public function manager(): BelongsTo
    {
        return $this->belongsTo(Employee::class, 'manager_id');
    }

    /** Employees who report directly to this one. */
    public function subordinates(): HasMany
    {
        return $this->hasMany(Employee::class, 'manager_id');
    }

    /**
     * True when $other sits somewhere below this employee in the reporting tree
     * (used to reject a manager assignment that would create a cycle). Walks up
     * from $other; a repeat id ends the walk defensively.
     */
    public function isAncestorOf(Employee $other): bool
    {
        $seen = [];
        $current = $other->manager;
        while ($current !== null && ! in_array($current->id, $seen, true)) {
            if ($current->id === $this->id) {
                return true;
            }
            $seen[] = $current->id;
            $current = $current->manager;
        }

        return false;
    }
}
