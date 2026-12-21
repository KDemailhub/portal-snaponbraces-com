import { describe, expect, it } from 'vitest';
import { notificationSearchFilter } from './notification-search';

describe('notification search', () => {
  it('searches both title and message text without case sensitivity', () => {
    expect(notificationSearchFilter('  Chris Magala  ')).toBe('title.ilike."%Chris Magala%",body.ilike."%Chris Magala%"');
  });
  it('keeps punctuation inside the search value instead of adding filters', () => {
    expect(notificationSearchFilter('a,b)"')).toBe('title.ilike."%a,b)\\"%",body.ilike."%a,b)\\"%"');
  });
  it('treats wildcard characters literally', () => {
    expect(notificationSearchFilter('100%_')).toBe('title.ilike."%100\\%\\_%",body.ilike."%100\\%\\_%"');
  });
});