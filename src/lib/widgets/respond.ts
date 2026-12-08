import type { Period, Unit, WidgetEnvelope } from "@/lib/widgets/contract";
import { WidgetAuthError } from "@/lib/widgets/auth";

// Unwrap a Supabase RPC/query result, turning a DB error into a 502 widget error
// instead of silently returning null (which would look like "no data").
export function ok<T>(res: { data: T; error: unknown }, code: string): T {
  if (res.error) {
    const msg = (res.error as { message?: string })?.message ?? "query failed";
    throw new WidgetAuthError(502, code, msg);
  }
  return res.data;
}

// Parse ?unit= and ?period= from a widget request, with safe defaults.
export function parseQuery(req: Request, defaultUnit: Unit = "company"): { unit: Unit; period: Period } {
  const url = new URL(req.url);
  const u = (url.searchParams.get("unit") ?? defaultUnit).toLowerCase();
  const p = (url.searchParams.get("period") ?? "mtd").toLowerCase();
  const unit: Unit = u === "njj" || u === "njf" ? (u as Unit) : "company";
  const period: Period = p === "last_month" ? "last_month" : "mtd";
  return { unit, period };
}

export function json<T>(env: WidgetEnvelope<T>): Response {
  return new Response(JSON.stringify(env), {
    status: 200,
    headers: { "content-type": "application/json", "cache-control": "no-store, max-age=0" },
  });
}

// Small helper: pull a numeric field out of an RPC jsonb result safely.
export function n(v: unknown): number | null {
  if (v == null) return null;
  const x = Number(v);
  return Number.isNaN(x) ? null : x;
}
