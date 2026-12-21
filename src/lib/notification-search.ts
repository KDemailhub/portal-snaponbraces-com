/** Quote a literal search value for PostgREST, never treating user text as filters. */
export function notificationSearchFilter(search: string): string {
  const literal = search.trim().replace(/\\/g, '\\\\').replace(/%/g, '\\%').replace(/_/g, '\\_').replace(/"/g, '\\"');
  return `title.ilike."%${literal}%",body.ilike."%${literal}%"`;
}