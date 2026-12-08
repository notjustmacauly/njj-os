// Phone-based login for staff who have no email (e.g. the production girls).
//
// We don't use SMS one-time codes (that needs a paid SMS provider and isn't
// what was asked for). Instead each phone-login account is created in Supabase
// Auth with a SYNTHETIC email derived from the phone number, and a password.
// The staff member types her phone + password; the login form maps the phone
// to the same synthetic email behind the scenes and signs in with password.
//
// The mapping MUST be identical on both sides (account creation + login), so it
// lives here in one place.

// A non-deliverable but validly-formatted domain. Supabase's admin createUser
// accepts any well-formed address when email_confirm is set; nothing is ever
// sent here.
export const STAFF_EMAIL_DOMAIN = "phone.notjust.local";

/**
 * Normalise a Philippine mobile number to canonical digits (country code 63,
 * no spaces/punctuation). Accepts the common ways people type it:
 *   0917 123 4567  ->  639171234567
 *   +63 917 1234567 -> 639171234567
 *   9171234567     ->  639171234567
 * Returns null if it doesn't look like a usable PH mobile number.
 */
export function normalizePhone(input: string): string | null {
  if (!input) return null;
  let d = input.replace(/[^\d]/g, "");
  if (!d) return null;
  // Strip a leading international "00".
  if (d.startsWith("00")) d = d.slice(2);
  if (d.startsWith("63")) {
    // already country-coded
  } else if (d.startsWith("0")) {
    d = "63" + d.slice(1); // 0917... -> 63917...
  } else if (d.startsWith("9")) {
    d = "63" + d; // 917... -> 63917...
  }
  // A PH mobile in 63 form is 63 + 10 digits = 12 digits total.
  if (!/^639\d{9}$/.test(d)) return null;
  return d;
}

/** Pretty display form: 0917 123 4567 (from canonical 639171234567). */
export function formatPhone(canonical: string | null | undefined): string {
  if (!canonical) return "—";
  const d = canonical.replace(/[^\d]/g, "");
  const local = d.startsWith("63") ? "0" + d.slice(2) : d;
  if (local.length === 11) {
    return `${local.slice(0, 4)} ${local.slice(4, 7)} ${local.slice(7)}`;
  }
  return local;
}

/** Map a typed phone number to its synthetic login email, or null if invalid. */
export function phoneToSyntheticEmail(input: string): string | null {
  const canonical = normalizePhone(input);
  if (!canonical) return null;
  return `${canonical}@${STAFF_EMAIL_DOMAIN}`;
}

/** True if a login identifier is a phone number rather than an email. */
export function looksLikePhone(identifier: string): boolean {
  return !identifier.includes("@");
}
