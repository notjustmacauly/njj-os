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

export function GenerateBillsButton() {
  const router = useRouter();
  const toast = useToast();
  const [open, setOpen] = React.useState(false);
  const [billDate, setBillDate] = React.useState(todayManila());
  const [preview, setPreview] = React.useState<GenResult | null>(null);
  const [loading, setLoading] = React.useState(false);
  const [busy, setBusy] = React.useState(false);

  const loadPreview = React.useCallback(async (date: string) => {
    setLoading(true);
    setPreview(null);
    const supabase = createClient();
    const { data, error } = await supabase.rpc("generate_period_bills", {
      p_bill_date: date,
      p_commit: false,
    });
    setLoading(false);
    if (error) {
      toast.push(error.message || "Couldn't preview the run", "error");
      return;
    }
    setPreview(data as unknown as GenResult);
  }, [toast]);

  React.useEffect(() => {
    if (open) loadPreview(billDate);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, billDate]);

  const total = preview?.partners.reduce((s, p) => s + Number(p.subtotal), 0) ?? 0;
  const count = preview?.partner_count ?? 0;

  async function commit() {
    setBusy(true);
    const supabase = createClient();
    const { error } = await supabase.rpc("generate_period_bills", {
      p_bill_date: billDate,
      p_commit: true,
    });
    setBusy(false);
    if (error) {
      toast.push(error.message || "Couldn't create drafts", "error");
      return;
    }
    toast.push(
      `${count} draft bill${count === 1 ? "" : "s"} created — awaiting your approval`,
      "success",
    );
    setOpen(false);
    router.refresh();
  }

  return (
    <>
      <Button size="sm" onClick={() => setOpen(true)}>
        Generate bills for this period
      </Button>

      <Modal
        open={open}
        onClose={() => {
          if (!busy) setOpen(false);
        }}
        title="Generate period bills"
        description="Drafts one bill per partner for deliveries received in the billing window. Nothing is sent — you approve each draft after."
        footer={
          <>
            <Button variant="ghost" size="sm" onClick={() => setOpen(false)} disabled={busy}>
              Cancel
            </Button>
            <Button size="sm" onClick={commit} disabled={busy || loading || count === 0}>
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
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="space-y-1">
              <Label htmlFor="rundate">Run date</Label>
              <DateInput
                id="rundate"
                value={billDate}
                onChange={(e) => setBillDate(e.target.value)}
                disabled={busy}
              />
              <p className="text-[11px] text-inkSoft">
                The 15th bills the 29th–12th window; the 30th bills the 13th–28th.
              </p>
            </div>
            {preview ? (
              <div className="rounded-lg border border-border bg-cream/40 p-3">
                <div className="text-[10px] uppercase tracking-smallcaps font-semibold text-inkSoft">
                  Billing window
                </div>
                <div className="text-sm font-semibold text-ink mt-0.5">
                  {formatDate(preview.period_start)} – {formatDate(preview.period_end)}
                </div>
                <div className="text-xs text-inkSoft mt-1">
                  {count} partner{count === 1 ? "" : "s"} ·{" "}
                  <span className="font-mono tabular-nums">{formatPHP(total)}</span>
                </div>
              </div>
            ) : null}
          </div>

          {loading ? (
            <p className="text-sm text-inkSoft">Checking what&rsquo;s deliverable in this window…</p>
          ) : preview && count > 0 ? (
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
          ) : preview ? (
            <p className="text-sm text-inkSoft">
              No unbilled deliveries fall in this window. Nothing to draft.
            </p>
          ) : null}

          <p className="text-[11px] text-inkSoft">
            Each draft is Net 15 and lands under &ldquo;Awaiting approval&rdquo; below. Re-running the
            same window is safe — it won&rsquo;t double-bill orders already on a draft.
          </p>
        </div>
      </Modal>
    </>
  );
}
