import { authenticateWidget, widgetErrorResponse } from "@/lib/widgets/auth";
import { parseQuery, json, ok, n } from "@/lib/widgets/respond";
import { envelope, periodBounds, money, num, growthPct } from "@/lib/widgets/contract";

// Widget 1 — Executive Financial Overview.
// MTD revenue (collected cash, transfers excluded), expenses, net profit, net
// margin, 6-month trend, and growth vs the equivalent period last month.
export const dynamic = "force-dynamic";
export const runtime = "nodejs";

type FlowRow = { revenue_in: number; expenses_out: number; net: number; by_source: Record<string, number> };
type CashflowRow = { month: string; cash_in: number | string; cash_out: number | string; net: number | string };

export async function GET(req: Request) {
  try {
    const { unit, period } = parseQuery(req, "company");
    const { role, supabase } = await authenticateWidget(req);
    const b = periodBounds(period);

    const [curRes, prevRes, cfRes] = await Promise.all([
      supabase.rpc("ceo_money_flow", { p_from: b.from, p_to: b.to }),
      supabase.rpc("ceo_money_flow", { p_from: b.prevFrom, p_to: b.sameDayPrev }),
      supabase.rpc("report_monthly_cashflow"),
    ]);

    const cur = (ok(curRes, "money_flow") ?? {}) as Partial<FlowRow>;
    const prev = (ok(prevRes, "money_flow_prev") ?? {}) as Partial<FlowRow>;
    const cf = (ok(cfRes, "cashflow") ?? []) as CashflowRow[];

    const revenue = n(cur.revenue_in);
    const expenses = n(cur.expenses_out);
    const net = n(cur.net);
    const marginPct = revenue && revenue !== 0 && net != null ? Math.round((net / revenue) * 1000) / 10 : null;

    const trend = cf
      .slice()
      .sort((a, z) => String(a.month).localeCompare(String(z.month)))
      .slice(-6)
      .map((r) => ({
        month: String(r.month).slice(0, 7),
        revenue: Number(r.cash_in ?? 0),
        expenses: Number(r.cash_out ?? 0),
        net: Number(r.net ?? 0),
      }));

    const data = {
      revenue: money(revenue, "collected"),
      expenses: money(expenses, "actual"),
      net_profit: money(net, "actual"),
      net_margin_pct: num(marginPct, "actual"),
      growth: {
        revenue_pct: growthPct(revenue, n(prev.revenue_in)),
        expenses_pct: growthPct(expenses, n(prev.expenses_out)),
        net_pct: growthPct(net, n(prev.net)),
        basis: period === "mtd" ? "same day last month" : "previous month",
      },
      by_source: cur.by_source ?? null,
      trend,
      deep_link: "/dashboard/finance",
    };

    const notes = [
      "Revenue = collected cash in; internal transfers excluded.",
      "Juice accrual revenue / gross margin is in the NotJustJuice widget.",
    ];
    return json(envelope("executive_overview", { tier: role, unit, period, period_label: b.label, notes }, data));
  } catch (e) {
    return widgetErrorResponse(e);
  }
}
