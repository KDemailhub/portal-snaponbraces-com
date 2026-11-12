import { describe, expect, it } from 'vitest';
import { friendlyError, friendlyErrorText } from './friendly-error';

describe('friendlyErrorText', () => {
  it('turns a permission refusal into a plain sentence', () => {
    expect(friendlyErrorText('new row violates row-level security policy for table "invoices"'))
      .toBe("You don't have permission to do this. Ask your administrator if you need access.");
  });

  it('keeps a plain lead-in so people know which action failed', () => {
    expect(friendlyErrorText('Could not save invoice: permission denied for table invoices'))
      .toBe("Could not save invoice. You don't have permission to do this. Ask your administrator if you need access.");
  });

  it('names the missing detail for not-null failures', () => {
    expect(friendlyErrorText('null value in column "doctor_entity_id" of relation "patients" violates not-null constraint'))
      .toBe('A required detail is missing (doctor). Please fill it in and try again.');
  });

  it('explains offline failures', () => {
    expect(friendlyErrorText('TypeError: Failed to fetch'))
      .toBe("Can't reach the server. Check your internet connection and try again.");
  });

  it('leaves our own clear messages unchanged', () => {
    const own = 'Inventory is not enabled for this organisation';
    expect(friendlyErrorText(own)).toBe(own);
  });

  it('does not treat money amounts as error codes', () => {
    const own = 'Balance due is TZS 403,500 — record a payment first';
    expect(friendlyErrorText(own)).toBe(own);
  });
});

describe('friendlyError', () => {
  it('reads backend error objects with a code', () => {
    expect(friendlyError({ message: 'duplicate key value violates unique constraint "x_key"', code: '23505' }))
      .toBe('This already exists, so it was not saved a second time.');
  });

  it('returns own messages without appending the code', () => {
    expect(friendlyError({ message: 'Approve the order first', code: 'P0001' })).toBe('Approve the order first');
  });

  it('falls back when nothing readable is given', () => {
    expect(friendlyError(null)).toBe('Something went wrong. Please try again.');
  });
});
