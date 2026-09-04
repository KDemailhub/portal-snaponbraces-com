/**
 * Central brand configuration for every outbound email (auth + app emails).
 *
 * All values are overridable at deploy time through environment variables so
 * the brand, sender domain and links can be reconfigured without code edits.
 */

const env = (key: string, fallback: string): string => {
  try {
    const v = typeof process !== 'undefined' ? process.env?.[key] : undefined
    return v && v.trim() ? v.trim() : fallback
  } catch {
    return fallback
  }
}

/** Company name shown in subjects, headings and footers. */
export const SITE_NAME = env('EMAIL_SITE_NAME', 'Snaponbraces')

/**
 * Verified sender subdomain delegated for email (used for API lookup).
 * This must match the delegated subdomain in Lovable Cloud → Emails.
 */
export const SENDER_DOMAIN = env('EMAIL_SENDER_DOMAIN', 'info.inkd.snaponbraces.com')

/** Domain shown in the From: header. */
export const FROM_DOMAIN = env('EMAIL_FROM_DOMAIN', 'inkd.snaponbraces.com')

/** Public site the emails link back to. */
export const SITE_URL = env('EMAIL_SITE_URL', 'https://inkd.snaponbraces.com')

/** Address recipients can reply to for help. */
export const SUPPORT_EMAIL = env('EMAIL_SUPPORT_ADDRESS', `support@${FROM_DOMAIN}`)

/** Address app + auth emails are sent from. */
export const FROM_ADDRESS = `${SITE_NAME} <noreply@${FROM_DOMAIN}>`
