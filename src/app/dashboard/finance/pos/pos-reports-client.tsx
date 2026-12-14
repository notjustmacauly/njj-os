"use client";

import * as React from "react";
import Link from "next/link";
import { createClient } from "@/lib/supabase/client";
import { Button } from "@/components/ui/button";
import { DateInput } from "@/components/ui/date-input";
import { NumberInput } from "@/components/ui/number-input";
import { useToast } from "@/components/ui/toast";
import { formatPHP, cn } from "@/lib/utils";

// ── Row types (match the reporting RPCs) ────────────────────────────────
type ShiftRow = {
  shift_id: string;
  external_id: string | null;
  shift_date: string;
  event_name: string | null;
  staff_name: string | null;
  closed: boolean;
  txn_count: number | string;
  net_revenue: number | string;
  discount: number | string;
  cogs: number | string;
  profit: number | string;
  margin: number | string | null;
  opening_cash: number | string | null;
  closing_cash: number | string | null;
  cash_sales: number | string;
  expected_cash: number | string | null;
  cash_variance: number | string | null;
};
type ProductRow = {
  line_group: string;
  item_type: string;
  sku_code: string | null;
  batch_external_id: string | null;
  qty: number | string;
  net_revenue: number | string;
  cogs: number | string;
  profit: number | string;
  margin: number | string | null;
  unit_cost: number | string;
};
type PaymentRow = {
  payment_method: string;
  txn_count: number | string;
  qty: number | string;
  gross_revenue: number | string;
  discount: number | string;
  net_revenue: number | string;
  cogs: number | string;
};
type EventRow = {
  event_id: string | null;
  event_name: string;
  shift_count: number | string;
  txn_count: number | string;
  net_revenue: number | string;
  cogs: number | string;
  profit: number | string;
  margin: number | string | null;
  first_date: string;
  last_date: string;
};
export type CupSpec = {
  size: string;
  cup_code: string;
  lid_code: string;
  juice_ml: number | string;
  ice_code: string | null;
  ice_g: number | string;
};

const n = (v: number | string | null | undefined): number => Number(v ?? 0) || 0;
const pct = (m: number | string | null | undefined): string =>
  m == null || m === "" ? "—" : `${(n(m) * 100).toFixed(1)}%`;

type Tab = "overview" | "shifts" | "events" | "products" | "cash" | "recipe";

const TABS: { key: Tab; label: string }[] = [
  { key: "overview", label: "Overview" },
  { key: "shifts", label: "Shifts" },
  { key: "events", label: "Events" },
  { key: "products", label: "Flavors & products" },
  { key: "cash", label: "Cash variance" },
  { key: "recipe", label: "Cup recipe & ice" },
];

