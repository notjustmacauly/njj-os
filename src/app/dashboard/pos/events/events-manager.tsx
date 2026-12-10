"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { Plus, X, Pencil } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { Button } from "@/components/ui/button";
import { DateInput } from "@/components/ui/date-input";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NumberInput } from "@/components/ui/number-input";
import { Select } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { Modal } from "@/components/ui/modal";
import { Badge } from "@/components/ui/badge";
import { useToast } from "@/components/ui/toast";
import { formatDate } from "@/lib/utils";
import { SKU_EMOJI } from "../pricing";
import { BOTTLES_PER_BOX, FLAVORS, FLAVOR_LABEL, type Flavor } from "../stock-config";
import type { BatchOption } from "../types";

type EventLine = { id: string; sku_code: string; batch_id: string | null; expected_qty: number };
export type EventRow = {
  id: string;
  name: string;
  event_date: string | null;
  status: string;
  notes: string | null;
  pos_event_lines: EventLine[];
};

type JuiceRow = { key: string; batchId: string; qty: string };

function newKey() {
  return Math.random().toString(36).slice(2);
}

export function EventsManager({
  events,
  batchesBySku,
}: {
  events: EventRow[];
  batchesBySku: Record<Flavor, BatchOption[]>;
}) {
  const router = useRouter();
  const toast = useToast();
  const [editing, setEditing] = React.useState<EventRow | "new" | null>(null);

  return (
    <div className="space-y-4">
      <Button size="sm" onClick={() => setEditing("new")}>
        <Plus className="w-4 h-4 mr-1.5" /> New event
      </Button>

      {events.length === 0 ? (
        <div className="bg-white border border-border rounded-lg shadow-card p-6 text-center text-sm text-inkSoft">
          No events set up yet. Create one to pre-pack the load-out.
        </div>
      ) : (
        <div className="space-y-3">
          {events.map((ev) => (
            <EventCard key={ev.id} ev={ev} onEdit={() => setEditing(ev)} />
          ))}
        </div>
      )}

      {editing ? (
        <EventEditor
          key={editing === "new" ? "new" : editing.id}
          event={editing === "new" ? null : editing}
          batchesBySku={batchesBySku}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            router.refresh();
          }}
          toastPush={toast.push}
        />
      ) : null}
    </div>
  );
}

function EventCard({ ev, onEdit }: { ev: EventRow; onEdit: () => void }) {
  const byFlavor = (sku: Flavor) =>
    ev.pos_event_lines
      .filter((l) => l.sku_code === sku)
      .reduce((s, l) => s + l.expected_qty, 0);
  const water = ev.pos_event_lines
    .filter((l) => l.sku_code === "WATER")
    .reduce((s, l) => s + l.expected_qty, 0);

  return (
    <div className="bg-white border border-border rounded-lg shadow-card p-4 flex items-start justify-between gap-3">
      <div className="min-w-0">
        <div className="flex items-center gap-2">
          <span className="font-serif font-bold text-lg text-ink">{ev.name}</span>
          <StatusBadge status={ev.status} />
        </div>
        <div className="text-xs text-inkSoft mt-0.5">
          {ev.event_date ? formatDate(ev.event_date) : "no date"}
        </div>
        <div className="text-sm text-ink mt-2 flex flex-wrap gap-x-4 gap-y-1">
          {FLAVORS.map((f) =>
            byFlavor(f) > 0 ? (
              <span key={f}>
                {SKU_EMOJI[f]} {FLAVOR_LABEL[f]}: <strong>{byFlavor(f)}</strong>
              </span>
            ) : null,
          )}
          {water > 0 ? (
            <span>
              💧 Water: <strong>{water}</strong>
            </span>
          ) : null}
          {ev.pos_event_lines.length === 0 ? (
            <span className="text-inkSoft">No items packed yet</span>
          ) : null}
        </div>
      </div>
      {ev.status !== "done" ? (
        <Button variant="berryGhost" size="sm" onClick={onEdit}>
          <Pencil className="w-3.5 h-3.5 mr-1" /> Edit
        </Button>
      ) : null}
    </div>
  );
}

function StatusBadge({ status }: { status: string }) {
  const tone =
    status === "opened" ? "green" : status === "done" ? "muted" : status === "cancelled" ? "coral" : "yellow";
  const label =
    status === "opened" ? "In use" : status === "done" ? "Done" : status === "cancelled" ? "Cancelled" : "Planned";
  return <Badge tone={tone as never}>{label}</Badge>;
}

