import { authenticateWidget, widgetErrorResponse } from "@/lib/widgets/auth";
import { parseQuery, json, ok, n } from "@/lib/widgets/respond";
import { envelope, periodBounds, money, num } from "@/lib/widgets/contract";

// Widget 2 — Cash Flow.
// Current cash position, A/R + A/P, overdue receivables, and a derived runway.
export const dynamic = "force-dynamic";
export const runtime = "nodejs";

type Billing = { outstanding: number; billed: number; unbilled: number; overdue: number; count: number; open_bills: number };
type Cash = { total: number; accounts: Array<{ code: string; name: string; balance: number }>; as_of: string | null };
type Payables = { outstanding: number; pending: number; approved: number; count: number };
type CashflowRow = { month: string; cash_out: number | string };

export async function GET(req: Request) {
  try {
    const { unit, period } = parseQuery(req, "company");
    const { role, supabase } = await authenticateWidget(req);
    const b = periodBounds(period);

    const [cashRes, arRes, apRes, cfRes] = await Promise.all([
      supabase.rpc("ceo_cash_position"),
      supabase.rpc("billing_summary"),
      supabase.rpc("ceo_payables"),
      supabase.rpc("report_monthly_cashflow"),
    ]);

    const cash = (ok(cashRes, "cash") ?? {}) as Partial<Cash>;
    const ar = (ok(arRes, "billing") ?? {}) as Partial<Billing>;
    const ap = (ok(apRes, "payables") ?? {}) as Partial<Payables>;
    const cf = (ok(cfRes, "cashflow") ?? []) as CashflowRow[];

    // Runway = total cash ÷ average monthly cash-out over the last 3 COMPLETE
    // months (exclude the current partial month so a mid-month dip isn't noise).
    const nowKey = b.monthKey;
    const completed = cf
      .filter((r) => String(r.month).slice(0, 7) < nowKey)
      .sort((a, z) => String(a.month).localeCompare(String(z.month)))
      .slice(-3)
      .map((r) => Number(r.cash_out ?? 0))
      .filter((x) => x > 0);
    const avgBurn = completed.length ? completed.reduce((s, x) => s + x, 0) / completed.length : null;
    const totalCash = n(cash.total);
    const runwayMonths =
      totalCash != null && avgBurn && avgBurn > 0 ? Math.round((totalCash / avgBurn) * 10) / 10 : null;

    const data = {
      cash_position: money(totalCash, "actual"),
      cash_as_of: cash.as_of ?? null,
      accounts: (cash.accounts ?? []).map((a) => ({ code: a.code, name: a.name, balance: money(a.balance, "actual") })),
      receivables: {
        outstanding: money(n(ar.outstanding), "outstanding"),
        billed: money(n(ar.billed), "outstanding"),
        unbilled: money(n(ar.unbilled), "outstanding"),
        overdue: money(n(ar.overdue), "outstanding"),
        count: num(n(ar.count), "count"),
        open_bills: num(n(ar.open_bills), "count"),
      },
      payables: {
        // "approved" matches the web app's headline "Total payable".
        approved: money(n(ap.approved), "outstanding"),
        pending_approval: money(n(ap.pending), "outstanding"),
        total_outstanding: money(n(ap.outstanding), "outstanding"),
        count: num(n(ap.count), "count"),
        overdue: null as null, // payments have no due date — overdue A/P is not computable
      },
      runway: {
        months: num(runwayMonths, "projected"),
        avg_monthly_burn: money(avgBurn, "projected"),
        basis: "avg cash-out, last 3 complete months",
      },
      deep_link: "/dashboard/finance/accounts",
    };

    const notes = [
      "Receivables are B2B juice only (billing_summary).",
      "Payables = payments queue; no due date exists, so overdue A/P is not available.",
      "Runway is a projection from recent burn, not a committed forecast.",
    ];
    return json(envelope("cash_flow", { tier: role, unit, period, period_label: b.label, notes }, data));
  } catch (e) {
    return widgetErrorResponse(e);
  }
}
