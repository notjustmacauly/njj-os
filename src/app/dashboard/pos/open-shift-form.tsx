"use client";

import * as React from "react";
import { ShoppingCart, Plus, X, Check, Pencil } from "lucide-react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { Button } from "@/components/ui/button";
import { DateInput } from "@/components/ui/date-input";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NumberInput } from "@/components/ui/number-input";
import { Select } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { useToast } from "@/components/ui/toast";
import { SKU_EMOJI } from "./pricing";
import { BOTTLES_PER_BOX, FLAVORS, FLAVOR_LABEL, type Flavor, type PlannedEvent } from "./stock-config";
import type { BatchOption } from "./types";

// `expected` is the packed count (null for ad-hoc rows). When it's set the row
// is a verify-row: `verify` holds the checker's decision ("correct" accepts the
// packed count, "modify" means they're typing the real count into `qty`).
type Verify = "correct" | "modify" | null;
type JuiceRow = { key: string; batchId: string; qty: string; expected: number | null; verify: Verify };
type IceRow = { key: string; kg: string; bags: string; cost: string };

const ICE_BAG_KG = ["10", "6", "5"] as const;

function newKey(): string {
  return Math.random().toString(36).slice(2);
}

function todayIso(): string {
  // Manila calendar day, NOT UTC.
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Manila",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
}

