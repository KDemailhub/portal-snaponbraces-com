function normalizeEmail(value: string | null | undefined): string | null {
  const normalized = value?.trim().toLowerCase();
  return normalized || null;
}

/**
 * A linked record has one email route: linked login profiles when available,
 * otherwise the record's contact address. The two routes are never combined.
 */
export function preferredEntityEmailRoute(
  loginEmails: Array<string | null | undefined>,
  recordEmail: string | null | undefined,
): string[] {
  const profiles = Array.from(
    new Set(loginEmails.map(normalizeEmail).filter((email): email is string => Boolean(email))),
  );
  if (profiles.length > 0) return profiles;

  const fallback = normalizeEmail(recordEmail);
  return fallback ? [fallback] : [];
}