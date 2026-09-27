/**
 * countries.ts — ISO-3166-1 alpha-2 country list with default IANA timezones.
 *
 * Used at signup and on Profile / Team Management to pick a country, which
 * auto-fills the user's IANA timezone. Users can still override the TZ via
 * the dedicated TZ dropdown.
 *
 * Curated to ~120 commonly-used jurisdictions; the IANA value picked is the
 * country's most-populous / capital zone. Multi-zone countries (US/CA/RU/AU/BR)
 * default to the capital zone; users can switch TZ manually.
 */
export interface CountryEntry {
  code: string;   // ISO-3166-1 alpha-2
  name: string;
  tz: string;     // default IANA timezone
}

export const COUNTRIES: CountryEntry[] = [
  { code: 'AE', name: 'United Arab Emirates', tz: 'Asia/Dubai' },
  { code: 'AF', name: 'Afghanistan', tz: 'Asia/Kabul' },
  { code: 'AR', name: 'Argentina', tz: 'America/Argentina/Buenos_Aires' },
  { code: 'AT', name: 'Austria', tz: 'Europe/Vienna' },
  { code: 'AU', name: 'Australia', tz: 'Australia/Sydney' },
  { code: 'BD', name: 'Bangladesh', tz: 'Asia/Dhaka' },
  { code: 'BE', name: 'Belgium', tz: 'Europe/Brussels' },
  { code: 'BG', name: 'Bulgaria', tz: 'Europe/Sofia' },
  { code: 'BH', name: 'Bahrain', tz: 'Asia/Bahrain' },
  { code: 'BR', name: 'Brazil', tz: 'America/Sao_Paulo' },
  { code: 'CA', name: 'Canada', tz: 'America/Toronto' },
  { code: 'CH', name: 'Switzerland', tz: 'Europe/Zurich' },
  { code: 'CL', name: 'Chile', tz: 'America/Santiago' },
  { code: 'CN', name: 'China', tz: 'Asia/Shanghai' },
  { code: 'CO', name: 'Colombia', tz: 'America/Bogota' },
  { code: 'CR', name: 'Costa Rica', tz: 'America/Costa_Rica' },
  { code: 'CZ', name: 'Czechia', tz: 'Europe/Prague' },
  { code: 'DE', name: 'Germany', tz: 'Europe/Berlin' },
  { code: 'DK', name: 'Denmark', tz: 'Europe/Copenhagen' },
  { code: 'DO', name: 'Dominican Republic', tz: 'America/Santo_Domingo' },
  { code: 'EC', name: 'Ecuador', tz: 'America/Guayaquil' },
  { code: 'EE', name: 'Estonia', tz: 'Europe/Tallinn' },
  { code: 'EG', name: 'Egypt', tz: 'Africa/Cairo' },
  { code: 'ES', name: 'Spain', tz: 'Europe/Madrid' },
  { code: 'ET', name: 'Ethiopia', tz: 'Africa/Addis_Ababa' },
  { code: 'FI', name: 'Finland', tz: 'Europe/Helsinki' },
  { code: 'FR', name: 'France', tz: 'Europe/Paris' },
  { code: 'GB', name: 'United Kingdom', tz: 'Europe/London' },
  { code: 'GE', name: 'Georgia', tz: 'Asia/Tbilisi' },
  { code: 'GH', name: 'Ghana', tz: 'Africa/Accra' },
  { code: 'GR', name: 'Greece', tz: 'Europe/Athens' },
  { code: 'GT', name: 'Guatemala', tz: 'America/Guatemala' },
  { code: 'HK', name: 'Hong Kong', tz: 'Asia/Hong_Kong' },
  { code: 'HR', name: 'Croatia', tz: 'Europe/Zagreb' },
  { code: 'HU', name: 'Hungary', tz: 'Europe/Budapest' },
  { code: 'ID', name: 'Indonesia', tz: 'Asia/Jakarta' },
  { code: 'IE', name: 'Ireland', tz: 'Europe/Dublin' },
  { code: 'IL', name: 'Israel', tz: 'Asia/Jerusalem' },
  { code: 'IN', name: 'India', tz: 'Asia/Kolkata' },
  { code: 'IQ', name: 'Iraq', tz: 'Asia/Baghdad' },
  { code: 'IR', name: 'Iran', tz: 'Asia/Tehran' },
  { code: 'IS', name: 'Iceland', tz: 'Atlantic/Reykjavik' },
  { code: 'IT', name: 'Italy', tz: 'Europe/Rome' },
  { code: 'JM', name: 'Jamaica', tz: 'America/Jamaica' },
  { code: 'JO', name: 'Jordan', tz: 'Asia/Amman' },
  { code: 'JP', name: 'Japan', tz: 'Asia/Tokyo' },
  { code: 'KE', name: 'Kenya', tz: 'Africa/Nairobi' },
  { code: 'KH', name: 'Cambodia', tz: 'Asia/Phnom_Penh' },
  { code: 'KR', name: 'South Korea', tz: 'Asia/Seoul' },
  { code: 'KW', name: 'Kuwait', tz: 'Asia/Kuwait' },
  { code: 'KZ', name: 'Kazakhstan', tz: 'Asia/Almaty' },
  { code: 'LB', name: 'Lebanon', tz: 'Asia/Beirut' },
  { code: 'LK', name: 'Sri Lanka', tz: 'Asia/Colombo' },
  { code: 'LT', name: 'Lithuania', tz: 'Europe/Vilnius' },
  { code: 'LU', name: 'Luxembourg', tz: 'Europe/Luxembourg' },
  { code: 'LV', name: 'Latvia', tz: 'Europe/Riga' },
  { code: 'MA', name: 'Morocco', tz: 'Africa/Casablanca' },
  { code: 'MO', name: 'Macau', tz: 'Asia/Macau' },
  { code: 'MX', name: 'Mexico', tz: 'America/Mexico_City' },
  { code: 'MY', name: 'Malaysia', tz: 'Asia/Kuala_Lumpur' },
  { code: 'NG', name: 'Nigeria', tz: 'Africa/Lagos' },
  { code: 'NL', name: 'Netherlands', tz: 'Europe/Amsterdam' },
  { code: 'NO', name: 'Norway', tz: 'Europe/Oslo' },
  { code: 'NP', name: 'Nepal', tz: 'Asia/Kathmandu' },
  { code: 'NZ', name: 'New Zealand', tz: 'Pacific/Auckland' },
  { code: 'OM', name: 'Oman', tz: 'Asia/Muscat' },
  { code: 'PA', name: 'Panama', tz: 'America/Panama' },
  { code: 'PE', name: 'Peru', tz: 'America/Lima' },
  { code: 'PH', name: 'Philippines', tz: 'Asia/Manila' },
  { code: 'PK', name: 'Pakistan', tz: 'Asia/Karachi' },
  { code: 'PL', name: 'Poland', tz: 'Europe/Warsaw' },
  { code: 'PR', name: 'Puerto Rico', tz: 'America/Puerto_Rico' },
  { code: 'PT', name: 'Portugal', tz: 'Europe/Lisbon' },
  { code: 'PY', name: 'Paraguay', tz: 'America/Asuncion' },
  { code: 'QA', name: 'Qatar', tz: 'Asia/Qatar' },
  { code: 'RO', name: 'Romania', tz: 'Europe/Bucharest' },
  { code: 'RS', name: 'Serbia', tz: 'Europe/Belgrade' },
  { code: 'RU', name: 'Russia', tz: 'Europe/Moscow' },
  { code: 'SA', name: 'Saudi Arabia', tz: 'Asia/Riyadh' },
  { code: 'SE', name: 'Sweden', tz: 'Europe/Stockholm' },
  { code: 'SG', name: 'Singapore', tz: 'Asia/Singapore' },
  { code: 'SI', name: 'Slovenia', tz: 'Europe/Ljubljana' },
  { code: 'SK', name: 'Slovakia', tz: 'Europe/Bratislava' },
  { code: 'TH', name: 'Thailand', tz: 'Asia/Bangkok' },
  { code: 'TN', name: 'Tunisia', tz: 'Africa/Tunis' },
  { code: 'TR', name: 'Turkey', tz: 'Europe/Istanbul' },
  { code: 'TW', name: 'Taiwan', tz: 'Asia/Taipei' },
  { code: 'RW', name: 'Rwanda', tz: 'Africa/Kigali' },
  { code: 'BI', name: 'Burundi', tz: 'Africa/Bujumbura' },
  { code: 'SS', name: 'South Sudan', tz: 'Africa/Juba' },
  { code: 'TZ', name: 'Tanzania', tz: 'Africa/Dar_es_Salaam' },
  { code: 'UA', name: 'Ukraine', tz: 'Europe/Kyiv' },
  { code: 'UG', name: 'Uganda', tz: 'Africa/Kampala' },
  { code: 'US', name: 'United States', tz: 'America/New_York' },
  { code: 'UY', name: 'Uruguay', tz: 'America/Montevideo' },
  { code: 'UZ', name: 'Uzbekistan', tz: 'Asia/Tashkent' },
  { code: 'VE', name: 'Venezuela', tz: 'America/Caracas' },
  { code: 'VN', name: 'Vietnam', tz: 'Asia/Ho_Chi_Minh' },
  { code: 'ZA', name: 'South Africa', tz: 'Africa/Johannesburg' },
];

export function tzForCountry(code: string | null | undefined): string | null {
  if (!code) return null;
  const c = COUNTRIES.find(x => x.code === code.toUpperCase());
  return c?.tz ?? null;
}

export function countryName(code: string | null | undefined): string | null {
  if (!code) return null;
  const c = COUNTRIES.find(x => x.code === code.toUpperCase());
  return c?.name ?? code;
}