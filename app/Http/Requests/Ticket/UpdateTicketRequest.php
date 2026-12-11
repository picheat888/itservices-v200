<?php

namespace App\Http\Requests\Ticket;

use App\Enums\Ticket\TicketCategory;
use App\Models\Ticket\Ticket;
use App\Support\PhoneNumber;
use Illuminate\Contracts\Validation\ValidationRule;
use Illuminate\Foundation\Http\FormRequest;
use Illuminate\Validation\Rules\Enum;

class UpdateTicketRequest extends FormRequest
{
    /** Only the opener edits, while the case is Open (Ticket::isEditableBy). */
    public function authorize(): bool
    {
        $user = $this->user();
        $ticket = $this->route('ticket');

        return $user !== null && $ticket instanceof Ticket && $ticket->isEditableBy($user);
    }

    /** The phone as it looks on screen, so what is checked is what gets saved. */
    protected function prepareForValidation(): void
    {
        if ($this->has('callback_phone')) {
            $this->merge(['callback_phone' => PhoneNumber::cleanInput($this->input('callback_phone'))]);
        }
    }

    /**
     * Only the descriptive fields are editable — workflow fields (priority, status,
     * assignee) change through take / assign / resolve, not here. Mirrors the store rules.
     *
     * @return array<string, ValidationRule|array<mixed>|string>
     */
    public function rules(): array
    {
        return [
            'subject' => ['required', 'string', 'min:5', 'max:200'],
            'description' => ['required', 'string', 'min:10', 'max:5000'],
            'category' => ['required', new Enum(TicketCategory::class)],
            'callback_phone' => ['required', 'string', 'max:60', ...PhoneNumber::formatRules($this->route('ticket')?->callback_phone, $this->input('callback_phone'))],
        ];
    }
}
