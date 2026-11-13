import { describe, expect, it } from 'vitest';
import { moduleLabel } from './module-labels';

describe('moduleLabel', () => {
  it('shows plain names for technical area keys', () => {
    expect(moduleLabel('crm')).toBe('Contacts');
    expect(moduleLabel('kanban')).toBe('Status Board');
    expect(moduleLabel('invoicing')).toBe('Billing');
  });

  it('turns unknown keys into words instead of showing underscores', () => {
    expect(moduleLabel('new_area')).toBe('New area');
  });
});
