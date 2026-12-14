import Link from "next/link";
import { redirect } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { createClient } from "@/lib/supabase/server";
import { OWNER_PARTNER, hasRole, type Role } from "@/lib/roles";
import { formatPHP, formatDate } from "@/lib/utils";

const nn = (v: unknown): number => Number(v ?? 0) || 0;
const pctOf = (profit: number, net: number): string => (net > 0 ? `${((profit / net) * 100).toFixed(1)}%` : "—");

type PnlLine = {
  line_group: string;
  item_type: string;
  qty: number | string;
  gross_revenue: number | string;
  discount: number | string;
  net_revenue: number | string;
  unit_cost: number | string;
  cogs: number | string;
  profit: number | string;
  margin: number | string | null;
};

export default async function PosShiftPnlPage({ params }: { params: { shiftId: string } }) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/login");

  const { data: roleRow } = await supabase
    .from("user_roles")
    .select("role")
    .eq("user_id", user.id)
    .single();
  const role = (roleRow?.role as Role | null) ?? null;
  if (!hasRole(role, OWNER_PARTNER)) redirect("/dashboard");

  const { data: shift } = await supabase
    .from("pos_shifts")
    .select("id, external_id, shift_date, event_name, staff_name, opened_at, closed_at, opening_cash, closing_cash")
    .eq("id", params.shiftId)
    .is("deleted_at", null)
    .maybeSingle();

  if (!shift) {
    return (
      <div className="space-y-6">
        <Link href="/dashboard/finance/pos" className="inline-flex items-center gap-1.5 text-sm text-inkSoft hover:text-ink">
          <ArrowLeft className="w-4 h-4" /> Back to POS
        </Link>
        <p className="text-sm text-inkSoft">Shift not found.</p>
      </div>
    );
  }

  const [{ data: pnlData }, { data: listData }] = await Promise.all([
    supabase.rpc("pos_shift_pnl", { p_shift_id: params.shiftId }),
    supabase.rpc("pos_shift_list", { p_from: shift.shift_date, p_to: shift.shift_date }),
  ]);
  const lines = (pnlData ?? []) as PnlLine[];
  const roll = ((listData ?? []) as Array<Record<string, unknown>>).find((r) => r.shift_id === params.shiftId);

  const tNet = lines.reduce((s, l) => s + nn(l.net_revenue), 0);
  const tCogs = lines.reduce((s, l) => s + nn(l.cogs), 0);
  const tProfit = tNet - tCogs;
  const tDiscount = lines.reduce((s, l) => s + nn(l.discount), 0);

  const openingCash = nn(shift.opening_cash);
  const cashSales = nn(roll?.cash_sales);
  const expectedCash = roll?.expected_cash == null ? null : nn(roll.expected_cash);
  const closingCash = shift.closing_cash == null ? null : nn(shift.closing_cash);
  const variance = roll?.cash_variance == null ? null : nn(roll.cash_variance);

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between gap-2">
        <Link href="/dashboard/finance/pos" className="inline-flex items-center gap-1.5 text-sm text-inkSoft hover:text-ink">
          <ArrowLeft className="w-4 h-4" /> Back to POS
        </Link>
        <Link
          href={`/dashboard/pos/sessions/${shift.id}`}
          className="text-xs text-berry hover:underline whitespace-nowrap"
        >
          Stock reconciliation →
        </Link>
      </div>

      <div>
        <h1 className="font-serif font-bold text-2xl text-ink">{shift.event_name ?? "POS shift"}</h1>
        <p className="text-sm text-inkSoft mt-1">
          {shift.external_id} · {formatDate(shift.shift_date)} · opened by {shift.staff_name ?? "—"}
          {shift.closed_at ? "" : " · still open"}
        </p>
      </div>

      {/* KPIs */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <Kpi label="Net revenue" value={formatPHP(tNet)} tone="leaf" />
        <Kpi label="COGS" value={formatPHP(tCogs)} tone="coral" />
        <Kpi label="Gross profit" value={formatPHP(tProfit)} tone="berry" />
        <Kpi label="Margin" value={pctOf(tProfit, tNet)} tone="berry" />
      </div>

      {/* Per-line P&L */}
      <div className="bg-white border border-border rounded-lg shadow-card overflow-hidden">
        <div className="px-4 py-2.5 border-b border-border bg-cream/40">
          <h2 className="text-sm font-semibold text-ink">Profit by line</h2>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-cream/60 text-inkSoft">
              <tr>
                <th className="px-3 py-2 text-left font-semibold">Product / batch</th>
                <th className="px-3 py-2 text-right font-semibold">Qty</th>
                <th className="px-3 py-2 text-right font-semibold">Unit price</th>
                <th className="px-3 py-2 text-right font-semibold">Unit cost</th>
                <th className="px-3 py-2 text-right font-semibold">Revenue</th>
                <th className="px-3 py-2 text-right font-semibold">COGS</th>
                <th className="px-3 py-2 text-right font-semibold">Profit</th>
                <th className="px-3 py-2 text-right font-semibold">Margin</th>
              </tr>
            </thead>
            <tbody>
              {lines.length === 0 ? (
                <tr>
                  <td colSpan={8} className="px-3 py-8 text-center text-sm text-inkSoft">
                    No sales recorded on this shift.
                  </td>
                </tr>
              ) : (
                lines.map((l, i) => {
                  const qty = nn(l.qty);
                  const unitPrice = qty > 0 ? nn(l.net_revenue) / qty : 0;
                  return (
                    <tr key={`${l.line_group}-${i}`} className="border-t border-border">
                      <td className="px-3 py-2 font-medium">{l.line_group}</td>
                      <td className="px-3 py-2 text-right font-mono tabular-nums">{qty.toLocaleString()}</td>
                      <td className="px-3 py-2 text-right font-mono tabular-nums text-inkSoft">{formatPHP(unitPrice)}</td>
                      <td className="px-3 py-2 text-right font-mono tabular-nums text-inkSoft">{formatPHP(nn(l.unit_cost))}</td>
                      <td className="px-3 py-2 text-right font-mono tabular-nums text-leaf">{formatPHP(nn(l.net_revenue))}</td>
                      <td className="px-3 py-2 text-right font-mono tabular-nums text-coral">{formatPHP(nn(l.cogs))}</td>
                      <td className={`px-3 py-2 text-right font-mono tabular-nums font-semibold ${nn(l.profit) < 0 ? "text-coral" : ""}`}>
                        {formatPHP(nn(l.profit))}
                      </td>
                      <td className="px-3 py-2 text-right font-mono tabular-nums text-inkSoft">
                        {l.margin == null ? "—" : `${(nn(l.margin) * 100).toFixed(1)}%`}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
            {lines.length > 0 ? (
              <tfoot>
                <tr className="border-t-2 border-border bg-cream/40 font-semibold">
                  <td className="px-3 py-2.5" colSpan={4}>
                    Total{tDiscount > 0 ? ` (after ${formatPHP(tDiscount)} discounts/freebies)` : ""}
                  </td>
                  <td className="px-3 py-2.5 text-right font-mono tabular-nums text-leaf">{formatPHP(tNet)}</td>
                  <td className="px-3 py-2.5 text-right font-mono tabular-nums text-coral">{formatPHP(tCogs)}</td>
                  <td className="px-3 py-2.5 text-right font-mono tabular-nums">{formatPHP(tProfit)}</td>
                  <td className="px-3 py-2.5 text-right font-mono tabular-nums text-inkSoft">{pctOf(tProfit, tNet)}</td>
                </tr>
              </tfoot>
            ) : null}
          </table>
        </div>
      </div>

      {/* Cash reconciliation */}
      <div className="bg-white border border-border rounded-lg shadow-card p-5 max-w-md space-y-2">
        <h2 className="text-sm font-semibold text-ink mb-1">Cash</h2>
        <CashRow label="Opening float" value={formatPHP(openingCash)} />
        <CashRow label="Cash sales" value={formatPHP(cashSales)} />
        <CashRow label="Expected in drawer" value={expectedCash == null ? "—" : formatPHP(expectedCash)} strong />
        <CashRow label="Counted at close" value={closingCash == null ? "—" : formatPHP(closingCash)} />
        <CashRow
          label="Variance"
          value={variance == null ? "—" : `${variance > 0 ? "+" : ""}${formatPHP(variance)}`}
          tone={variance == null ? undefined : Math.abs(variance) < 1 ? "muted" : variance < 0 ? "coral" : "leaf"}
          strong
        />
      </div>
    </div>
  );
}

function Kpi({ label, value, tone }: { label: string; value: string; tone: string }) {
  const color = tone === "leaf" ? "text-leaf" : tone === "coral" ? "text-coral" : tone === "berry" ? "text-berry" : "text-ink";
  return (
    <div className="bg-white border border-border rounded-lg shadow-card px-4 py-3">
      <div className="text-[11px] uppercase tracking-smallcaps font-semibold text-inkSoft">{label}</div>
      <div className={`text-xl font-bold mt-0.5 font-mono tabular-nums ${color}`}>{value}</div>
    </div>
  );
}

function CashRow({ label, value, strong, tone }: { label: string; value: string; strong?: boolean; tone?: string }) {
  const color =
    tone === "coral" ? "text-coral" : tone === "leaf" ? "text-leaf" : tone === "muted" ? "text-inkSoft" : "text-ink";
  return (
    <div className="flex items-center justify-between text-sm">
      <span className="text-inkSoft">{label}</span>
      <span className={`font-mono tabular-nums ${color} ${strong ? "font-semibold" : ""}`}>{value}</span>
    </div>
  );
}