export function OpenShiftForm({
  defaultStaffName,
  recentEventNames,
  batchesBySku,
  plannedEvents = [],
}: {
  defaultStaffName: string;
  recentEventNames: string[];
  batchesBySku: Record<Flavor, BatchOption[]>;
  plannedEvents?: PlannedEvent[];
}) {
  const router = useRouter();
  const toast = useToast();

  const [eventName, setEventName] = React.useState("");
  const [eventMode, setEventMode] = React.useState<"pick" | "custom">(
    recentEventNames.length > 0 ? "pick" : "custom",
  );
  const [shiftDate, setShiftDate] = React.useState(todayIso());
  const [openingCash, setOpeningCash] = React.useState("1000");

  // When opened from a planned event, we remember its id and the packed counts.
  const [selectedEventId, setSelectedEventId] = React.useState("");
  const [waterExpected, setWaterExpected] = React.useState<number | null>(null);

  // One juice row per flavor to start, with the FIFO batch preselected.
  const [juice, setJuice] = React.useState<Record<Flavor, JuiceRow[]>>(() => ({
    PCL: [{ key: newKey(), batchId: batchesBySku.PCL[0]?.batch_id ?? "", qty: "", expected: null, verify: null }],
    ACG: [{ key: newKey(), batchId: batchesBySku.ACG[0]?.batch_id ?? "", qty: "", expected: null, verify: null }],
    WPM: [{ key: newKey(), batchId: batchesBySku.WPM[0]?.batch_id ?? "", qty: "", expected: null, verify: null }],
  }));

  const [waterBoxes, setWaterBoxes] = React.useState("");
  const [waterLoose, setWaterLoose] = React.useState("");
  const [waterVerify, setWaterVerify] = React.useState<Verify>(null);

  // Ice bought for the event (bag size + bags + typed cost). Creates an ICE
  // inventory lot + a general payment on open.
  const [iceRows, setIceRows] = React.useState<IceRow[]>([{ key: newKey(), kg: "10", bags: "", cost: "" }]);
  const [iceSupplier, setIceSupplier] = React.useState("");

  // Batch external-id lookup, so a locked packed row can show which batch.
  const batchLabel = React.useCallback(
    (flavor: Flavor, batchId: string): string => {
      const b = batchesBySku[flavor].find((x) => x.batch_id === batchId);
      return b ? b.external_id : "batch";
    },
    [batchesBySku],
  );
  const [notes, setNotes] = React.useState("");
  const [submitting, setSubmitting] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  // Prefill the whole load-out from a planned event; the opener then verifies.
  function applyEvent(id: string) {
    setSelectedEventId(id);
    if (!id) {
      // Back to ad-hoc: clear every packed figure and verification.
      setWaterExpected(null);
      setWaterVerify(null);
      setWaterBoxes("");
      setWaterLoose("");
      setJuice({
        PCL: [{ key: newKey(), batchId: batchesBySku.PCL[0]?.batch_id ?? "", qty: "", expected: null, verify: null }],
        ACG: [{ key: newKey(), batchId: batchesBySku.ACG[0]?.batch_id ?? "", qty: "", expected: null, verify: null }],
        WPM: [{ key: newKey(), batchId: batchesBySku.WPM[0]?.batch_id ?? "", qty: "", expected: null, verify: null }],
      });
      return;
    }
    const ev = plannedEvents.find((e) => e.id === id);
    if (!ev) return;
    setEventName(ev.name);
    setEventMode("custom");
    const next: Record<Flavor, JuiceRow[]> = { PCL: [], ACG: [], WPM: [] };
    for (const f of FLAVORS) {
      const lines = ev.lines.filter((l) => l.sku_code === f);
      next[f] =
        lines.length > 0
          ? // Packed rows: figure is locked, qty stays blank until verified.
            lines.map((l) => ({
              key: newKey(),
              batchId: l.batch_id ?? "",
              qty: "",
              expected: l.expected_qty,
              verify: null as Verify,
            }))
          : [{ key: newKey(), batchId: batchesBySku[f][0]?.batch_id ?? "", qty: "", expected: null, verify: null }];
    }
    setJuice(next);
    const water = ev.lines.filter((l) => l.sku_code === "WATER").reduce((s, l) => s + l.expected_qty, 0);
    setWaterExpected(water > 0 ? water : null);
    setWaterVerify(null);
    setWaterBoxes("");
    setWaterLoose("");
  }

  React.useEffect(() => {
    if (eventMode === "pick" && recentEventNames.length > 0 && !eventName) {
      setEventName(recentEventNames[0]);
    }
  }, [eventMode, recentEventNames, eventName]);

  const waterTotal =
    Math.max(0, Math.floor(Number(waterBoxes) || 0)) * BOTTLES_PER_BOX +
    Math.max(0, Math.floor(Number(waterLoose) || 0));

  const iceTotalKg = iceRows.reduce(
    (s, r) => s + Math.max(0, Number(r.kg) || 0) * Math.max(0, Number(r.bags) || 0),
    0,
  );
  const iceTotalCost = iceRows.reduce((s, r) => s + Math.max(0, Number(r.cost) || 0), 0);

  function setIceRow(key: string, patch: Partial<IceRow>) {
    setIceRows((prev) => prev.map((r) => (r.key === key ? { ...r, ...patch } : r)));
  }
  function addIceRow() {
    setIceRows((prev) => [...prev, { key: newKey(), kg: "10", bags: "", cost: "" }]);
  }
  function removeIceRow(key: string) {
    setIceRows((prev) => (prev.length <= 1 ? prev : prev.filter((r) => r.key !== key)));
  }

  function setRow(flavor: Flavor, key: string, patch: Partial<JuiceRow>) {
    setJuice((prev) => ({
      ...prev,
      [flavor]: prev[flavor].map((r) => (r.key === key ? { ...r, ...patch } : r)),
    }));
  }
  function addRow(flavor: Flavor) {
    setJuice((prev) => ({
      ...prev,
      [flavor]: [...prev[flavor], { key: newKey(), batchId: "", qty: "", expected: null, verify: null }],
    }));
  }
  function removeRow(flavor: Flavor, key: string) {
    setJuice((prev) => ({ ...prev, [flavor]: prev[flavor].filter((r) => r.key !== key) }));
  }

  // Checker ticks a packed row: "correct" accepts the packed count, "modify"
  // clears qty so they must type the real number.
  function setRowVerify(flavor: Flavor, key: string, verify: Verify) {
    setJuice((prev) => ({
      ...prev,
      [flavor]: prev[flavor].map((r) =>
        r.key === key
          ? {
              ...r,
              verify,
              qty: verify === "correct" ? String(r.expected ?? "") : verify === "modify" ? "" : r.qty,
            }
          : r,
      ),
    }));
  }
  function setWaterVerifyChoice(verify: Verify) {
    setWaterVerify(verify);
    if (verify === "correct" && waterExpected !== null) {
      setWaterBoxes(String(Math.floor(waterExpected / BOTTLES_PER_BOX)));
      setWaterLoose(String(waterExpected % BOTTLES_PER_BOX));
    } else if (verify === "modify") {
      setWaterBoxes("");
      setWaterLoose("");
    }
  }

  async function handleSubmit(ev: React.FormEvent) {
    ev.preventDefault();
    if (submitting) return;
    setError(null);

    const trimmedEvent = eventName.trim();
    if (!trimmedEvent) {
      setError("Event name is required.");
      return;
    }
    const cash = Number(openingCash);
    if (!Number.isFinite(cash) || cash < 0) {
      setError("Opening cash must be a non-negative number.");
      return;
    }

    // Build the load-out: a line per juice row that has a batch + qty, plus water.
    const stock: Array<{
      sku_code: string;
      batch_id: string | null;
      loaded_qty: number;
      expected_qty: number | null;
    }> = [];
    for (const flavor of FLAVORS) {
      for (const r of juice[flavor]) {
        if (!r.batchId) continue;
        // Packed rows must be ticked Correct or Modified before we accept them.
        if (r.expected !== null && r.verify === null) {
          setError(`Verify the packed ${FLAVOR_LABEL[flavor]} count (${batchLabel(flavor, r.batchId)}): tick Correct or Modify.`);
          return;
        }
        const qty = Math.floor(Number(r.qty) || 0);
        if (qty <= 0) {
          if (r.expected !== null && r.verify === "modify") {
            setError(`Enter the actual ${FLAVOR_LABEL[flavor]} count for ${batchLabel(flavor, r.batchId)}.`);
          } else {
            setError(`Enter the number of ${FLAVOR_LABEL[flavor]} cans for the chosen batch (or clear that batch).`);
          }
          return;
        }
        stock.push({ sku_code: flavor, batch_id: r.batchId, loaded_qty: qty, expected_qty: r.expected });
      }
    }
    if (waterExpected !== null && waterVerify === null) {
      setError("Verify the packed water count: tick Correct or Modify.");
      return;
    }
    if (waterTotal <= 0) {
      setError(
        waterExpected !== null && waterVerify === "modify"
          ? "Enter the actual water count (boxes and/or loose bottles)."
          : "Enter how much water was loaded (boxes and/or loose bottles).",
      );
      return;
    }
    stock.push({ sku_code: "WATER", batch_id: null, loaded_qty: waterTotal, expected_qty: waterExpected });

    setSubmitting(true);
    const supabase = createClient();
    const { data, error: rpcErr } = await supabase.rpc("open_pos_shift", {
      p_event_name: trimmedEvent,
      p_shift_date: shiftDate,
      p_opening_cash: cash,
      p_staff_name: defaultStaffName,
      p_default_batch_pcl: juice.PCL.find((r) => r.batchId)?.batchId ?? null,
      p_default_batch_acg: juice.ACG.find((r) => r.batchId)?.batchId ?? null,
      p_default_batch_wpm: juice.WPM.find((r) => r.batchId)?.batchId ?? null,
      p_notes: notes.trim() || null,
      p_stock: stock,
      p_event_id: selectedEventId || null,
    });
    setSubmitting(false);

    if (rpcErr) {
      setError(rpcErr.message);
      toast.push(rpcErr.message, "error");
      return;
    }
    if (!data) {
      setError("Shift not created.");
      return;
    }

    // Record any ice bought for the event: adds an ICE inventory lot and raises
    // a general payment for the spend. The shift is already open, so a failure
    // here is a warning, not a hard stop.
    const ice = iceRows
      .map((r) => ({ kg: Number(r.kg) || 0, bags: Math.floor(Number(r.bags) || 0), cost: Number(r.cost) || 0 }))
      .filter((r) => r.kg > 0 && r.bags > 0);
    if (ice.length > 0) {
      const { error: iceErr } = await supabase.rpc("record_pos_ice", {
        p_shift_id: data as unknown as string,
        p_ice: ice,
        p_supplier: iceSupplier.trim() || null,
      });
      if (iceErr) {
        toast.push(`Shift opened, but ice wasn't recorded: ${iceErr.message}`, "error");
      }
    }

    toast.push("Shift opened", "success");
    router.refresh();
  }

  return (
    <form
      onSubmit={handleSubmit}
      className="max-w-xl mx-auto bg-white border border-border rounded-lg shadow-card overflow-hidden"
    >
      <div className="bg-berryBg/40 px-6 py-5 border-b border-border">
        <h1 className="font-serif font-bold text-2xl text-ink flex items-center gap-2">
          <ShoppingCart className="w-6 h-6 text-berry" />
          Open a new shift
        </h1>
        <p className="text-sm text-inkSoft mt-1">Count what you&rsquo;re taking to the booth.</p>
      </div>

      <div className="px-6 py-5 space-y-5">
        {plannedEvents.length > 0 ? (
          <div className="space-y-1 bg-berryBg/30 border border-berry/20 rounded-md px-3 py-3">
            <Label htmlFor="planned_event">Start from a planned event</Label>
            <Select
              id="planned_event"
              value={selectedEventId}
              onChange={(e) => applyEvent(e.target.value)}
              disabled={submitting}
            >
              <option value="">— Ad-hoc (no event) —</option>
              {plannedEvents.map((ev) => (
                <option key={ev.id} value={ev.id}>
                  {ev.name}
                  {ev.event_date ? ` · ${ev.event_date}` : ""}
                </option>
              ))}
            </Select>
            {selectedEventId ? (
              <p className="text-[11px] text-inkSoft">
                Counts below are prefilled from the pack — verify each one against what&rsquo;s actually
                in the cooler.
              </p>
            ) : null}
          </div>
        ) : null}

        <div className="space-y-1">
          <Label htmlFor="event_name" required>
            Event name
          </Label>
          {eventMode === "pick" && recentEventNames.length > 0 ? (
            <div className="flex gap-2">
              <Select
                id="event_name"
                value={eventName}
                onChange={(e) => setEventName(e.target.value)}
                disabled={submitting}
                className="flex-1"
              >
                {recentEventNames.map((n) => (
                  <option key={n} value={n}>
                    {n}
                  </option>
                ))}
              </Select>
              <button
                type="button"
                onClick={() => {
                  setEventMode("custom");
                  setEventName("");
                }}
                className="text-xs text-berry hover:underline whitespace-nowrap"
              >
                Type new
              </button>
            </div>
          ) : (
            <div className="flex gap-2">
              <Input
                id="event_name"
                value={eventName}
                onChange={(e) => setEventName(e.target.value)}
                placeholder="Saturday Market"
                disabled={submitting}
                className="flex-1"
              />
              {recentEventNames.length > 0 ? (
                <button
                  type="button"
                  onClick={() => {
                    setEventMode("pick");
                    setEventName(recentEventNames[0]);
                  }}
                  className="text-xs text-berry hover:underline whitespace-nowrap"
                >
                  Pick recent
                </button>
              ) : null}
            </div>
          )}
        </div>

        <div className="grid grid-cols-2 gap-4">
          <div className="space-y-1">
            <Label htmlFor="shift_date" required>
              Shift date
            </Label>
            <DateInput
              id="shift_date"
              value={shiftDate}
              onChange={(e) => setShiftDate(e.target.value)}
              disabled={submitting}
            />
          </div>

          <div className="space-y-1">
            <Label>Opening (you)</Label>
            <div className="h-10 flex items-center px-3 rounded-md border border-border bg-cream/50 text-sm font-medium text-ink">
              {defaultStaffName}
            </div>
          </div>
        </div>

        <div className="space-y-1">
          <Label htmlFor="opening_cash" required>
            Opening cash float
          </Label>
          <NumberInput
            id="opening_cash"
            prefix="₱"
            min="0"
            step="1"
            value={openingCash}
            onChange={(e) => setOpeningCash(e.target.value)}
            disabled={submitting}
          />
        </div>

        <fieldset className="border border-border rounded-md px-4 py-3">
          <legend className="px-1 text-[10px] uppercase tracking-smallcaps font-semibold text-inkSoft">
            Cans loaded (per batch)
          </legend>
          <div className="space-y-4 mt-1">
            {FLAVORS.map((flavor) => (
              <div key={flavor} className="space-y-2">
                <div className="text-sm font-semibold text-ink">
                  {SKU_EMOJI[flavor]} {FLAVOR_LABEL[flavor]}
                </div>
                {juice[flavor].map((row, idx) =>
                  row.expected !== null ? (
                    // ── Packed row: figure locked, checker must verify.
                    <VerifyRow
                      key={row.key}
                      label={`${batchLabel(flavor, row.batchId)} — packed ${row.expected} cans`}
                      unit="cans"
                      expected={row.expected}
                      verify={row.verify}
                      qty={row.qty}
                      disabled={submitting}
                      onCorrect={() => setRowVerify(flavor, row.key, "correct")}
                      onModify={() => setRowVerify(flavor, row.key, "modify")}
                      onQty={(v) => setRow(flavor, row.key, { qty: v })}
                    />
                  ) : (
                    <div key={row.key} className="flex items-center gap-2">
                      <Select
                        value={row.batchId}
                        onChange={(e) => setRow(flavor, row.key, { batchId: e.target.value })}
                        disabled={submitting || batchesBySku[flavor].length === 0}
                        aria-label={`${FLAVOR_LABEL[flavor]} batch`}
                        className="flex-1"
                      >
                        {batchesBySku[flavor].length === 0 ? (
                          <option value="">No stock available</option>
                        ) : (
                          <>
                            <option value="">— none —</option>
                            {batchesBySku[flavor].map((b) => (
                              <option key={b.batch_id} value={b.batch_id}>
                                {b.external_id} ({b.remaining} left)
                              </option>
                            ))}
                          </>
                        )}
                      </Select>
                      <div className="w-24 shrink-0">
                        <NumberInput
                          min="0"
                          step="1"
                          inputMode="numeric"
                          placeholder="cans"
                          value={row.qty}
                          onChange={(e) => setRow(flavor, row.key, { qty: e.target.value })}
                          disabled={submitting || !row.batchId}
                          aria-label={`${FLAVOR_LABEL[flavor]} cans loaded`}
                        />
                      </div>
                      {idx > 0 ? (
                        <button
                          type="button"
                          onClick={() => removeRow(flavor, row.key)}
                          disabled={submitting}
                          className="text-inkSoft hover:text-coral p-1 shrink-0"
                          aria-label="Remove batch"
                        >
                          <X className="w-4 h-4" />
                        </button>
                      ) : (
                        <span className="w-6 shrink-0" />
                      )}
                    </div>
                  ),
                )}
                {/* Ad-hoc "add batch" only when not verifying a packed line. */}
                {juice[flavor].every((r) => r.expected === null) && batchesBySku[flavor].length > 1 ? (
                  <button
                    type="button"
                    onClick={() => addRow(flavor)}
                    disabled={submitting}
                    className="inline-flex items-center gap-1 text-xs text-berry hover:underline"
                  >
                    <Plus className="w-3.5 h-3.5" /> Add another batch
                  </button>
                ) : null}
              </div>
            ))}
          </div>
        </fieldset>

        <fieldset className="border border-border rounded-md px-4 py-3">
          <legend className="px-1 text-[10px] uppercase tracking-smallcaps font-semibold text-inkSoft">
            Water loaded
          </legend>
          {waterExpected !== null ? (
            <div className="mt-1 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-sm font-semibold text-ink">Packed {waterExpected} bottles</span>
                <VerifyButtons
                  verify={waterVerify}
                  disabled={submitting}
                  onCorrect={() => setWaterVerifyChoice("correct")}
                  onModify={() => setWaterVerifyChoice("modify")}
                />
              </div>
              {waterVerify === "correct" ? (
                <p className="text-[11px] text-green font-medium">✓ Confirmed {waterExpected} bottles</p>
              ) : null}
              {waterVerify === "modify" ? (
                <div className="flex items-end gap-3">
                  <div className="space-y-1">
                    <Label htmlFor="water_boxes" className="text-xs">
                      Boxes (×{BOTTLES_PER_BOX})
                    </Label>
                    <div className="w-24">
                      <NumberInput
                        id="water_boxes"
                        min="0"
                        step="1"
                        inputMode="numeric"
                        placeholder="0"
                        value={waterBoxes}
                        onChange={(e) => setWaterBoxes(e.target.value)}
                        disabled={submitting}
                      />
                    </div>
                  </div>
                  <div className="pb-2 text-inkSoft">+</div>
                  <div className="space-y-1">
                    <Label htmlFor="water_loose" className="text-xs">
                      Loose bottles
                    </Label>
                    <div className="w-24">
                      <NumberInput
                        id="water_loose"
                        min="0"
                        step="1"
                        inputMode="numeric"
                        placeholder="0"
                        value={waterLoose}
                        onChange={(e) => setWaterLoose(e.target.value)}
                        disabled={submitting}
                      />
                    </div>
                  </div>
                  <div className="pb-1.5 ml-auto text-sm">
                    <span className="text-inkSoft">= </span>
                    <span className={`font-semibold ${waterTotal !== waterExpected ? "text-coral" : "text-ink"}`}>
                      {waterTotal} bottles
                    </span>
                  </div>
                </div>
              ) : null}
            </div>
          ) : (
            <div className="flex items-end gap-3 mt-1">
              <div className="space-y-1">
                <Label htmlFor="water_boxes" className="text-xs">
                  Boxes (×{BOTTLES_PER_BOX})
                </Label>
                <div className="w-24">
                  <NumberInput
                    id="water_boxes"
                    min="0"
                    step="1"
                    inputMode="numeric"
                    placeholder="0"
                    value={waterBoxes}
                    onChange={(e) => setWaterBoxes(e.target.value)}
                    disabled={submitting}
                  />
                </div>
              </div>
              <div className="pb-2 text-inkSoft">+</div>
              <div className="space-y-1">
                <Label htmlFor="water_loose" className="text-xs">
                  Loose bottles
                </Label>
                <div className="w-24">
                  <NumberInput
                    id="water_loose"
                    min="0"
                    step="1"
                    inputMode="numeric"
                    placeholder="0"
                    value={waterLoose}
                    onChange={(e) => setWaterLoose(e.target.value)}
                    disabled={submitting}
                  />
                </div>
              </div>
              <div className="pb-1.5 ml-auto text-sm">
                <span className="text-inkSoft">= </span>
                <span className="font-semibold text-ink">{waterTotal} bottles</span>
              </div>
            </div>
          )}
        </fieldset>

        <fieldset className="border border-border rounded-md px-4 py-3">
          <legend className="px-1 text-[10px] uppercase tracking-smallcaps font-semibold text-inkSoft">
            Ice bought (optional)
          </legend>
          <p className="text-[11px] text-inkSoft mt-1 mb-2">
            Pick the bag size, how many bags, and what you paid. This stocks ice into inventory and
            raises a payment request for owner/partner to approve.
          </p>
          <div className="space-y-2">
            {iceRows.map((row, idx) => (
              <div key={row.key} className="flex items-end gap-2">
                <div className="space-y-1">
                  <Label className="text-xs">Bag</Label>
                  <Select
                    value={row.kg}
                    onChange={(e) => setIceRow(row.key, { kg: e.target.value })}
                    disabled={submitting}
                    aria-label="Ice bag size"
                    className="w-24"
                  >
                    {ICE_BAG_KG.map((kg) => (
                      <option key={kg} value={kg}>
                        {kg} kg
                      </option>
                    ))}
                  </Select>
                </div>
                <div className="space-y-1">
                  <Label className="text-xs">Bags</Label>
                  <div className="w-20">
                    <NumberInput
                      min="0"
                      step="1"
                      inputMode="numeric"
                      placeholder="0"
                      value={row.bags}
                      onChange={(e) => setIceRow(row.key, { bags: e.target.value })}
                      disabled={submitting}
                      aria-label="Number of ice bags"
                    />
                  </div>
                </div>
                <div className="space-y-1 flex-1">
                  <Label className="text-xs">Cost paid</Label>
                  <NumberInput
                    prefix="₱"
                    min="0"
                    step="1"
                    inputMode="decimal"
                    placeholder="0"
                    value={row.cost}
                    onChange={(e) => setIceRow(row.key, { cost: e.target.value })}
                    disabled={submitting}
                    aria-label="Ice cost paid"
                  />
                </div>
                {iceRows.length > 1 ? (
                  <button
                    type="button"
                    onClick={() => removeIceRow(row.key)}
                    disabled={submitting}
                    className="text-inkSoft hover:text-coral p-1 shrink-0 pb-2.5"
                    aria-label="Remove ice row"
                  >
                    <X className="w-4 h-4" />
                  </button>
                ) : (
                  <span className="w-6 shrink-0" />
                )}
              </div>
            ))}
            <button
              type="button"
              onClick={addIceRow}
              disabled={submitting}
              className="inline-flex items-center gap-1 text-xs text-berry hover:underline"
            >
              <Plus className="w-3.5 h-3.5" /> Add another bag size
            </button>
            {iceTotalKg > 0 ? (
              <div className="space-y-1 pt-1">
                <Label htmlFor="ice_supplier" className="text-xs">
                  Bought from (supplier)
                </Label>
                <Input
                  id="ice_supplier"
                  value={iceSupplier}
                  onChange={(e) => setIceSupplier(e.target.value)}
                  placeholder="Ice supplier"
                  disabled={submitting}
                />
                <p className="text-[11px] text-inkSoft">
                  {iceTotalKg} kg total
                  {iceTotalCost > 0 ? ` · ₱${iceTotalCost.toLocaleString()} payment (COGS)` : ""}
                </p>
              </div>
            ) : null}
          </div>
        </fieldset>

        <div className="space-y-1">
          <Label htmlFor="notes">Notes (optional)</Label>
          <Textarea
            id="notes"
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

      <div className="px-6 py-4 bg-cream/40 border-t border-border flex justify-end gap-2">
        <Button variant="ghost" onClick={() => router.push("/dashboard")} disabled={submitting}>
          Cancel
        </Button>
        <Button type="submit" disabled={submitting}>
          {submitting ? "Opening…" : "Open shift →"}
        </Button>
      </div>
    </form>
  );
}

