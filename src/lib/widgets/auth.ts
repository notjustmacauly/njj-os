import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { createAdminClient } from "@/lib/supabase/admin";
import { mintUserJwt, hashToken } from "@/lib/widgets/jwt";

// Authenticate a widget request and return a Supabase client scoped to the
// token owner. SERVER-ONLY.
//
// Flow:
//   1. Read the bearer widget token (Authorization header, or ?token= fallback
//      for Scriptable configs that can't set headers easily).
//   2. Hash it and resolve owner + role via the service role (widget_token_identity).
//   3. Gate to owner/partner (same as the finance web pages).
//   4. Mint a ~2-min user JWT and build a Supabase client that acts AS that user,
//      so every existing RPC/RLS gate applies unchanged.
//
// Throws WidgetAuthError with an HTTP status for the route to translate.

export class WidgetAuthError extends Error {
  status: number;
  code: string;
  constructor(status: number, code: string, message: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

export type WidgetAuth = {
  userId: string;
  role: string;
  supabase: SupabaseClient;
};

function readToken(req: Request): string | null {
  const h = req.headers.get("authorization") ?? req.headers.get("Authorization");
  if (h && /^bearer\s+/i.test(h)) return h.replace(/^bearer\s+/i, "").trim();
  const url = new URL(req.url);
  const q = url.searchParams.get("token");
  return q && q.trim() ? q.trim() : null;
}

export async function authenticateWidget(req: Request): Promise<WidgetAuth> {
  const token = readToken(req);
  if (!token) throw new WidgetAuthError(401, "no_token", "Missing widget token.");

  const admin = createAdminClient();
  if (!admin) throw new WidgetAuthError(500, "server_misconfigured", "Service role key not configured on the server.");

  const { data, error } = await admin.rpc("widget_token_identity", { p_token_hash: hashToken(token) });
  if (error) throw new WidgetAuthError(500, "resolve_failed", "Could not resolve widget token.");

  const row = Array.isArray(data) ? data[0] : data;
  if (!row || !row.user_id) throw new WidgetAuthError(401, "invalid_token", "Widget token is invalid or revoked.");

  const role = (row.role as string | null) ?? "";
  if (!["owner", "partner"].includes(role)) {
    throw new WidgetAuthError(403, "forbidden", "This account is not allowed to view CEO widgets.");
  }

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anon = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !anon) throw new WidgetAuthError(500, "server_misconfigured", "Supabase URL/anon key not configured.");

  let jwt: string;
  try {
    jwt = mintUserJwt(row.user_id as string);
  } catch (e) {
    throw new WidgetAuthError(500, "jwt_unavailable", e instanceof Error ? e.message : "Could not mint session.");
  }

  const supabase = createClient(url, anon, {
    global: { headers: { Authorization: `Bearer ${jwt}` } },
    auth: { persistSession: false, autoRefreshToken: false },
  });

  return { userId: row.user_id as string, role, supabase };
}

// Standard JSON error response for routes.
export function widgetErrorResponse(err: unknown): Response {
  const e = err instanceof WidgetAuthError ? err : new WidgetAuthError(500, "internal", "Unexpected error.");
  return new Response(JSON.stringify({ ok: false, error: { code: e.code, message: e.message } }), {
    status: e.status,
    headers: { "content-type": "application/json", "cache-control": "no-store" },
  });
}
