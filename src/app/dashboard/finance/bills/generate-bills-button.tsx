"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { Button } from "@/components/ui/button";
import { DateInput } from "@/components/ui/date-input";
import { Label } from "@/components/ui/label";
import { Modal } from "@/components/ui/modal";
import { useToast } from "@/components/ui/toast";
import { formatDate, formatPHP } from "@/lib/utils";

// Shape returned by generate_period_bills (both preview and commit).
type GenPartner = {
  partner_id: string;
  partner_name: string;
  order_count: number;
  subtotal: number;
  prior_balance: number;
  bill_id: string | null;
  bill_external_id: string | null;
};
type GenResult = {
  bill_date: string;
  period_start: string;
  period_end: string;
  committed: boolean;
  partner_count: number;
  partners: GenPartner[];
};

function todayManila(): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Manila",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
}

function ymd(y: number, m: number, d: number): string {
  return `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
}

// The two semi-monthly windows, matching the DB's own derivation:
// first half = 29th(prev month) → 12th; second half = 13th → 28th.
function firstHalf(y: number, m: number) {
  const pm = m === 1 ? 12 : m - 1;
  const py = m === 1 ? y - 1 : y;
  return { start: ymd(py, pm, 29), end: ymd(y, m, 12) };
}
function secondHalf(y: number, m: number) {
  return { start: ymd(y, m, 13), end: ymd(y, m, 28) };
}

// Default window = the one we're currently in (same day<=20 rule the old
// single run-date used), so the dialog opens on the familiar period.
function defaultWindow() {
  const [y, m, d] = todayManila().split("-").map(Number);
  return d <= 20 ? firstHalf(y, m) : secondHalf(y, m);
}

export function GenerateBillsButton() {
  const router = useRouter();
  const toast = useToast();
  const [open, setOpen] = React.useState(false);
  const dw = React.useMemo(defaultWindow, []);
  const [start, setStart] = React.useState(dw.start);
  const [end, setEnd] = React.useState(dw.end);
  const [preview, setPreview] = React.useState<GenResult | null>(null);
  const [loading, setLoading] = React.useState(false);
  const [busy, setBusy] = React.useState(false);

  const [ty, tm] = React.useMemo(() => todayManila().split("-").map(Number), []);
  const presetA = React.useMemo(() => firstHalf(ty, tm), [ty, tm]);
  const presetB = React.useMemo(() => secondHalf(ty, tm), [ty, tm]);

  const loadPreview = React.useCallback(
    async (s: string, e: string) => {
      if (!s || !e || s > e) {
        setPreview(null);
        return;
      }
      setLoading(true);
      setPreview(null);
      const supabase = createClient();
      const { data, error } = await supabase.rpc("generate_period_bills", {
        p_bill_date: todayManila(),
        p_commit: false,
        p_period_start: s,
        p_period_end: e,
      });
      setLoading(false);
      if (error) {
        toast.push(error.message || "Couldn't preview the run", "error");
        return;
      }
      setPreview(data as unknown as GenResult);
    },
    [toast],
  );

  React.useEffect(() => {
    if (open) loadPreview(start, end);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, start, end]);

  const total = preview?.partners.reduce((s, p) => s + Number(p.subtotal), 0) ?? 0;
  const count = preview?.partner_count ?? 0;
  const invalidRange = !!start && !!end && start > end;

  async function commit() {
    setBusy(true);
    const supabase = createClient();
    const { error } = await supabase.rpc("generate_period_bills", {
      p_bill_date: todayManila(),
      p_commit: true,
      p_period_start: start,
      p_period_end: end,
    });
    setBusy(false);
    if (error) {
      toast.push(error.message || "Couldn't create drafts", "error");
      return;
    }
    toast.push(`${count} draft bill${count === 1 ? "" : "s"} created — awaiting your approval`, "success");
    setOpen(false);
    router.refresh();
  }

  return (
    <>
      <Button size="sm" onClick={() => setOpen(true)}>
        Generate bills
      </Button>

      <Modal
        open={open}
        onClose={() => {
          if (!busy) setOpen(false);
        }}
        title="Generate bills"
        description="Pick the delivery window to bill. Drafts one bill per partner for deliveries received in that window. Nothing is sent — you approve each draft after."
        footer={
          <>
            <Button variant="ghost" size="sm" onClick={() => setOpen(false)} disabled={busy}>
              Cancel
            </Button>
            <Button size="sm" onClick={commit} disabled={busy || loading || invalidRange || count === 0}>
              {busy
                ? "Creating…"
                : count === 0
                  ? "Nothing to bill"
                  : `Create ${count} draft bill${count === 1 ? "" : "s"}`}
            </Button>
          </>
        }
      >
        <div className="space-y-4">
          {/* Quick presets for the standard semi-monthly windows. */}
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              disabled={busy}
              onClick={() => {
                setStart(presetA.start);
                setEnd(presetA.end);
              }}
              className="rounded-full border border-border bg-white px-3 py-1 text-xs font-medium text-ink hover:bg-cream"
            >
              {formatDate(presetA.start)} – {formatDate(presetA.end)}
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => {
                setStart(presetB.start);
                setEnd(presetB.end);
              }}
              className="rounded-full border border-border bg-white px-3 py-1 text-xs font-medium text-ink hover:bg-cream"
            >
              {formatDate(presetB.start)} – {formatDate(presetB.end)}
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="space-y-1">
              <Label htmlFor="pstart">From (delivered on/after)</Label>
              <DateInput id="pstart" value={start} onChange={(e) => setStart(e.target.value)} disabled={busy} />
            </div>
            <div className="space-y-1">
              <Label htmlFor="pend">To (delivered on/before)</Label>
              <DateInput id="pend" value={end} onChange={(e) => setEnd(e.target.value)} disabled={busy} />
            </div>
          </div>

          {invalidRange ? (
            <p className="text-sm text-coral">The “From” date must be on or before the “To” date.</p>
          ) : loading ? (
            <p className="text-sm text-inkSoft">Checking what&rsquo;s deliverable in this window…</p>
          ) : preview && count > 0 ? (
            <>
              <div className="rounded-lg border border-border bg-cream/40 p-3 text-xs text-inkSoft">
                {count} partner{count === 1 ? "" : "s"} ·{" "}
                <span className="font-mono tabular-nums">{formatPHP(total)}</span> ·{" "}
                {formatDate(preview.period_start)} – {formatDate(preview.period_end)}
              </div>
              <div className="rounded-lg border border-border overflow-hidden">
                <table className="w-full text-sm">
                  <thead className="bg-cream text-inkSoft">
                    <tr className="text-left">
                      <th className="px-3 py-2 font-semibold">Partner</th>
                      <th className="px-3 py-2 font-semibold w-20 text-right">Orders</th>
                      <th className="px-3 py-2 font-semibold w-28 text-right">Bill total</th>
                      <th className="px-3 py-2 font-semibold w-28 text-right">Prior due</th>
                    </tr>
                  </thead>
                  <tbody>
                    {preview.partners.map((p) => (
                      <tr key={p.partner_id} className="border-t border-border">
                        <td className="px-3 py-2 text-ink font-medium">{p.partner_name}</td>
                        <td className="px-3 py-2 text-right tabular-nums">{p.order_count}</td>
                        <td className="px-3 py-2 text-right font-mono tabular-nums">
                          {formatPHP(Number(p.subtotal))}
                        </td>
                        <td className="px-3 py-2 text-right font-mono tabular-nums">
                          {Number(p.prior_balance) > 0 ? (
                            <span className="text-coral">{formatPHP(Number(p.prior_balance))}</span>
                          ) : (
                            <span className="text-inkSoft">—</span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          ) : preview ? (
            <p className="text-sm text-inkSoft">No unbilled deliveries fall in this window. Nothing to draft.</p>
          ) : null}

          <p className="text-[11px] text-inkSoft">
            Each draft is Net 15 (due 15 days from today) and lands under &ldquo;Awaiting approval&rdquo; below.
            Re-running the same window is safe — it won&rsquo;t double-bill orders already on a draft.
          </p>
        </div>
      </Modal>
    </>
  );
}
