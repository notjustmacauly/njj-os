"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { Button } from "@/components/ui/button";
import { Combobox } from "@/components/ui/combobox";
import { DateInput } from "@/components/ui/date-input";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NumberInput } from "@/components/ui/number-input";
import { Select } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { useToast } from "@/components/ui/toast";
import { formatPHP } from "@/lib/utils";
import { FINANCE_CATEGORIES } from "../../categories";
import { usePayees } from "../../use-payees";

function todayIso(): string {
  return new Date().toISOString().slice(0, 10);
}

export function NewReimbursementForm({
  teamMembers,
  payoutByName = {},
  requestedByName,
}: {
  teamMembers: Array<{ user_id: string; display_name: string }>;
  payoutByName?: Record<string, { bank_name: string | null; account_number: string | null; account_name: string | null }>;
  requestedByName: string;
}) {
  const router = useRouter();
  const toast = useToast();
  const { options: payeeOptions, remember: rememberPayee } = usePayees();

  // Default to "Other" if the team list is empty (e.g. fresh install before
  // anyone is seeded into team_members).
  const [personChoice, setPersonChoice] = React.useState<string>(
    teamMembers[0]?.display_name ?? "Other",
  );
  const [otherName, setOtherName] = React.useState("");
  const [paidTo, setPaidTo] = React.useState("");
  const [originalDate, setOriginalDate] = React.useState(todayIso());
  const [category, setCategory] = React.useState<string>(FINANCE_CATEGORIES[0]);
  const [description, setDescription] = React.useState("");
  const [amount, setAmount] = React.useState("");
  const [receiptNo, setReceiptNo] = React.useState("");
  const [receiptUrl, setReceiptUrl] = React.useState("");
  const [notes, setNotes] = React.useState("");
  const [submitting, setSubmitting] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  const idempotencyKey = React.useMemo(() => crypto.randomUUID(), []);

  const finalPayee = personChoice === "Other" ? otherName.trim() : personChoice;

  async function handleSubmit(ev: React.FormEvent) {
    ev.preventDefault();
    if (submitting) return;
    setError(null);

    if (!finalPayee) return setError("Pick or enter a person to reimburse.");
    if (!description.trim()) return setError("Description is required.");
    const amt = Number(amount);
    if (!Number.isFinite(amt) || amt <= 0) return setError("Amount must be > 0.");

    // Purchase date now lives in its own column (p_purchase_date), not in notes.
    const notesBlock = [
      receiptUrl.trim() ? `Receipt: ${receiptUrl.trim()}` : null,
      notes.trim() || null,
    ]
      .filter(Boolean)
      .join("\n");

    setSubmitting(true);
    const supabase = createClient();
    const { error: rpcErr } = await supabase.rpc("create_payment_request", {
      p_idempotency_key: idempotencyKey,
      p_purpose: description.trim(),
      p_amount: amt,
      // Account is chosen at pay-time, not submit-time.
      p_account_code: null,
      p_type: "reimbursement",
      p_payee: finalPayee,
      p_category: category,
      p_transfer_to_account_code: null,
      p_notes: notesBlock || null,
      p_requested_by_name: requestedByName,
      p_purchase_date: originalDate || null,
      p_paid_to: paidTo.trim() || null,
      p_receipt_no: receiptNo.trim() || null,
    });
    setSubmitting(false);

    if (rpcErr) {
      setError(rpcErr.message);
      toast.push(rpcErr.message, "error");
      return;
    }

    // Best-effort: grow the supplier directory with a newly typed "Paid to".
    if (paidTo.trim()) void rememberPayee(paidTo.trim());

    toast.push("Reimbursement request submitted", "success");
    router.push("/dashboard/finance/reimbursements");
    router.refresh();
  }

  return (
    <form
      onSubmit={handleSubmit}
      className="max-w-2xl bg-white border border-border rounded-lg shadow-card p-6 space-y-5"
    >
      <div className="space-y-1">
        <Label htmlFor="rb_person" required>
          Reimburse to
        </Label>
        <Select
          id="rb_person"
          value={personChoice}
          onChange={(e) => setPersonChoice(e.target.value)}
          disabled={submitting}
        >
          {teamMembers.map((m) => (
            <option key={m.user_id} value={m.display_name}>
              {m.display_name}
            </option>
          ))}
          <option value="Other">Other (type a name)…</option>
        </Select>
        {personChoice === "Other" ? (
          <Input
            value={otherName}
            onChange={(e) => setOtherName(e.target.value)}
            placeholder="Name of person"
            disabled={submitting}
            className="mt-2"
          />
        ) : null}
        {(() => {
          if (personChoice === "Other") return null;
          const p = payoutByName[personChoice.toLowerCase()];
          if (!p) return null; // staff viewers don't get accounts passed
          const acct = [p.bank_name, p.account_number, p.account_name].filter(Boolean).join(" · ");
          return (
            <div className="mt-1 text-xs bg-cream/50 border border-border rounded-md px-3 py-2">
              <span className="font-semibold text-ink">Payout account:</span>{" "}
              {acct ? (
                <span className="font-mono text-inkSoft">{acct}</span>
              ) : (
                <span className="text-inkSoft">
                  none on file — add it in Settings → Team.
                </span>
              )}
            </div>
          );
        })()}
      </div>

      <div className="space-y-1">
        <Label htmlFor="rb_paid_to">Paid to (store / supplier)</Label>
        <Combobox
          value={paidTo}
          onChange={setPaidTo}
          options={payeeOptions}
          creatable
          disabled={submitting}
          ariaLabel="Paid to (store / supplier)"
          placeholder="Pick a supplier or type a new one"
          emptyMessage="No saved suppliers yet — just type the name"
        />
        <p className="text-[11px] text-inkSoft">
          Who {finalPayee || "the person"} actually paid — this becomes the vendor on the expense.
          Leave blank to use the person&rsquo;s name.
        </p>
      </div>

      <div className="grid grid-cols-2 gap-3">
        <div className="space-y-1">
          <Label htmlFor="rb_date">Original purchase date</Label>
          <DateInput
            id="rb_date"
            value={originalDate}
            onChange={(e) => setOriginalDate(e.target.value)}
            disabled={submitting}
          />
        </div>
        <div className="space-y-1">
          <Label htmlFor="rb_category" required>
            Category
          </Label>
          <Select
            id="rb_category"
            value={category}
            onChange={(e) => setCategory(e.target.value)}
            disabled={submitting}
          >
            {FINANCE_CATEGORIES.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </Select>
        </div>
      </div>

      <div className="space-y-1">
        <Label htmlFor="rb_description" required>
          Description
        </Label>
        <Input
          id="rb_description"
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          placeholder="Bought ice + cups at SM"
          disabled={submitting}
        />
      </div>

      <div className="space-y-1">
        <Label htmlFor="rb_amount" required>
          Amount
        </Label>
        <NumberInput
          id="rb_amount"
          prefix="₱"
          min="0"
          step="0.01"
          value={amount}
          onChange={(e) => setAmount(e.target.value)}
          disabled={submitting}
        />
      </div>

      <div className="grid grid-cols-2 gap-3">
        <div className="space-y-1">
          <Label htmlFor="rb_receipt_no">Receipt number</Label>
          <Input
            id="rb_receipt_no"
            value={receiptNo}
            onChange={(e) => setReceiptNo(e.target.value)}
            placeholder="OR # on the physical receipt"
            disabled={submitting}
          />
        </div>
        <div className="space-y-1">
          <Label htmlFor="rb_receipt">Receipt photo / URL</Label>
          <Input
            id="rb_receipt"
            type="url"
            value={receiptUrl}
            onChange={(e) => setReceiptUrl(e.target.value)}
            placeholder="optional — paste a link"
            disabled={submitting}
          />
        </div>
      </div>
      <p className="text-[11px] text-inkSoft -mt-3">
        Enter the printed receipt number, a link to a photo, or both.
      </p>

      <div className="space-y-1">
        <Label htmlFor="rb_notes">Notes</Label>
        <Textarea
          id="rb_notes"
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
          disabled={submitting}
          rows={2}
        />
      </div>

      {amount && Number(amount) > 0 && finalPayee ? (
        <p className="text-xs text-inkSoft bg-cream/40 border border-border rounded-md px-3 py-2">
          Will request {formatPHP(amount)} for{" "}
          <span className="font-semibold">{finalPayee}</span>. Mac or Hanneh picks the
          source account when they pay this out; an expense row will be created
          automatically in the {category} category.
        </p>
      ) : null}

      {error ? (
        <p className="text-sm text-coral bg-salmonBg/50 border border-coral/30 rounded-md px-3 py-2">
          {error}
        </p>
      ) : null}

      <div className="flex justify-end gap-2">
        <Button variant="ghost" onClick={() => router.back()} disabled={submitting}>
          Cancel
        </Button>
        <Button type="submit" disabled={submitting}>
          {submitting ? "Submitting…" : "Submit request"}
        </Button>
      </div>
    </form>
  );
}
