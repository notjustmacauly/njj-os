import { authenticateWidget, widgetErrorResponse } from "@/lib/widgets/auth";
import { parseQuery, json, ok, n } from "@/lib/widgets/respond";
import { envelope, periodBounds } from "@/lib/widgets/contract";

// Widget 6 — Management Alerts.
// Pending approvals, overdue tasks, overdue receivables, low inventory, and
// target-pace deviations. Reuses get_daily_briefing() for the counts.
export const dynamic = "force-dynamic";
export const runtime = "nodejs";

type Chip = { label: string; href: string; count: number; accent?: string; hint?: string };
type LowStock = { code: string; name: string; remaining: number; unit: string };
type Briefing = { data?: { needs_you?: Chip[]; watch_outs?: Chip[]; low_stock?: LowStock[] } };
type ProfitRow = { month: string; revenue: number | string };
type Njf = { revenue: number };
type SoldRow = { cans_total: number | string };
type TargetRow = { unit: string; revenue_target: number | null; units_target: number | null };

type Alert = { severity: "action" | "warning" | "info"; label: string; value: string | number | null; href: string };

export async function GET(req: Request) {
  try {
    const { period } = parseQuery(req, "company");
    const { role, supabase } = await authenticateWidget(req);
    const b = periodBounds(period);

    const [briefRes, profitRes, njfRes, soldRes, targetRes] = await Promise.all([
      supabase.rpc("get_daily_briefing", { p_force: true }),
      supabase.rpc("report_monthly_profit"),
      supabase.rpc("ceo_njf_revenue", { p_from: b.from, p_to: b.to }),
      supabase.rpc("ceo_units_sold", { p_from: b.from, p_to: b.to }),
      supabase.rpc("get_unit_targets", { p_month: b.from }),
    ]);

    const brief = (ok(briefRes, "briefing") ?? {}) as Briefing;
    const d = brief.data ?? {};
    const alerts: Alert[] = [];

    // Pending approvals / payouts (payments have no due date, so these stand in
    // for "overdue payments": money cleared or awaiting your action).
    for (const c of d.needs_you ?? []) {
      if ((c.count ?? 0) > 0) alerts.push({ severity: "action", label: c.label, value: c.count, href: c.href });
    }
    // Overdue tasks / receivables / unpaid orders.
    for (const c of d.watch_outs ?? []) {
      if ((c.count ?? 0) > 0) alerts.push({ severity: "warning", label: c.label, value: c.count, href: c.href });
    }
    // Low inventory.
    for (const s of d.low_stock ?? []) {
      alerts.push({
        severity: "warning",
        label: `Low stock · ${s.name}`,
        value: `${s.remaining} ${s.unit}`,
        href: "/dashboard/inventory",
      });
    }

    // ── Target-pace deviations ──────────────────────────────────
    // Flag a unit that, at this point in the month, is tracking below 80% of
    // the straight-line pace toward its monthly target.
    const dayOfMonth = Number(b.to.slice(8, 10));
    const [y, m] = b.monthKey.split("-").map(Number);
    const daysInMonth = new Date(Date.UTC(y, m, 0)).getUTCDate();
    const elapsed = daysInMonth > 0 ? dayOfMonth / daysInMonth : 1;

    const targets = (ok(targetRes, "targets") ?? []) as TargetRow[];
    const profit = (ok(profitRes, "profit") ?? []) as ProfitRow[];
    const njf = (ok(njfRes, "njf") ?? {}) as Partial<Njf>;
    const sold = (ok(soldRes, "units_sold") ?? []) as SoldRow[];

    const njjT = targets.find((t) => t.unit === "njj");
    const njfT = targets.find((t) => t.unit === "njf");
    const njjRev = profit.find((r) => String(r.month).slice(0, 7) === b.monthKey);
    const njjRevVal = njjRev ? Number(njjRev.revenue) : null;
    const njfRevVal = n(njf.revenue);
    const njjUnits = sold.length ? sold.reduce((s, r) => s + Number(r.cans_total ?? 0), 0) : null;

    const pace = (actual: number | null, target: number | null | undefined, label: string, href: string) => {
      if (actual == null || target == null || target <= 0) return;
      const expected = target * elapsed;
      if (expected > 0 && actual < expected * 0.8) {
        const behind = Math.round((1 - actual / expected) * 100);
        alerts.push({ severity: "warning", label: `${label} ${behind}% behind pace`, value: null, href });
      }
    };
    pace(njjRevVal, njjT?.revenue_target, "NJJ revenue", "/dashboard/finance/reports?view=profit");
    pace(njjUnits, njjT?.units_target, "NJJ units", "/dashboard/finance/reports?view=profit");
    pace(njfRevVal, njfT?.revenue_target, "NJF revenue", "/dashboard/finance/revenue");

    const order = { action: 0, warning: 1, info: 2 };
    alerts.sort((a, z) => order[a.severity] - order[z.severity]);

    const data = {
      total: alerts.length,
      by_severity: {
        action: alerts.filter((a) => a.severity === "action").length,
        warning: alerts.filter((a) => a.severity === "warning").length,
      },
      alerts,
      deep_link: "/dashboard",
    };

    const notes = [
      "Payments have no due date; 'to pay out' / 'to approve' stand in for overdue payments.",
      "Deviation = tracking below 80% of straight-line pace to the monthly target.",
    ];
    return json(envelope("management_alerts", { tier: role, unit: "company", period, period_label: b.label, notes }, data));
  } catch (e) {
    return widgetErrorResponse(e);
  }
}
