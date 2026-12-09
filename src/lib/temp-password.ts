// Temporary passwords for staff accounts are deliberately simple and
// predictable — first name + "1" (e.g. "Lynjee Cuyos" -> "Lynjee1") — so the
// owner can read them out to a staffer over the phone. They are a throwaway
// first-login credential; staff are prompted to change it under My Profile.
//
// Supabase enforces a minimum password length (6 by default), so short names
// are padded with trailing 1s.
export function tempPasswordFromName(displayName: string | null | undefined): string {
  const first = (displayName ?? "").trim().split(/\s+/)[0]?.replace(/[^A-Za-z]/g, "") ?? "";
  const base = first ? first.charAt(0).toUpperCase() + first.slice(1).toLowerCase() : "User";
  let pw = base + "1";
  while (pw.length < 6) pw += "1";
  return pw;
}
