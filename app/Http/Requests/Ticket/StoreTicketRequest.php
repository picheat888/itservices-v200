<?php

namespace App\Http\Requests\Ticket;

use App\Enums\Ticket\TicketCategory;
use App\Support\PhoneNumber;
use Illuminate\Contracts\Validation\ValidationRule;
use Illuminate\Foundation\Http\FormRequest;
use Illuminate\Validation\Rules\Enum;

class StoreTicketRequest extends FormRequest
{
    /** Anyone with tickets.create may raise a ticket (super bypasses). */
    public function authorize(): bool
    {
        return (bool) $this->user()?->hasPermission('tickets.create');
    }

    /** The phone as it looks on screen, so what is checked is what gets saved. */
    protected function prepareForValidation(): void
    {
        if ($this->has('callback_phone')) {
            $this->merge(['callback_phone' => PhoneNumber::cleanInput($this->input('callback_phone'))]);
        }
    }

    /**
     * Validation mirrors the create drawer: a meaningful subject and description,
     * a known category, and a callback phone the IT team can reach.
     *
     * @return array<string, ValidationRule|array<mixed>|string>
     */
    public function rules(): array
    {
        return [
            'subject' => ['required', 'string', 'min:5', 'max:200'],
            'description' => ['required', 'string', 'min:10', 'max:5000'],
            'category' => ['required', new Enum(TicketCategory::class)],
            'callback_phone' => ['required', 'string', 'max:60', 'regex:'.PhoneNumber::PATTERN],
        ];
    }
}
