import crypto from "crypto";

// Mint a short-lived Supabase-compatible JWT for a given user, signed with the
// project's JWT secret (HS256). SERVER-ONLY. The secret lives in
// SUPABASE_JWT_SECRET (Netlify env) and is NEVER sent to the phone — the widget
// only ever holds its own opaque widget token.
//
// The minted token has role "authenticated" and sub = user id, so PostgREST /
// RLS / current_user_role() treat the request exactly as that logged-in user.
// TTL is deliberately tiny (default 120s): just long enough to serve one
// widget refresh.

const b64url = (buf: Buffer | string) =>
  Buffer.from(buf).toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");

export function mintUserJwt(userId: string, ttlSeconds = 120): string {
  const secret = process.env.SUPABASE_JWT_SECRET;
  if (!secret) {
    throw new Error("SUPABASE_JWT_SECRET is not set — add it (Supabase → Settings → API → JWT Secret) to the deploy env.");
  }
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "";
  const now = Math.floor(Date.now() / 1000);
  const header = { alg: "HS256", typ: "JWT" };
  const payload = {
    sub: userId,
    role: "authenticated",
    aud: "authenticated",
    iss: url ? `${url}/auth/v1` : undefined,
    iat: now,
    exp: now + ttlSeconds,
  };
  const head = b64url(JSON.stringify(header));
  const body = b64url(JSON.stringify(payload));
  const data = `${head}.${body}`;
  const sig = b64url(crypto.createHmac("sha256", secret).update(data).digest());
  return `${data}.${sig}`;
}

// SHA-256 hex of a plaintext widget token — must match the Postgres side
// (encode(digest(token,'sha256'),'hex')).
export function hashToken(token: string): string {
  return crypto.createHash("sha256").update(token).digest("hex");
}
