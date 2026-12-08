import { authenticateWidget, widgetErrorResponse } from "@/lib/widgets/auth";
import { parseQuery, json, ok, n } from "@/lib/widgets/respond";
import { envelope, periodBounds, money, num, growthPct } from "@/lib/widgets/contract";

// Widget 3 — Business Unit Performance (NJJ + NJF).
// Revenue & profitability by unit, growth rate, and performance vs monthly target.
export const dynamic = "force-dynamic";
export const runtime = "nodejs";

type ProfitRow = { month: string; revenue: number | string; gross_profit: number | string; operating_profit: number | string };
type Njf = { revenue: number; njf_weekly: number; events: number; count: number };
type TargetRow = { unit: string; revenue_target: number | null; gross_profit_target: number | null; units_target: number | null };

const pct = (v: number | null, base: number | null) =>
  v != null && base != null && base !== 0 ? Math.round((v / base) * 1000) / 10 : null;

export async function GET(req: Request) {
  try {
    const { period } = parseQuery(req, "company");
    const { role, supabase } = await authenticateWidget(req);
    const b = periodBounds(period);

    const [profitRes, njfCurRes, njfPrevRes, targetRes] = await Promise.all([
      supabase.rpc("report_monthly_profit"),
      supabase.rpc("ceo_njf_revenue", { p_from: b.from, p_to: b.to }),
      supabase.rpc("ceo_njf_revenue", { p_from: b.prevFrom, p_to: b.sameDayPrev }),
      supabase.rpc("get_unit_targets", { p_month: b.from }),
    ]);

    const profit = (ok(profitRes, "profit") ?? []) as ProfitRow[];
    const njfCur = (ok(njfCurRes, "njf") ?? {}) as Partial<Njf>;
    const njfPrev = (ok(njfPrevRes, "njf_prev") ?? {}) as Partial<Njf>;
    const targets = (ok(targetRes, "targets") ?? []) as TargetRow[];
    const targetFor = (u: string) => targets.find((t) => t.unit === u) ?? null;

    const pRow = profit.find((r) => String(r.month).slice(0, 7) === b.monthKey);
    const pPrev = profit.find((r) => String(r.month).slice(0, 7) === b.prevMonthKey);
    const njjRev = pRow ? Number(pRow.revenue) : null;
    const njjGross = pRow ? Number(pRow.gross_profit) : null;
    const njjTarget = targetFor("njj");

    const njfRev = n(njfCur.revenue);
    const njfTarget = targetFor("njf");

    const units = [
      {
        unit: "njj",
        name: "NotJustJuice",
        revenue: money(njjRev, "actual"),
        gross_profit: money(njjGross, "actual"),
        operating_profit: money(pRow ? Number(pRow.operating_profit) : null, "actual"),
        growth_pct: growthPct(njjRev, pPrev ? Number(pPrev.revenue) : null),
        growth_basis: "previous full month",
        revenue_target: money(njjTarget?.revenue_target ?? null, "projected"),
        target_completion_pct: pct(njjRev, njjTarget?.revenue_target ?? null),
      },
      {
        unit: "njf",
        name: "NotJustFriends",
        revenue: money(njfRev, "collected"),
        gross_profit: null, // no COGS model for NJF
        operating_profit: null,
        growth_pct: growthPct(njfRev, n(njfPrev.revenue)),
        growth_basis: period === "mtd" ? "same day last month" : "previous month",
        revenue_target: money(njfTarget?.revenue_target ?? null, "projected"),
        target_completion_pct: pct(njfRev, njfTarget?.revenue_target ?? null),
        split: { weekly: money(n(njfCur.njf_weekly), "collected"), events: money(n(njfCur.events), "collected") },
      },
    ];

    const notes = [
      "NJJ = juice operating P&L (report_monthly_profit); its growth is full-month over full-month.",
      "NJF = collected, manually-logged revenue (categories njf + event); no COGS, so no gross profit.",
      "No shared-cost allocation exists between units; operating profit shown is NJJ juice ops only.",
    ];
    return json(envelope("business_units", { tier: role, unit: "company", period, period_label: b.label, notes }, { units }));
  } catch (e) {
    return widgetErrorResponse(e);
  }
}