function EventEditor({
  event,
  batchesBySku,
  onClose,
  onSaved,
  toastPush,
}: {
  event: EventRow | null;
  batchesBySku: Record<Flavor, BatchOption[]>;
  onClose: () => void;
  onSaved: () => void;
  toastPush: (msg: string, tone?: "success" | "error" | "info") => void;
}) {
  function initJuice(): Record<Flavor, JuiceRow[]> {
    const out: Record<Flavor, JuiceRow[]> = { PCL: [], ACG: [], WPM: [] };
    for (const f of FLAVORS) {
      const lines = (event?.pos_event_lines ?? []).filter((l) => l.sku_code === f);
      out[f] =
        lines.length > 0
          ? lines.map((l) => ({ key: newKey(), batchId: l.batch_id ?? "", qty: String(l.expected_qty) }))
          : [{ key: newKey(), batchId: batchesBySku[f][0]?.batch_id ?? "", qty: "" }];
    }
    return out;
  }
  const waterInit = (event?.pos_event_lines ?? [])
    .filter((l) => l.sku_code === "WATER")
    .reduce((s, l) => s + l.expected_qty, 0);

  const [name, setName] = React.useState(event?.name ?? "");
  const [eventDate, setEventDate] = React.useState(event?.event_date ?? "");
  const [notes, setNotes] = React.useState(event?.notes ?? "");
  const [juice, setJuice] = React.useState<Record<Flavor, JuiceRow[]>>(initJuice);
  const [waterBoxes, setWaterBoxes] = React.useState(
    waterInit > 0 ? String(Math.floor(waterInit / BOTTLES_PER_BOX)) : "",
  );
  const [waterLoose, setWaterLoose] = React.useState(
    waterInit > 0 ? String(waterInit % BOTTLES_PER_BOX) : "",
  );
  const [saving, setSaving] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  const waterTotal =
    Math.max(0, Math.floor(Number(waterBoxes) || 0)) * BOTTLES_PER_BOX +
    Math.max(0, Math.floor(Number(waterLoose) || 0));

  function setRow(f: Flavor, key: string, patch: Partial<JuiceRow>) {
    setJuice((p) => ({ ...p, [f]: p[f].map((r) => (r.key === key ? { ...r, ...patch } : r)) }));
  }
  function addRow(f: Flavor) {
    setJuice((p) => ({ ...p, [f]: [...p[f], { key: newKey(), batchId: "", qty: "" }] }));
  }
  function removeRow(f: Flavor, key: string) {
    setJuice((p) => ({ ...p, [f]: p[f].filter((r) => r.key !== key) }));
  }

  async function save() {
    if (saving) return;
    setError(null);
    if (!name.trim()) {
      setError("Event name is required.");
      return;
    }
    const lines: Array<{ sku_code: string; batch_id: string | null; expected_qty: number }> = [];
    for (const f of FLAVORS) {
      for (const r of juice[f]) {
        if (!r.batchId) continue;
        const qty = Math.floor(Number(r.qty) || 0);
        if (qty > 0) lines.push({ sku_code: f, batch_id: r.batchId, expected_qty: qty });
      }
    }
    if (waterTotal > 0) lines.push({ sku_code: "WATER", batch_id: null, expected_qty: waterTotal });

    setSaving(true);
    const supabase = createClient();
    const { error: rpcErr } = await supabase.rpc("save_pos_event", {
      p_id: event?.id ?? undefined,
      p_name: name.trim(),
      p_event_date: eventDate || undefined,
      p_notes: notes.trim() || undefined,
      p_lines: lines,
    });
    setSaving(false);
    if (rpcErr) {
      setError(rpcErr.message);
      toastPush(rpcErr.message, "error");
      return;
    }
    toastPush(event ? "Event saved" : "Event created", "success");
    onSaved();
  }

  async function cancelEvent() {
    if (!event || saving) return;
    setSaving(true);
    const supabase = createClient();
    const { error: rpcErr } = await supabase.rpc("set_pos_event_status", {
      p_id: event.id,
      p_status: "cancelled",
    });
    setSaving(false);
    if (rpcErr) {
      toastPush(rpcErr.message, "error");
      return;
    }
    toastPush("Event cancelled", "success");
    onSaved();
  }

  return (
    <Modal
      open
      onClose={() => {
        if (!saving) onClose();
      }}
      title={event ? "Edit event" : "New event"}
      description="Set what's being packed for the booth. Counts become the opener's prefilled, verify-only list."
      footer={
        <>
          {event ? (
            <Button variant="dangerGhost" size="sm" onClick={cancelEvent} disabled={saving}>
              Cancel event
            </Button>
          ) : null}
          <div className="flex-1" />
          <Button variant="ghost" size="sm" onClick={onClose} disabled={saving}>
            Close
          </Button>
          <Button size="sm" onClick={save} disabled={saving || !name.trim()}>
            {saving ? "Saving…" : "Save"}
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div className="space-y-1">
            <Label htmlFor="ev-name" required>
              Event name
            </Label>
            <Input
              id="ev-name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Saturday Market"
              disabled={saving}
            />
          </div>
          <div className="space-y-1">
            <Label htmlFor="ev-date">Date</Label>
            <DateInput id="ev-date" value={eventDate} onChange={(e) => setEventDate(e.target.value)} disabled={saving} />
          </div>
        </div>

        <fieldset className="border border-border rounded-md px-4 py-3">
          <legend className="px-1 text-[10px] uppercase tracking-smallcaps font-semibold text-inkSoft">
            Cans to pack (per batch)
          </legend>
          <div className="space-y-4 mt-1">
            {FLAVORS.map((f) => (
              <div key={f} className="space-y-2">
                <div className="text-sm font-semibold text-ink">
                  {SKU_EMOJI[f]} {FLAVOR_LABEL[f]}
                </div>
                {juice[f].map((row, idx) => (
                  <div key={row.key} className="flex items-center gap-2">
                    <Select
                      value={row.batchId}
                      onChange={(e) => setRow(f, row.key, { batchId: e.target.value })}
                      disabled={saving || batchesBySku[f].length === 0}
                      aria-label={`${FLAVOR_LABEL[f]} batch`}
                      className="flex-1"
                    >
                      {batchesBySku[f].length === 0 ? (
                        <option value="">No stock available</option>
                      ) : (
                        <>
                          <option value="">— none —</option>
                          {batchesBySku[f].map((b) => (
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
                        onChange={(e) => setRow(f, row.key, { qty: e.target.value })}
                        disabled={saving || !row.batchId}
                        aria-label={`${FLAVOR_LABEL[f]} cans`}
                      />
                    </div>
                    {idx > 0 ? (
                      <button
                        type="button"
                        onClick={() => removeRow(f, row.key)}
                        disabled={saving}
                        className="text-inkSoft hover:text-coral p-1 shrink-0"
                        aria-label="Remove batch"
                      >
                        <X className="w-4 h-4" />
                      </button>
                    ) : (
                      <span className="w-6 shrink-0" />
                    )}
                  </div>
                ))}
                {batchesBySku[f].length > 1 ? (
                  <button
                    type="button"
                    onClick={() => addRow(f)}
                    disabled={saving}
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
            Water to pack
          </legend>
          <div className="flex items-end gap-3 mt-1">
            <div className="space-y-1">
              <Label htmlFor="ev-boxes" className="text-xs">
                Boxes (×{BOTTLES_PER_BOX})
              </Label>
              <div className="w-24">
                <NumberInput
                  id="ev-boxes"
                  min="0"
                  step="1"
                  inputMode="numeric"
                  placeholder="0"
                  value={waterBoxes}
                  onChange={(e) => setWaterBoxes(e.target.value)}
                  disabled={saving}
                />
              </div>
            </div>
            <div className="pb-2 text-inkSoft">+</div>
            <div className="space-y-1">
              <Label htmlFor="ev-loose" className="text-xs">
                Loose
              </Label>
              <div className="w-24">
                <NumberInput
                  id="ev-loose"
                  min="0"
                  step="1"
                  inputMode="numeric"
                  placeholder="0"
                  value={waterLoose}
                  onChange={(e) => setWaterLoose(e.target.value)}
                  disabled={saving}
                />
              </div>
            </div>
            <div className="pb-1.5 ml-auto text-sm">
              <span className="text-inkSoft">= </span>
              <span className="font-semibold text-ink">{waterTotal} bottles</span>
            </div>
          </div>
        </fieldset>

        <div className="space-y-1">
          <Label htmlFor="ev-notes">Notes (optional)</Label>
          <Textarea id="ev-notes" value={notes} onChange={(e) => setNotes(e.target.value)} disabled={saving} rows={2} />
        </div>

        {error ? (
          <p className="text-sm text-coral bg-salmonBg/50 border border-coral/30 rounded-md px-3 py-2">{error}</p>
        ) : null}
      </div>
    </Modal>
  );
}