export function PosReports({
  initialFrom,
  initialTo,
  cupSpecs,
}: {
  initialFrom: string;
  initialTo: string;
  cupSpecs: CupSpec[];
}) {
  const [from, setFrom] = React.useState(initialFrom);
  const [to, setTo] = React.useState(initialTo);
  const [tab, setTab] = React.useState<Tab>("overview");
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);

  const [shifts, setShifts] = React.useState<ShiftRow[]>([]);
  const [products, setProducts] = React.useState<ProductRow[]>([]);
  const [payments, setPayments] = React.useState<PaymentRow[]>([]);
  const [events, setEvents] = React.useState<EventRow[]>([]);

  const load = React.useCallback(async () => {
    setLoading(true);
    setError(null);
    const supabase = createClient();
    const [s, p, pay, e] = await Promise.all([
      supabase.rpc("pos_shift_list", { p_from: from, p_to: to }),
      supabase.rpc("pos_product_pnl", { p_from: from, p_to: to }),
      supabase.rpc("pos_payment_pnl", { p_from: from, p_to: to }),
      supabase.rpc("pos_event_pnl", { p_from: from, p_to: to }),
    ]);
    const firstErr = s.error || p.error || pay.error || e.error;
    if (firstErr) {
      setError(firstErr.message);
      setLoading(false);
      return;
    }
    setShifts((s.data ?? []) as ShiftRow[]);
    setProducts((p.data ?? []) as ProductRow[]);
    setPayments((pay.data ?? []) as PaymentRow[]);
    setEvents((e.data ?? []) as EventRow[]);
    setLoading(false);
  }, [from, to]);

  React.useEffect(() => {
    void load();
  }, [load]);

  // Overview totals.
  const totals = React.useMemo(() => {
    const t = { net: 0, cogs: 0, profit: 0, txns: 0, discount: 0 };
    for (const r of shifts) {
      t.net += n(r.net_revenue);
      t.cogs += n(r.cogs);
      t.profit += n(r.profit);
      t.txns += n(r.txn_count);
      t.discount += n(r.discount);
    }
    return t;
  }, [shifts]);
  const margin = totals.net > 0 ? totals.profit / totals.net : null;
  const drinkUnits = React.useMemo(
    () =>
      products
        .filter((p) => ["juice", "cup_sm", "cup_lg", "water"].includes(p.item_type))
        .reduce((s, p) => s + n(p.qty), 0),
    [products],
  );

  return (
    <div className="space-y-5">
      {/* Date range */}
      <div className="flex flex-wrap items-end gap-3 bg-white border border-border rounded-lg shadow-card px-4 py-3">
        <div className="space-y-1">
          <label className="text-[11px] uppercase tracking-smallcaps font-semibold text-inkSoft">From</label>
          <DateInput value={from} onChange={(e) => setFrom(e.target.value)} />
        </div>
        <div className="space-y-1">
          <label className="text-[11px] uppercase tracking-smallcaps font-semibold text-inkSoft">To</label>
          <DateInput value={to} onChange={(e) => setTo(e.target.value)} />
        </div>
        <div className="flex gap-1.5 pb-0.5">
          {[
            { label: "7d", days: 7 },
            { label: "30d", days: 30 },
            { label: "90d", days: 90 },
          ].map((p) => (
            <button
              key={p.label}
              type="button"
              onClick={() => {
                const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Manila" }).format(new Date());
                const d = new Date();
                d.setDate(d.getDate() - p.days);
                setFrom(new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Manila" }).format(d));
                setTo(today);
              }}
              className="text-xs px-2.5 py-1.5 rounded-md border border-border text-inkSoft hover:border-berry/50 hover:text-berry"
            >
              {p.label}
            </button>
          ))}
        </div>
        {loading ? <span className="text-xs text-inkSoft pb-1.5 ml-auto">Loading…</span> : null}
      </div>

      {error ? (
        <p className="text-sm text-coral bg-salmonBg/50 border border-coral/30 rounded-md px-3 py-2">{error}</p>
      ) : null}

      {/* Tabs */}
      <div className="flex gap-1 border-b border-border overflow-x-auto">
        {TABS.map((t) => (
          <button
            key={t.key}
            type="button"
            onClick={() => setTab(t.key)}
            className={cn(
              "px-3 py-2 text-sm font-medium whitespace-nowrap border-b-2 -mb-px transition",
              tab === t.key ? "border-berry text-berry" : "border-transparent text-inkSoft hover:text-ink",
            )}
          >
            {t.label}
          </button>
        ))}
      </div>

      {tab === "overview" ? (
        <div className="space-y-5">
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
            <Kpi label="Net revenue" value={formatPHP(totals.net)} accent="leaf" />
            <Kpi label="COGS" value={formatPHP(totals.cogs)} accent="coral" />
            <Kpi label="Gross profit" value={formatPHP(totals.profit)} accent="berry" />
            <Kpi label="Margin" value={pct(margin)} accent="berry" />
            <Kpi label="Transactions" value={totals.txns.toLocaleString()} accent="ink" />
            <Kpi label="Drinks sold" value={drinkUnits.toLocaleString()} accent="ink" />
          </div>

          <Panel title="By payment method">
            <Table
              head={["Method", "Txns", "Items", "Net revenue", "COGS", "Profit"]}
              rightFrom={1}
            >
              {payments.length === 0 ? (
                <EmptyRow cols={6} />
              ) : (
                payments.map((p) => (
                  <tr key={p.payment_method} className="border-t border-border">
                    <td className="px-3 py-2 font-medium">
                      {p.payment_method}
                      {p.payment_method === "Staff" ? (
                        <span className="text-[11px] text-inkSoft"> · freebies</span>
                      ) : null}
                    </td>
                    <Num>{n(p.txn_count).toLocaleString()}</Num>
                    <Num>{n(p.qty).toLocaleString()}</Num>
                    <Num className="text-leaf">{formatPHP(n(p.net_revenue))}</Num>
                    <Num className="text-coral">{formatPHP(n(p.cogs))}</Num>
                    <Num className="font-semibold">{formatPHP(n(p.net_revenue) - n(p.cogs))}</Num>
                  </tr>
                ))
              )}
            </Table>
            <p className="text-[11px] text-inkSoft px-3 py-2">
              Staff freebies are ₱0 revenue but still carry COGS — they show here as a cost (negative profit).
            </p>
          </Panel>

          <Panel title="Top products by profit">
            <ProductTable rows={products.slice(0, 8)} />
          </Panel>
        </div>
      ) : null}

      {tab === "shifts" ? (
        <Panel title={`Shifts (${shifts.length})`}>
          <Table
            head={["Date", "Event", "Opened by", "Txns", "Net revenue", "COGS", "Profit", "Margin", ""]}
            rightFrom={3}
          >
            {shifts.length === 0 ? (
              <EmptyRow cols={9} />
            ) : (
              shifts.map((r) => (
                <tr key={r.shift_id} className="border-t border-border hover:bg-cream/40">
                  <td className="px-3 py-2 whitespace-nowrap">{r.shift_date}</td>
                  <td className="px-3 py-2">
                    {r.event_name ?? "—"}
                    {!r.closed ? <span className="text-[11px] text-berry"> · open</span> : null}
                  </td>
                  <td className="px-3 py-2 text-inkSoft">{r.staff_name ?? "—"}</td>
                  <Num>{n(r.txn_count).toLocaleString()}</Num>
                  <Num className="text-leaf">{formatPHP(n(r.net_revenue))}</Num>
                  <Num className="text-coral">{formatPHP(n(r.cogs))}</Num>
                  <Num className="font-semibold">{formatPHP(n(r.profit))}</Num>
                  <Num className="text-inkSoft">{pct(r.margin)}</Num>
                  <td className="px-3 py-2 text-right">
                    <Link
                      href={`/dashboard/finance/pos/shifts/${r.shift_id}`}
                      className="text-xs text-berry hover:underline whitespace-nowrap"
                    >
                      Detail →
                    </Link>
                  </td>
                </tr>
              ))
            )}
          </Table>
        </Panel>
      ) : null}

      {tab === "events" ? (
        <Panel title={`Events (${events.length})`}>
          <Table
            head={["Event", "Dates", "Shifts", "Txns", "Net revenue", "COGS", "Profit", "Margin"]}
            rightFrom={2}
          >
            {events.length === 0 ? (
              <EmptyRow cols={8} />
            ) : (
              events.map((r, i) => (
                <tr key={`${r.event_id ?? "adhoc"}-${i}`} className="border-t border-border">
                  <td className="px-3 py-2 font-medium">{r.event_name}</td>
                  <td className="px-3 py-2 text-inkSoft whitespace-nowrap">
                    {r.first_date === r.last_date ? r.first_date : `${r.first_date} → ${r.last_date}`}
                  </td>
                  <Num>{n(r.shift_count).toLocaleString()}</Num>
                  <Num>{n(r.txn_count).toLocaleString()}</Num>
                  <Num className="text-leaf">{formatPHP(n(r.net_revenue))}</Num>
                  <Num className="text-coral">{formatPHP(n(r.cogs))}</Num>
                  <Num className="font-semibold">{formatPHP(n(r.profit))}</Num>
                  <Num className="text-inkSoft">{pct(r.margin)}</Num>
                </tr>
              ))
            )}
          </Table>
        </Panel>
      ) : null}

      {tab === "products" ? (
        <Panel title="Flavors, batches & products by profit">
          <ProductTable rows={products} />
          <p className="text-[11px] text-inkSoft px-3 py-2">
            Juice is costed per batch (batch cost ÷ cans produced). Cups = cup + lid + juice + ice;
            water at weighted-average purchase cost. Net revenue is after discounts and staff freebies.
          </p>
        </Panel>
      ) : null}

      {tab === "cash" ? (
        <Panel title="Cash variance by shift">
          <Table
            head={["Date", "Event", "Opening", "Cash sales", "Expected", "Counted", "Variance"]}
            rightFrom={2}
          >
            {shifts.length === 0 ? (
              <EmptyRow cols={7} />
            ) : (
              shifts.map((r) => {
                const v = r.cash_variance;
                const off = v != null && Math.abs(n(v)) >= 1;
                return (
                  <tr key={r.shift_id} className="border-t border-border">
                    <td className="px-3 py-2 whitespace-nowrap">{r.shift_date}</td>
                    <td className="px-3 py-2">{r.event_name ?? "—"}</td>
                    <Num>{formatPHP(n(r.opening_cash))}</Num>
                    <Num>{formatPHP(n(r.cash_sales))}</Num>
                    <Num>{formatPHP(n(r.expected_cash))}</Num>
                    <Num>{r.closing_cash == null ? "—" : formatPHP(n(r.closing_cash))}</Num>
                    <Num className={off ? (n(v) < 0 ? "text-coral font-semibold" : "text-leaf font-semibold") : "text-inkSoft"}>
                      {v == null ? "—" : `${n(v) > 0 ? "+" : ""}${formatPHP(n(v))}`}
                    </Num>
                  </tr>
                );
              })
            )}
          </Table>
          <p className="text-[11px] text-inkSoft px-3 py-2">
            Expected = opening float + cash sales. Variance = counted − expected. Blank variance = shift not
            closed with a cash count (e.g. auto-closed).
          </p>
        </Panel>
      ) : null}

      {tab === "recipe" ? <CupRecipeEditor initial={cupSpecs} /> : null}
    </div>
  );
}