// Correct / Modify toggle for a packed figure.
function VerifyButtons({
  verify,
  disabled,
  onCorrect,
  onModify,
}: {
  verify: Verify;
  disabled?: boolean;
  onCorrect: () => void;
  onModify: () => void;
}) {
  return (
    <div className="flex items-center gap-1.5 shrink-0">
      <button
        type="button"
        onClick={onCorrect}
        disabled={disabled}
        className={`inline-flex items-center gap-1 rounded-md border px-2 py-1 text-xs font-medium transition ${
          verify === "correct"
            ? "border-green bg-greenBg text-green"
            : "border-border text-inkSoft hover:border-green/50"
        }`}
      >
        <Check className="w-3.5 h-3.5" /> Correct
      </button>
      <button
        type="button"
        onClick={onModify}
        disabled={disabled}
        className={`inline-flex items-center gap-1 rounded-md border px-2 py-1 text-xs font-medium transition ${
          verify === "modify"
            ? "border-berry bg-berryBg text-berry"
            : "border-border text-inkSoft hover:border-berry/50"
        }`}
      >
        <Pencil className="w-3.5 h-3.5" /> Modify
      </button>
    </div>
  );
}

// A single packed line: locked label + Correct/Modify + a corrected-count input
// when modifying.
function VerifyRow({
  label,
  unit,
  expected,
  verify,
  qty,
  disabled,
  onCorrect,
  onModify,
  onQty,
}: {
  label: string;
  unit: string;
  expected: number;
  verify: Verify;
  qty: string;
  disabled?: boolean;
  onCorrect: () => void;
  onModify: () => void;
  onQty: (v: string) => void;
}) {
  return (
    <div className="rounded-md border border-border bg-cream/30 px-3 py-2 space-y-1.5">
      <div className="flex items-center justify-between gap-2">
        <span className="text-sm text-ink">{label}</span>
        <VerifyButtons verify={verify} disabled={disabled} onCorrect={onCorrect} onModify={onModify} />
      </div>
      {verify === "correct" ? (
        <p className="text-[11px] text-green font-medium">
          ✓ Confirmed {expected} {unit}
        </p>
      ) : null}
      {verify === "modify" ? (
        <div className="flex items-center gap-2">
          <span className="text-[11px] text-inkSoft">Actual count:</span>
          <div className="w-24">
            <NumberInput
              min="0"
              step="1"
              inputMode="numeric"
              placeholder={unit}
              value={qty}
              onChange={(e) => onQty(e.target.value)}
              disabled={disabled}
              aria-label={`Actual ${label}`}
            />
          </div>
          {qty && Math.floor(Number(qty) || 0) !== expected ? (
            <span className="text-[11px] text-coral">was packed {expected}</span>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
