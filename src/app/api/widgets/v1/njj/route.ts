import { authenticateWidget, widgetErrorResponse } from "@/lib/widgets/auth";
import { parseQuery, json, ok, n } from "@/lib/widgets/respond";
import { envelope, periodBounds, money, num, growthPct } from "@/lib/widgets/contract";

// Widget 4 — NotJustJuice Performance.
// Units sold (by SKU), sales target + completion %, finished-can inventory,
// revenue & gross profit.
export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const SKU_NAME: Record<string, string> = {
  PCL: "Pineapple Coconut Lime",
  ACG: "Apple Carrot Ginger",
  WPM: "Watermelon Passionfruit Mint",
};

type SoldRow = { sku_code: string; cans_orders: number | string; cans_pos: number | string; cans_total: number | string };
type StockRow = { sku_code: string; remaining: number | string };
type ProfitRow = { month: string; revenue: number | string; cogs: number | string; gross_profit: number | string };
type TargetRow = { unit: string; revenue_target: number | null; units_target: number | null };

export async function GET(req: Request) {
  try {
    const { period } = parseQuery(req, "njj");
    const { role, supabase } = await authenticateWidget(req);
    const b = periodBounds(period);

    const [soldRes, soldPrevRes, stockRes, profitRes, targetRes] = await Promise.all([
      supabase.rpc("ceo_units_sold", { p_from: b.from, p_to: b.to }),
      supabase.rpc("ceo_units_sold", { p_from: b.prevFrom, p_to: b.sameDayPrev }),
      supabase.rpc("ceo_juice_stock"),
      supabase.rpc("report_monthly_profit"),
      supabase.rpc("get_unit_targets", { p_month: b.from }),
    ]);

    const sold = (ok(soldRes, "units_sold") ?? []) as SoldRow[];
    const soldPrev = (ok(soldPrevRes, "units_sold_prev") ?? []) as SoldRow[];
    const stock = (ok(stockRes, "juice_stock") ?? []) as StockRow[];
    const profit = (ok(profitRes, "profit") ?? []) as ProfitRow[];
    const targets = (ok(targetRes, "targets") ?? []) as TargetRow[];
    const njjTarget = targets.find((t) => t.unit === "njj") ?? null;

    const sumTotal = (rows: SoldRow[]) => rows.reduce((s, r) => s + Number(r.cans_total ?? 0), 0);
    const totalSold = sold.length ? sumTotal(sold) : null;
    const totalPrev = soldPrev.length ? sumTotal(soldPrev) : null;

    const bySku = ["PCL", "ACG", "WPM"].map((code) => {
      const row = sold.find((r) => r.sku_code === code);
      const st = stock.find((r) => r.sku_code === code);
      return {
        sku: code,
        name: SKU_NAME[code],
        sold: num(row ? Number(row.cans_total) : null, "actual"),
        sold_b2b: num(row ? Number(row.cans_orders) : null, "actual"),
        sold_pos: num(row ? Number(row.cans_pos) : null, "actual"),
        on_hand: num(st ? Number(st.remaining) : null, "actual"),
      };
    });
    const onHandTotal = stock.length ? stock.reduce((s, r) => s + Number(r.remaining ?? 0), 0) : null;

    const pRow = profit.find((r) => String(r.month).slice(0, 7) === b.monthKey);

    const unitsTarget = njjTarget?.units_target ?? null;
    const completion =
      totalSold != null && unitsTarget != null && unitsTarget !== 0
        ? Math.round((totalSold / unitsTarget) * 1000) / 10
        : null;

    const data = {
      units_sold: {
        total: num(totalSold, "actual"),
        by_sku: bySku,
        growth_pct: growthPct(totalSold, totalPrev),
        growth_basis: period === "mtd" ? "same day last month" : "previous month",
      },
      target: {
        units_target: num(unitsTarget, "projected"),
        completion_pct: completion,
      },
      inventory: {
        cans_on_hand: num(onHandTotal, "actual"),
        by_sku: bySku.map((s) => ({ sku: s.sku, on_hand: s.on_hand })),
      },
      revenue: money(pRow ? Number(pRow.revenue) : null, "actual"),
      gross_profit: money(pRow ? Number(pRow.gross_profit) : null, "actual"),
      cogs: money(pRow ? Number(pRow.cogs) : null, "actual"),
      deep_link: "/dashboard/finance/reports?view=profit",
    };

    const notes = [
      "Units sold = canned SKUs (PCL/ACG/WPM); B2B Delivered/Received + POS. Cups are not counted.",
      "Revenue & gross profit are the juice operating P&L for the full month.",
    ];
    return json(envelope("njj_performance", { tier: role, unit: "njj", period, period_label: b.label, notes }, data));
  } catch (e) {
    return widgetErrorResponse(e);
  }
}