// ── Reusable bits ───────────────────────────────────────────────────────
function Kpi({ label, value, accent }: { label: string; value: string; accent: string }) {
  const color =
    accent === "leaf" ? "text-leaf" : accent === "coral" ? "text-coral" : accent === "berry" ? "text-berry" : "text-ink";
  return (
    <div className="bg-white border border-border rounded-lg shadow-card px-4 py-3">
      <div className="text-[11px] uppercase tracking-smallcaps font-semibold text-inkSoft">{label}</div>
      <div className={cn("text-xl font-bold mt-0.5 font-mono tabular-nums", color)}>{value}</div>
    </div>
  );
}

function Panel({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="bg-white border border-border rounded-lg shadow-card overflow-hidden">
      <div className="px-4 py-2.5 border-b border-border bg-cream/40">
        <h2 className="text-sm font-semibold text-ink">{title}</h2>
      </div>
      <div className="overflow-x-auto">{children}</div>
    </div>
  );
}

function Table({
  head,
  rightFrom,
  children,
}: {
  head: string[];
  rightFrom: number;
  children: React.ReactNode;
}) {
  return (
    <table className="w-full text-sm">
      <thead className="bg-cream/60 text-inkSoft">
        <tr>
          {head.map((h, i) => (
            <th key={i} className={cn("px-3 py-2 font-semibold", i >= rightFrom ? "text-right" : "text-left")}>
              {h}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>{children}</tbody>
    </table>
  );
}

function Num({ children, className }: { children: React.ReactNode; className?: string }) {
  return <td className={cn("px-3 py-2 text-right font-mono tabular-nums", className)}>{children}</td>;
}

function EmptyRow({ cols }: { cols: number }) {
  return (
    <tr>
      <td colSpan={cols} className="px-3 py-8 text-center text-sm text-inkSoft">
        No POS sales in this range.
      </td>
    </tr>
  );
}

function ProductTable({ rows }: { rows: ProductRow[] }) {
  return (
    <Table
      head={["Product / batch", "Qty", "Unit cost", "Net revenue", "COGS", "Profit", "Margin"]}
      rightFrom={1}
    >
      {rows.length === 0 ? (
        <EmptyRow cols={7} />
      ) : (
        rows.map((p, i) => (
          <tr key={`${p.line_group}-${i}`} className="border-t border-border">
            <td className="px-3 py-2 font-medium">{p.line_group}</td>
            <Num>{n(p.qty).toLocaleString()}</Num>
            <Num className="text-inkSoft">{formatPHP(n(p.unit_cost))}</Num>
            <Num className="text-leaf">{formatPHP(n(p.net_revenue))}</Num>
            <Num className="text-coral">{formatPHP(n(p.cogs))}</Num>
            <Num className={n(p.profit) < 0 ? "text-coral font-semibold" : "font-semibold"}>
              {formatPHP(n(p.profit))}
            </Num>
            <Num className="text-inkSoft">{pct(p.margin)}</Num>
          </tr>
        ))
      )}
    </Table>
  );
}

// ── Cup recipe & ice editor (owner/partner; cup_specs RLS allows write) ──
function CupRecipeEditor({ initial }: { initial: CupSpec[] }) {
  const toast = useToast();
  const [rows, setRows] = React.useState(
    initial.map((r) => ({ ...r, juice_ml: String(n(r.juice_ml)), ice_g: String(n(r.ice_g)) })),
  );
  const [saving, setSaving] = React.useState<string | null>(null);

  async function save(size: string) {
    const row = rows.find((r) => r.size === size);
    if (!row) return;
    setSaving(size);
    const supabase = createClient();
    const { error } = await supabase
      .from("cup_specs")
      .update({
        juice_ml: Math.max(0, Number(row.juice_ml) || 0),
        ice_g: Math.max(0, Number(row.ice_g) || 0),
        ice_code: row.ice_code ?? "ICE",
      })
      .eq("size", size);
    setSaving(null);
    if (error) {
      toast.push(error.message, "error");
      return;
    }
    toast.push(`${size === "sm" ? "Small" : "Large"} cup recipe saved`, "success");
  }

  return (
    <div className="bg-white border border-border rounded-lg shadow-card p-5 space-y-4 max-w-2xl">
      <div>
        <h2 className="text-sm font-semibold text-ink">Cup recipe & ice</h2>
        <p className="text-[11px] text-inkSoft mt-1">
          How much dispenser juice and ice each cup size uses. These drive cup COGS. Ice also needs to be
          received with a cost in{" "}
          <Link href="/dashboard/inventory/receive?ingredient=ICE" className="text-berry hover:underline">
            Inventory → Receive
          </Link>{" "}
          before it shows a peso cost.
        </p>
      </div>
      {rows.map((r) => (
        <div key={r.size} className="flex flex-wrap items-end gap-3 border-t border-border pt-3">
          <div className="font-medium text-ink w-28">{r.size === "sm" ? "Small (12oz)" : "Large (16oz)"}</div>
          <div className="space-y-1">
            <label className="text-[11px] text-inkSoft">Juice (mL)</label>
            <div className="w-28">
              <NumberInput
                min="0"
                step="1"
                value={r.juice_ml}
                onChange={(e) =>
                  setRows((prev) => prev.map((x) => (x.size === r.size ? { ...x, juice_ml: e.target.value } : x)))
                }
              />
            </div>
          </div>
          <div className="space-y-1">
            <label className="text-[11px] text-inkSoft">Ice (g)</label>
            <div className="w-28">
              <NumberInput
                min="0"
                step="1"
                value={r.ice_g}
                onChange={(e) =>
                  setRows((prev) => prev.map((x) => (x.size === r.size ? { ...x, ice_g: e.target.value } : x)))
                }
              />
            </div>
          </div>
          <Button variant="ghost" onClick={() => save(r.size)} disabled={saving === r.size}>
            {saving === r.size ? "Saving…" : "Save"}
          </Button>
        </div>
      ))}
    </div>
  );
}
