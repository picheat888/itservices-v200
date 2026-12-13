<?php

namespace Tests\Unit\Support;

use App\Support\TemporaryPassword;
use Illuminate\Support\Facades\Validator;
use Illuminate\Validation\Rules\Password;
use Tests\TestCase;

// TemporaryPassword meets the password policy and never opens with a character a spreadsheet reads as a formula.
class TemporaryPasswordTest extends TestCase
{
    public function test_two_hundred_passwords_meet_the_policy_and_start_with_a_letter_or_digit(): void
    {
        for ($i = 0; $i < 200; $i++) {
            $password = TemporaryPassword::generate();

            $this->assertSame(14, strlen($password));
            $this->assertMatchesRegularExpression('/^[A-Za-z2-9]/', $password);
            $this->assertDoesNotMatchRegularExpression('/[0O1lI]/', $password);
            $this->assertTrue(
                Validator::make(['p' => $password], ['p' => Password::min(8)->mixedCase()->numbers()->symbols()])->passes(),
                "Policy refused {$password}",
            );
        }
    }

    public function test_length_is_honoured(): void
    {
        $this->assertSame(20, strlen(TemporaryPassword::generate(20)));
    }
}
