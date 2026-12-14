"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Modal } from "@/components/ui/modal";
import { NumberInput } from "@/components/ui/number-input";
import { Select } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { useToast } from "@/components/ui/toast";
import { cn } from "@/lib/utils";
import { SKU_EMOJI } from "./pricing";
import { FLAVORS, FLAVOR_LABEL, type Flavor } from "./stock-config";
import type { BatchOption } from "./types";

// Fix a sale after the customer changed flavor (e.g. paid for Pineapple,
// swapped to Watermelon). Moves N cans of one line to another flavor + batch
// at the same price, so the per-flavor count and juice stock come out right
// while the sale total (and cash) stay the same.

type SaleLine = {
  id: string;
  transaction_id: string;
  sku_code: Flavor;
  label: string;
  qty: number;
  batch_id: string | null;
  txn_external_id: string | null;
  transaction_at: string;
};

export function FlavorSwapDialog({
  open,
  onClose,
  shiftId,
  batchesBySku,
}: {
  open: boolean;
  onClose: () => void;
  shiftId: string;
  batchesBySku: Record<Flavor, BatchOption[]>;
}) {
  const router = useRouter();
  const toast = useToast();

  const [lines, setLines] = React.useState<SaleLine[]>([]);
  const [loading, setLoading] = React.useState(false);
  // Batches loaded at this booth for the shift, per flavor (preferred picks).
  const [shiftBatches, setShiftBatches] = React.useState<Record<string, string[]>>({});

  const [selectedId, setSelectedId] = React.useState<string | null>(null);
  const [newSku, setNewSku] = React.useState<Flavor | null>(null);
  const [qty, setQty] = React.useState("1");
  const [batchId, setBatchId] = React.useState("");
  const [reason, setReason] = React.useState("");
  const [submitting, setSubmitting] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  const load = React.useCallback(async () => {
    setLoading(true);
    const supabase = createClient();
    const [txnRes, stockRes] = await Promise.all([
      supabase
        .from("pos_transactions")
        .select(
          "id, external_id, transaction_at, pos_transaction_items(id, item_type, sku_code, label, qty, batch_id)",
        )
        .eq("shift_id", shiftId)
        .is("deleted_at", null)
        .order("transaction_at", { ascending: false }),
      supabase.from("pos_shift_stock").select("sku_code, batch_id").eq("shift_id", shiftId),
    ]);

    const out: SaleLine[] = [];
    for (const t of (txnRes.data ?? []) as Array<{
      id: string;
      external_id: string | null;
      transaction_at: string;
      pos_transaction_items: Array<{
        id: string;
        item_type: string;
        sku_code: string | null;
        label: string;
        qty: number;
        batch_id: string | null;
      }>;
    }>) {
      for (const it of t.pos_transaction_items ?? []) {
        if (it.item_type !== "juice" || !it.sku_code) continue;
        if (!(FLAVORS as readonly string[]).includes(it.sku_code)) continue;
        out.push({
          id: it.id,
          transaction_id: t.id,
          sku_code: it.sku_code as Flavor,
          label: it.label,
          qty: it.qty,
          batch_id: it.batch_id,
          txn_external_id: t.external_id,
          transaction_at: t.transaction_at,
        });
      }
    }
    setLines(out);

    const sb: Record<string, string[]> = {};
    for (const s of (stockRes.data ?? []) as Array<{ sku_code: string; batch_id: string | null }>) {
      if (!s.batch_id) continue;
      (sb[s.sku_code] ??= []).push(s.batch_id);
    }
    setShiftBatches(sb);
    setLoading(false);
  }, [shiftId]);

  React.useEffect(() => {
    if (!open) return;
    setSelectedId(null);
    setNewSku(null);
    setQty("1");
    setBatchId("");
    setReason("");
    setError(null);
    void load();
  }, [open, load]);

  const selected = lines.find((l) => l.id === selectedId) ?? null;

  // Batch choices for the new flavor: the ones loaded at this booth first,
  // then any other finalized batch of that flavor.
  const batchChoices = React.useMemo(() => {
    if (!newSku) return [];
    const all = batchesBySku[newSku] ?? [];
    const loadedIds = new Set(shiftBatches[newSku] ?? []);
    const loaded = all.filter((b) => loadedIds.has(b.batch_id));
    const others = all.filter((b) => !loadedIds.has(b.batch_id));
    return [...loaded.map((b) => ({ ...b, atBooth: true })), ...others.map((b) => ({ ...b, atBooth: false }))];
  }, [newSku, batchesBySku, shiftBatches]);

  function pickFlavor(f: Flavor) {
    setNewSku(f);
    setError(null);
    const all = batchesBySku[f] ?? [];
    const loaded = (shiftBatches[f] ?? []).find((id) => all.some((b) => b.batch_id === id));
    setBatchId(loaded ?? all[0]?.batch_id ?? "");
  }

  const qtyNum = Math.floor(Number(qty) || 0);
  const qtyValid = !!selected && qtyNum >= 1 && qtyNum <= selected.qty;
  const canSave = !!selected && !!newSku && !!batchId && qtyValid && !submitting;

  async function handleSave() {
    if (!selected || !newSku) return;
    if (!batchId) {
      setError(`No ${FLAVOR_LABEL[newSku]} batch to take from.`);
      return;
    }
    if (!qtyValid) {
      setError(`Quantity must be between 1 and ${selected.qty}.`);
      return;
    }
    setSubmitting(true);
    setError(null);
    const supabase = createClient();
    const { error: rpcErr } = await supabase.rpc("swap_pos_item_flavor", {
      p_item_id: selected.id,
      p_new_sku: newSku,
      p_qty: qtyNum,
      p_batch_id: batchId,
      p_reason: reason.trim() || null,
    });
    setSubmitting(false);
    if (rpcErr) {
      setError(rpcErr.message);
      toast.push(rpcErr.message, "error");
      return;
    }
    toast.push(
      `Changed ${qtyNum}× ${FLAVOR_LABEL[selected.sku_code]} → ${FLAVOR_LABEL[newSku]}`,
      "success",
    );
    onClose();
    router.refresh();
  }

  return (
    <Modal
      open={open}
      onClose={submitting ? () => {} : onClose}
      title="Change a sold flavor"
      description="Customer swapped flavors after paying? Fix the sale so the can count is right. The price stays the same."
      size="lg"
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={submitting}>
            Cancel
          </Button>
          <Button onClick={handleSave} disabled={!canSave}>
            {submitting ? "Saving…" : "Save change"}
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <div className="space-y-1.5">
          <div className="text-[11px] uppercase tracking-smallcaps font-semibold text-inkSoft">
            1. Pick the sale
          </div>
          {loading ? (
            <p className="text-sm text-inkSoft">Loading this shift&rsquo;s sales…</p>
          ) : lines.length === 0 ? (
            <p className="text-sm text-inkSoft">No can sales on this shift yet.</p>
          ) : (
            <div className="max-h-56 overflow-y-auto rounded-md border border-border divide-y divide-border">
              {lines.map((l) => (
                <button
                  key={l.id}
                  type="button"
                  onClick={() => {
                    setSelectedId(l.id);
                    setQty("1");
                    if (newSku === l.sku_code) {
                      setNewSku(null);
                      setBatchId("");
                    }
                  }}
                  className={cn(
                    "w-full flex items-center gap-3 px-3 py-2.5 text-left text-sm touch-manipulation",
                    selectedId === l.id ? "bg-berry/10" : "hover:bg-cream/60",
                  )}
                >
                  <span className="text-lg">{SKU_EMOJI[l.sku_code]}</span>
                  <span className="flex-1 min-w-0">
                    <span className="font-semibold text-ink">
                      {l.qty}× {l.label}
                    </span>
                    <span className="block text-xs text-inkSoft">
                      {timeOnly(l.transaction_at)}
                      {l.txn_external_id ? ` · ${l.txn_external_id}` : ""}
                    </span>
                  </span>
                  {selectedId === l.id ? (
                    <span className="text-xs font-semibold text-berry">Selected</span>
                  ) : null}
                </button>
              ))}
            </div>
          )}
        </div>

        {selected ? (
          <>
            <div className="space-y-1.5">
              <div className="text-[11px] uppercase tracking-smallcaps font-semibold text-inkSoft">
                2. What did they take instead?
              </div>
              <div className="grid grid-cols-3 gap-2">
                {FLAVORS.filter((f) => f !== selected.sku_code).map((f) => (
                  <button
                    key={f}
                    type="button"
                    onClick={() => pickFlavor(f)}
                    className={cn(
                      "rounded-md border px-3 py-3 text-sm font-semibold touch-manipulation",
                      newSku === f
                        ? "border-berry bg-berry/10 text-berry"
                        : "border-border text-ink hover:bg-cream/60",
                    )}
                  >
                    {SKU_EMOJI[f]} {FLAVOR_LABEL[f]}
                  </button>
                ))}
              </div>
            </div>

            {newSku ? (
              <div className="flex flex-wrap items-end gap-3">
                {selected.qty > 1 ? (
                  <div className="space-y-1">
                    <Label htmlFor="swap_qty" className="text-xs">
                      How many cans? (of {selected.qty})
                    </Label>
                    <div className="w-24">
                      <NumberInput
                        id="swap_qty"
                        min="1"
                        max={String(selected.qty)}
                        step="1"
                        inputMode="numeric"
                        value={qty}
                        onChange={(e) => setQty(e.target.value)}
                        disabled={submitting}
                      />
                    </div>
                  </div>
                ) : null}
                <div className="space-y-1 flex-1 min-w-[180px]">
                  <Label htmlFor="swap_batch" className="text-xs">
                    {FLAVOR_LABEL[newSku]} batch
                  </Label>
                  {batchChoices.length === 0 ? (
                    <p className="text-sm text-coral">No {FLAVOR_LABEL[newSku]} batch available.</p>
                  ) : (
                    <Select
                      id="swap_batch"
                      value={batchId}
                      onChange={(e) => setBatchId(e.target.value)}
                      disabled={submitting}
                    >
                      {batchChoices.map((b) => (
                        <option key={b.batch_id} value={b.batch_id}>
                          {b.external_id}
                          {b.atBooth ? " · at this booth" : ""}
                        </option>
                      ))}
                    </Select>
                  )}
                </div>
              </div>
            ) : null}

            <div className="space-y-1">
              <Label htmlFor="swap_reason" className="text-xs">
                Note (optional)
              </Label>
              <Textarea
                id="swap_reason"
                rows={2}
                placeholder="e.g. customer changed their mind"
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                disabled={submitting}
              />
            </div>
          </>
        ) : null}

        {error ? (
          <p className="text-sm text-coral bg-salmonBg/50 border border-coral/30 rounded-md px-3 py-2">
            {error}
          </p>
        ) : null}
      </div>
    </Modal>
  );
}

function timeOnly(iso: string): string {
  return new Date(iso).toLocaleTimeString("en-PH", {
    timeZone: "Asia/Manila",
    hour: "numeric",
    minute: "2-digit",
  });
}
