"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Modal } from "@/components/ui/modal";
import { NumberInput } from "@/components/ui/number-input";
import { Textarea } from "@/components/ui/textarea";
import { useToast } from "@/components/ui/toast";
import { cn, formatPHP } from "@/lib/utils";
import { SKU_EMOJI } from "./pricing";
import { BOTTLES_PER_BOX } from "./stock-config";

const SKU_NAME: Record<string, string> = {
  PCL: "Pineapple",
  ACG: "Apple-Carrot",
  WPM: "Watermelon",
  WATER: "Water",
};
const SOLD_COL: Record<string, "pcl_qty" | "acg_qty" | "wpm_qty" | "water_qty"> = {
  PCL: "pcl_qty",
  ACG: "acg_qty",
  WPM: "wpm_qty",
  WATER: "water_qty",
};

type StockLine = {
  id: string;
  sku_code: string;
  batch_id: string | null;
  loaded_qty: number;
  label: string;
};

export function CloseShiftDialog({
  open,
  onClose,
  shiftId,
  expectedCash,
  forceClose = false,
  onFixFlavor,
}: {
  open: boolean;
  onClose: () => void;
  shiftId: string;
  expectedCash: number;
  /** When true, calls force_close_pos_shift (admin only) instead of close_pos_shift. */
  forceClose?: boolean;
  /** Opens the "change a sold flavor" dialog (shown when the can count is off). */
  onFixFlavor?: () => void;
}) {
  const router = useRouter();
  const toast = useToast();

  const [closingCash, setClosingCash] = React.useState("");
  const [notes, setNotes] = React.useState("");
  const [submitting, setSubmitting] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  const [lines, setLines] = React.useState<StockLine[]>([]);
  const [remaining, setRemaining] = React.useState<Record<string, string>>({});
  // Water is counted as full boxes + loose bottles (like at open); the total
  // is written into `remaining` for that line.
  const [waterParts, setWaterParts] = React.useState<Record<string, { boxes: string; loose: string }>>({});
  const [soldBySku, setSoldBySku] = React.useState<Record<string, number>>({});
  const [loadingStock, setLoadingStock] = React.useState(false);

  React.useEffect(() => {
    if (!open) return;
    setClosingCash("");
    setNotes("");
    setError(null);
    setRemaining({});
    setWaterParts({});
    if (forceClose) {
      setLines([]);
      return;
    }
    let cancelled = false;
    (async () => {
      setLoadingStock(true);
      const supabase = createClient();
      const [stockRes, soldRes] = await Promise.all([
        supabase
          .from("pos_shift_stock")
          .select("id, sku_code, batch_id, loaded_qty")
          .eq("shift_id", shiftId),
        supabase
          .from("pos_transactions")
          .select("pcl_qty, acg_qty, wpm_qty, water_qty")
          .eq("shift_id", shiftId)
          .is("deleted_at", null),
      ]);
      if (cancelled) return;

      const rawLines = (stockRes.data ?? []) as Array<{
        id: string;
        sku_code: string;
        batch_id: string | null;
        loaded_qty: number;
      }>;

      // Friendly batch labels for juice lines (so multiple batches are legible).
      const batchIds = rawLines.map((l) => l.batch_id).filter((b): b is string => !!b);
      const labelByBatch: Record<string, string> = {};
      if (batchIds.length > 0) {
        const { data: inv } = await supabase
          .from("inventory_summary")
          .select("batch_id, batch_external_id")
          .in("batch_id", batchIds);
        for (const r of (inv ?? []) as Array<{ batch_id: string; batch_external_id: string }>) {
          labelByBatch[r.batch_id] = r.batch_external_id;
        }
      }
      if (cancelled) return;

      const ordered = rawLines
        .map((l) => ({
          ...l,
          label:
            l.sku_code === "WATER"
              ? SKU_NAME.WATER
              : `${SKU_NAME[l.sku_code] ?? l.sku_code}${l.batch_id && labelByBatch[l.batch_id] ? ` · ${labelByBatch[l.batch_id]}` : ""}`,
        }))
        .sort((a, b) => skuOrder(a.sku_code) - skuOrder(b.sku_code));
      setLines(ordered);

      const sold: Record<string, number> = { PCL: 0, ACG: 0, WPM: 0, WATER: 0 };
      for (const t of (soldRes.data ?? []) as Array<Record<string, number | null>>) {
        sold.PCL += Number(t.pcl_qty ?? 0);
        sold.ACG += Number(t.acg_qty ?? 0);
        sold.WPM += Number(t.wpm_qty ?? 0);
        sold.WATER += Number(t.water_qty ?? 0);
      }
      setSoldBySku(sold);
      setLoadingStock(false);
    })();
    return () => {
      cancelled = true;
    };
  }, [open, shiftId, forceClose]);

  const cashNum = Number(closingCash);
  const cashValid = closingCash !== "" && Number.isFinite(cashNum) && cashNum >= 0;
  const variance = cashValid ? cashNum - expectedCash : 0;

  // Roll the per-batch remaining counts up to a per-flavor/water reconciliation.
  const recon = React.useMemo(() => {
    const loaded: Record<string, number> = {};
    const remain: Record<string, number> = {};
    for (const l of lines) {
      loaded[l.sku_code] = (loaded[l.sku_code] ?? 0) + l.loaded_qty;
      remain[l.sku_code] = (remain[l.sku_code] ?? 0) + Math.max(0, Math.floor(Number(remaining[l.id]) || 0));
    }
    return Object.keys(loaded)
      .map((sku) => {
        const gone = loaded[sku] - remain[sku];
        const sold = soldBySku[sku] ?? 0;
        return { sku, loaded: loaded[sku], remaining: remain[sku], gone, sold, variance: gone - sold };
      })
      .sort((a, b) => skuOrder(a.sku) - skuOrder(b.sku));
  }, [lines, remaining, soldBySku]);

  const allCounted = lines.length === 0 || lines.every((l) => remaining[l.id] !== undefined && remaining[l.id] !== "");
  const hasStockVariance = recon.some((r) => r.variance !== 0);
  const needsReason = !forceClose && lines.length > 0 && hasStockVariance;

  function setWaterPart(lineId: string, part: "boxes" | "loose", value: string) {
    const cur = { ...(waterParts[lineId] ?? { boxes: "", loose: "" }), [part]: value };
    const total =
      cur.boxes === "" && cur.loose === ""
        ? ""
        : String(
            Math.max(0, Math.floor(Number(cur.boxes) || 0)) * BOTTLES_PER_BOX +
              Math.max(0, Math.floor(Number(cur.loose) || 0)),
          );
    setWaterParts((prev) => ({ ...prev, [lineId]: cur }));
    setRemaining((r) => ({ ...r, [lineId]: total }));
  }

  async function handleSubmit() {
    if (submitting) return;
    if (!cashValid) {
      setError("Enter the counted closing cash.");
      return;
    }
    if (!forceClose && lines.length > 0 && !allCounted) {
      setError("Count the remaining cans and water for every line.");
      return;
    }
    if (needsReason && !notes.trim()) {
      setError("The stock count doesn't match sales — add a note explaining the difference.");
      return;
    }
    setSubmitting(true);
    setError(null);

    const supabase = createClient();
    const rpcName = forceClose ? "force_close_pos_shift" : "close_pos_shift";
    const args = forceClose
      ? {
          p_shift_id: shiftId,
          p_closing_cash: cashNum,
          p_reason: notes.trim() || "force-closed by admin",
        }
      : {
          p_shift_id: shiftId,
          p_closing_cash: cashNum,
          p_notes: notes.trim() || null,
          p_stock: lines.map((l) => ({
            id: l.id,
            closing_qty: Math.max(0, Math.floor(Number(remaining[l.id]) || 0)),
          })),
        };
    const { error: rpcErr } = await supabase.rpc(rpcName, args);
    setSubmitting(false);

    if (rpcErr) {
      setError(rpcErr.message);
      toast.push(rpcErr.message, "error");
      return;
    }

    toast.push("Shift closed", "success");
    onClose();
    router.push(`/dashboard/pos/sessions/${shiftId}`);
    router.refresh();
  }

  const varianceLabel = variance === 0 ? "even" : variance > 0 ? "over" : "short";
  const varianceTone =
    variance === 0 ? "text-inkSoft" : variance > 0 ? "text-emerald-700" : "text-coral";

  return (
    <Modal
      open={open}
      onClose={submitting ? () => {} : onClose}
      title={forceClose ? "Force close shift" : "Close shift"}
      description={
        forceClose
          ? "Admin override — closes another user's shift with the cash count you enter."
          : "Count the cash and what's left, then finalize."
      }
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={submitting}>
            Cancel
          </Button>
          <Button
            onClick={handleSubmit}
            disabled={submitting || !cashValid}
            variant={forceClose ? "dangerGhost" : "primary"}
          >
            {submitting ? "Closing…" : "Close shift →"}
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <div className="space-y-1">
          <Label htmlFor="closing_cash" required>
            Actual cash counted
          </Label>
          <NumberInput
            id="closing_cash"
            prefix="₱"
            min="0"
            step="1"
            value={closingCash}
            onChange={(e) => setClosingCash(e.target.value)}
            disabled={submitting}
            autoFocus
          />
          <div className="flex justify-between text-xs pt-1">
            <span className="text-inkSoft">Expected (opening + cash sales)</span>
            <span className="font-mono">{formatPHP(expectedCash)}</span>
          </div>
          {cashValid ? (
            <div className="flex items-center justify-between text-xs">
              <span className="text-inkSoft">Cash variance</span>
              <span className={cn("font-mono font-semibold", varianceTone)}>
                {variance > 0 ? "+" : variance < 0 ? "−" : ""}
                {formatPHP(Math.abs(variance))} ({varianceLabel})
              </span>
            </div>
          ) : null}
        </div>

        {!forceClose && lines.length > 0 ? (
          <div className="space-y-2">
            <div className="text-[11px] uppercase tracking-smallcaps font-semibold text-inkSoft">
              Stock left (count what&rsquo;s unsold)
            </div>
            <div className="space-y-1.5">
              {lines.map((l) =>
                l.sku_code === "WATER" ? (
                  <div key={l.id} className="space-y-1 pt-1">
                    <span className="block text-sm text-ink">
                      {l.label}
                      <span className="text-inkSoft"> · loaded {l.loaded_qty}</span>
                    </span>
                    <div className="flex items-end gap-2">
                      <div className="space-y-0.5">
                        <span className="block text-[11px] text-inkSoft">Boxes (×{BOTTLES_PER_BOX})</span>
                        <div className="w-20">
                          <NumberInput
                            min="0"
                            step="1"
                            inputMode="numeric"
                            placeholder="0"
                            value={waterParts[l.id]?.boxes ?? ""}
                            onChange={(e) => setWaterPart(l.id, "boxes", e.target.value)}
                            disabled={submitting}
                            aria-label="Full water boxes left"
                          />
                        </div>
                      </div>
                      <div className="pb-2 text-inkSoft">+</div>
                      <div className="space-y-0.5">
                        <span className="block text-[11px] text-inkSoft">Loose bottles</span>
                        <div className="w-20">
                          <NumberInput
                            min="0"
                            step="1"
                            inputMode="numeric"
                            placeholder="0"
                            value={waterParts[l.id]?.loose ?? ""}
                            onChange={(e) => setWaterPart(l.id, "loose", e.target.value)}
                            disabled={submitting}
                            aria-label="Loose water bottles left"
                          />
                        </div>
                      </div>
                      <div className="pb-1.5 ml-auto text-sm">
                        <span className="text-inkSoft">= </span>
                        <span className="font-semibold text-ink">
                          {remaining[l.id] === undefined || remaining[l.id] === "" ? "—" : remaining[l.id]} left
                        </span>
                      </div>
                    </div>
                  </div>
                ) : (
                <div key={l.id} className="flex items-center gap-2">
                  <span className="flex-1 text-sm text-ink">
                    {l.sku_code !== "WATER" ? `${SKU_EMOJI[l.sku_code] ?? ""} ` : ""}
                    {l.label}
                    <span className="text-inkSoft"> · loaded {l.loaded_qty}</span>
                  </span>
                  <div className="w-24 shrink-0">
                    <NumberInput
                      min="0"
                      step="1"
                      inputMode="numeric"
                      placeholder="left"
                      value={remaining[l.id] ?? ""}
                      onChange={(e) => setRemaining((p) => ({ ...p, [l.id]: e.target.value }))}
                      disabled={submitting}
                      aria-label={`${l.label} remaining`}
                    />
                  </div>
                </div>
              ),
              )}
            </div>

            {/* Reconciliation: physically gone vs what the POS recorded sold. */}
            {allCounted ? (
              <div className="rounded-md border border-border overflow-hidden mt-2">
                <table className="w-full text-xs">
                  <thead className="bg-cream text-inkSoft">
                    <tr>
                      <th className="text-left font-semibold px-2 py-1.5">Item</th>
                      <th className="text-right font-semibold px-2 py-1.5">Gone</th>
                      <th className="text-right font-semibold px-2 py-1.5">Sold (POS)</th>
                      <th className="text-right font-semibold px-2 py-1.5">Diff</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {recon.map((r) => (
                      <tr key={r.sku}>
                        <td className="px-2 py-1.5 text-ink">{SKU_NAME[r.sku] ?? r.sku}</td>
                        <td className="px-2 py-1.5 text-right tabular-nums">{r.gone}</td>
                        <td className="px-2 py-1.5 text-right tabular-nums">{r.sold}</td>
                        <td
                          className={cn(
                            "px-2 py-1.5 text-right tabular-nums font-semibold",
                            r.variance === 0 ? "text-emerald-700" : "text-coral",
                          )}
                        >
                          {r.variance > 0 ? "+" : ""}
                          {r.variance}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : loadingStock ? (
              <p className="text-xs text-inkSoft">Loading load-out…</p>
            ) : null}

            {allCounted && hasStockVariance ? (
              <p className="text-xs text-coral">
                A non-zero diff means more (or fewer) went missing than the POS recorded. Add a note
                below before closing.
                {onFixFlavor && recon.some((r) => r.sku !== "WATER" && r.variance !== 0) ? (
                  <>
                    {" "}
                    Did a customer swap flavors?{" "}
                    <button
                      type="button"
                      onClick={onFixFlavor}
                      className="font-semibold underline underline-offset-2"
                    >
                      Change a sold flavor
                    </button>
                  </>
                ) : null}
              </p>
            ) : null}
          </div>
        ) : null}

        <div className="space-y-1">
          <Label htmlFor="close_notes" required={needsReason}>
            {forceClose ? "Reason / notes" : needsReason ? "Reason for the difference" : "Notes (optional)"}
          </Label>
          <Textarea
            id="close_notes"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            disabled={submitting}
            rows={2}
          />
        </div>

        {error ? (
          <p className="text-sm text-coral bg-salmonBg/50 border border-coral/30 rounded-md px-3 py-2">
            {error}
          </p>
        ) : null}
      </div>
    </Modal>
  );
}

function skuOrder(sku: string): number {
  return sku === "PCL" ? 1 : sku === "ACG" ? 2 : sku === "WPM" ? 3 : sku === "WATER" ? 4 : 5;
}
