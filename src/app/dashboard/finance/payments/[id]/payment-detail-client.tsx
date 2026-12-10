"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowDownLeft, ArrowUpRight } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import type { Role } from "@/lib/roles";
import { Button } from "@/components/ui/button";
import { DateInput } from "@/components/ui/date-input";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Modal } from "@/components/ui/modal";
import { NumberInput } from "@/components/ui/number-input";
import { Select } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { useToast } from "@/components/ui/toast";
import { cn, formatDate, formatPHP } from "@/lib/utils";
import { FINANCE_CATEGORIES } from "../../categories";
import { accountEmoji } from "../../account-icons";

export type PaymentDetail = {
  id: string;
  external_id: string | null;
  created_at: string;
  type: "general" | "transfer" | "reimbursement";
  purpose: string;
  payee: string | null;
  paid_to: string | null;
  receipt_no: string | null;
  category: string | null;
  amount: number | string;
  account_code: string | null;
  transfer_to_account_code: string | null;
  status: "pending" | "approved" | "paid" | "cancelled";
  approved_at: string | null;
  approved_by_user_id: string | null;
  paid_at: string | null;
  paid_date: string | null;
  purchase_date: string | null;
  requested_by_user_id: string | null;
  requested_by_name: string | null;
  ledger_entry_id_out: string | null;
  ledger_entry_id_in: string | null;
  cancelled_at: string | null;
  cancel_reason: string | null;
  notes: string | null;
};

export type PayeeAccount = {
  id: string | null;
  name: string;
  bank_name: string | null;
  account_number: string | null;
  account_name: string | null;
  contact_number: string | null;
  notes: string | null;
};

export type LedgerLink = {
  id: string;
  occurred_at: string;
  account_code: string;
  direction: "in" | "out";
  amount: number | string;
  description: string | null;
  ref_external_id: string | null;
};

const STATUS_TONE: Record<PaymentDetail["status"], string> = {
  pending: "bg-yellowBg text-yellow",
  approved: "bg-periBg text-peri",
  paid: "bg-greenBg text-green",
  cancelled: "bg-creamDk text-inkSoft",
};

const STATUS_LABEL: Record<PaymentDetail["status"], string> = {
  pending: "pending approval",
  approved: "approved",
  paid: "paid",
  cancelled: "cancelled",
};

function todayIso(): string {
  return new Date().toISOString().slice(0, 10);
}

function formatStamp(iso: string | null): string {
  if (!iso) return "—";
  const d = new Date(iso);
  return d.toLocaleString("en-PH", {
    timeZone: "Asia/Manila",
    year: "numeric",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

export function PaymentDetailClient({
  role,
  currentUserId,
  payment,
  accounts,
  allowedAccounts,
  ledgerEntries,
  linkedExpense,
  payeeAccount,
}: {
  role: Role;
  currentUserId: string;
  payment: PaymentDetail;
  accounts: Array<{ code: string; name: string }>;
  allowedAccounts: Array<{ code: string; name: string }>;
  ledgerEntries: LedgerLink[];
  linkedExpense: { id: string; external_id: string | null; category: string } | null;
  payeeAccount: PayeeAccount | null;
}) {
  const canEditPayees = role === "owner" || role === "partner" || role === "manager";
  const router = useRouter();
  const toast = useToast();

  const isOwnRequest = payment.requested_by_user_id === currentUserId;
  const isReimb = payment.type === "reimbursement";

  // State-machine action gates per the approval brief:
  //  - Approve (non-reimb only):     pending → approved by owner/partner
  //  - Pay   (non-reimb):            approved → paid by owner/partner
  //  - Pay   (reimb):                pending → paid by owner only (auto-creates expense)
  //  - Cancel: pending OR approved
  //      owner/partner: any non-reimb (and reimb if owner)
  //      manager: own non-reimb pending only
  //      staff: own pending reimbursement only
  const canApprove =
    !isReimb &&
    payment.status === "pending" &&
    (role === "owner" || role === "partner");
  // Per 20260518130000_partner_pays_reimbursements_and_lot_void_actor:
  // partner can now pay reimbursements too.
  const canPay = isReimb
    ? payment.status === "pending" && (role === "owner" || role === "partner")
    : payment.status === "approved" && (role === "owner" || role === "partner");
  // Reimbursements submit without an account; the payer picks one in the
  // Pay modal. Existing reimbursements with a pre-set account skip the picker.
  const reimbNeedsAccount = isReimb && payment.account_code == null;
  const canCancel =
    payment.status === "pending" || payment.status === "approved"
      ? role === "owner" ||
        (role === "partner" && !isReimb) ||
        (role === "manager" && !isReimb && isOwnRequest && payment.status === "pending") ||
        (role === "staff" && isReimb && isOwnRequest && payment.status === "pending")
      : false;

  const accountNameByCode: Record<string, string> = {};
  for (const a of accounts) accountNameByCode[a.code] = a.name;

  const [showPay, setShowPay] = React.useState(false);
  const [paidDate, setPaidDate] = React.useState(todayIso());
  const [payAccount, setPayAccount] = React.useState<string>(
    payment.account_code ?? allowedAccounts[0]?.code ?? "",
  );
  const [paying, setPaying] = React.useState(false);
  const [payError, setPayError] = React.useState<string | null>(null);

  const [showCancel, setShowCancel] = React.useState(false);
  const [cancelReason, setCancelReason] = React.useState("");
  const [cancelling, setCancelling] = React.useState(false);
  const [cancelError, setCancelError] = React.useState<string | null>(null);

  // Approve modal — locks the account and lets the approver correct the
  // details (amount / payee / category / purpose) before approving.
  const [showApprove, setShowApprove] = React.useState(false);
  const [approveAccount, setApproveAccount] = React.useState<string>(
    payment.account_code ?? allowedAccounts[0]?.code ?? "",
  );
  const [approveAmount, setApproveAmount] = React.useState(String(payment.amount ?? ""));
  const [approvePayee, setApprovePayee] = React.useState(payment.payee ?? "");
  const [approveCategory, setApproveCategory] = React.useState(payment.category ?? "");
  const [approvePurpose, setApprovePurpose] = React.useState(payment.purpose ?? "");
  const [approvePurchaseDate, setApprovePurchaseDate] = React.useState(payment.purchase_date ?? "");
  const [approveNotes, setApproveNotes] = React.useState("");
  const [approving, setApproving] = React.useState(false);
  const [approveError, setApproveError] = React.useState<string | null>(null);

  React.useEffect(() => {
    if (showApprove) {
      setApproveAccount(payment.account_code ?? allowedAccounts[0]?.code ?? "");
      setApproveAmount(String(payment.amount ?? ""));
      setApprovePayee(payment.payee ?? "");
      setApproveCategory(payment.category ?? "");
      setApprovePurpose(payment.purpose ?? "");
      setApprovePurchaseDate(payment.purchase_date ?? "");
      setApproveNotes("");
      setApproveError(null);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [showApprove]);

  async function handleApprove() {
    if (approving) return;
    if (!approveAccount) {
      setApproveError("Pick an account to lock for payment.");
      return;
    }
    const amt = Number(approveAmount);
    if (!Number.isFinite(amt) || amt <= 0) {
      setApproveError("Amount must be greater than 0.");
      return;
    }
    setApproving(true);
    setApproveError(null);
    const supabase = createClient();
    const { error } = await supabase.rpc("approve_payment", {
      p_payment_id: payment.id,
      p_account_code: approveAccount,
      p_notes: approveNotes.trim() || null,
      p_amount: amt,
      p_payee: isTransfer ? null : approvePayee.trim(),
      p_category: isTransfer ? null : approveCategory,
      p_purpose: approvePurpose.trim(),
      p_purchase_date: isTransfer ? null : approvePurchaseDate || null,
    });
    setApproving(false);
    if (error) {
      setApproveError(error.message);
      return;
    }
    toast.push("Payment approved · account locked", "success");
    setShowApprove(false);
    router.refresh();
  }

  async function handlePay() {
    if (paying) return;
    if (reimbNeedsAccount && !payAccount) {
      setPayError("Pick the company account that's paying this back.");
      return;
    }
    setPaying(true);
    setPayError(null);
    const supabase = createClient();
    const { error } = await supabase.rpc("pay_payment", {
      p_payment_id: payment.id,
      p_paid_date: paidDate,
      // Reimbursements with no pre-set account need the picker value;
      // anything else has the account already locked from approval and
      // can omit the arg (RPC will read it from the row).
      ...(reimbNeedsAccount ? { p_account_code: payAccount } : {}),
    });
    setPaying(false);
    if (error) {
      setPayError(error.message);
      return;
    }
    toast.push("Payment marked paid · ledger updated", "success");
    setShowPay(false);
    router.refresh();
  }

  async function handleCancel() {
    if (cancelling) return;
    setCancelling(true);
    setCancelError(null);
    const supabase = createClient();
    let error: { message: string } | null = null;
    if (role === "staff") {
      // cancel_payment RPC requires admin/manager; the staff-reimbursement
      // migration grants direct UPDATE via RLS for own pending rows instead.
      const { error: e } = await supabase
        .from("payments")
        .update({
          status: "cancelled",
          cancelled_at: new Date().toISOString(),
          cancelled_by_user_id: currentUserId,
          cancel_reason: cancelReason.trim() || null,
        })
        .eq("id", payment.id);
      error = e;
    } else {
      const { error: e } = await supabase.rpc("cancel_payment", {
        p_payment_id: payment.id,
        p_reason: cancelReason.trim() || null,
      });
      error = e;
    }
    setCancelling(false);
    if (error) {
      setCancelError(error.message);
      return;
    }
    toast.push("Payment cancelled", "success");
    setShowCancel(false);
    router.refresh();
  }

  const isTransfer = payment.type === "transfer";

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-serif font-bold text-3xl text-ink">
            <span aria-hidden className="mr-2">
              {isTransfer ? "🔁" : isReimb ? "🤝" : "💸"}
            </span>
            {payment.purpose}
          </h1>
          <div className="flex items-center gap-2 text-sm text-inkSoft mt-1">
            <span className="font-mono">{payment.external_id ?? payment.id.slice(0, 8)}</span>
            <span
              className={cn(
                "inline-flex items-center rounded-full px-2 py-0.5 text-xs font-semibold",
                STATUS_TONE[payment.status],
              )}
            >
              {STATUS_LABEL[payment.status]}
            </span>
            <span className="capitalize">· {payment.type}</span>
          </div>
        </div>
        <div className="flex gap-2 flex-wrap">
          {canCancel ? (
            <Button variant="dangerGhost" onClick={() => setShowCancel(true)}>
              Cancel
            </Button>
          ) : null}
          {canApprove ? (
            <Button onClick={() => setShowApprove(true)}>Approve</Button>
          ) : null}
          {canPay ? <Button onClick={() => setShowPay(true)}>Mark paid</Button> : null}
        </div>
      </header>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        <div className="lg:col-span-2 bg-white border border-border rounded-lg shadow-card p-5 space-y-3 text-sm">
          <Row label="Amount" value={<span className="font-mono text-coral text-lg">{formatPHP(payment.amount)}</span>} />
          <Row
            label="From"
            value={
              payment.account_code ? (
                <span>
                  <span aria-hidden className="mr-1">{accountEmoji(payment.account_code)}</span>
                  {accountNameByCode[payment.account_code] ?? payment.account_code}
                </span>
              ) : (
                <span className="text-inkSoft italic">
                  Not yet picked · approver locks the account
                </span>
              )
            }
          />
          {isTransfer && payment.transfer_to_account_code ? (
            <Row
              label="To"
              value={
                <span>
                  <span aria-hidden className="mr-1">
                    {accountEmoji(payment.transfer_to_account_code)}
                  </span>
                  {accountNameByCode[payment.transfer_to_account_code] ?? payment.transfer_to_account_code}
                </span>
              }
            />
          ) : null}
          {!isTransfer && payment.payee ? (
            <Row
              label={payment.type === "reimbursement" ? "Reimburse to" : "Payee"}
              value={payment.payee}
            />
          ) : null}
          {payment.type === "reimbursement" && payment.paid_to ? (
            <Row label="Paid to (store / supplier)" value={payment.paid_to} />
          ) : null}
          {payment.receipt_no ? <Row label="Receipt #" value={payment.receipt_no} /> : null}
          {!isTransfer && payeeAccount ? (
            <WhereToPay initial={payeeAccount} canEdit={canEditPayees} />
          ) : null}
          {payment.category ? <Row label="Category" value={payment.category} /> : null}
          {payment.purchase_date ? (
            <Row label="Purchased" value={formatDate(payment.purchase_date)} />
          ) : null}
          {payment.notes ? <Row label="Notes" value={payment.notes} /> : null}
          {payment.requested_by_name ? (
            <Row label="Requested by" value={payment.requested_by_name} />
          ) : null}

          {linkedExpense ? (
            <Row
              label="Linked expense"
              value={
                <Link
                  href={`/dashboard/finance/expenses?highlight=${linkedExpense.id}`}
                  className="text-berry hover:underline"
                >
                  ✓ Logged as {linkedExpense.external_id ?? "expense"} ({linkedExpense.category})
                </Link>
              }
            />
          ) : null}
        </div>

        <div className="bg-white border border-border rounded-lg shadow-card p-5 space-y-3 text-sm">
          <h2 className="font-serif font-bold text-lg text-ink">Timeline</h2>
          <Step
            label="Requested"
            stamp={payment.created_at}
            actor={payment.requested_by_name ?? "—"}
            active
          />
          {payment.approved_at ? (
            <Step
              label="Approved"
              stamp={payment.approved_at}
              actor={
                payment.account_code
                  ? `Locked: ${accountNameByCode[payment.account_code] ?? payment.account_code}`
                  : "—"
              }
              active
            />
          ) : null}
          {payment.status === "paid" ? (
            <Step
              label="Paid"
              stamp={payment.paid_at}
              actor={`Paid date: ${payment.paid_date ? formatDate(payment.paid_date) : "—"}`}
              active
              tone="success"
            />
          ) : null}
          {payment.status === "cancelled" ? (
            <Step
              label="Cancelled"
              stamp={payment.cancelled_at}
              actor={payment.cancel_reason ?? "No reason given"}
              active
              tone="danger"
            />
          ) : null}
          {payment.status === "pending" ? (
            <Step
              label={isReimb ? "Awaiting payout" : "Awaiting approval"}
              stamp={null}
              actor="—"
              tone="muted"
            />
          ) : null}
          {payment.status === "approved" ? (
            <Step label="Awaiting payout" stamp={null} actor="—" tone="muted" />
          ) : null}
        </div>
      </div>

      <section>
        <h2 className="font-serif font-bold text-lg text-ink mb-3">Linked ledger entries</h2>
        {ledgerEntries.length === 0 ? (
          <p className="text-sm text-inkSoft">No ledger entries yet — pending payments don&rsquo;t post.</p>
        ) : (
          <div className="bg-white border border-border rounded-lg shadow-card overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-cream text-inkSoft">
                <tr className="text-left">
                  <th className="px-4 py-2 font-semibold w-32">When</th>
                  <th className="px-4 py-2 font-semibold w-40">Account</th>
                  <th className="px-4 py-2 font-semibold">Description</th>
                  <th className="px-4 py-2 font-semibold w-12 text-center">Dir</th>
                  <th className="px-4 py-2 font-semibold w-28 text-right">Amount</th>
                </tr>
              </thead>
              <tbody>
                {ledgerEntries.map((e) => (
                  <tr key={e.id} className="border-t border-border">
                    <td className="px-4 py-2.5 text-xs text-inkSoft whitespace-nowrap">
                      {formatDate(e.occurred_at)}
                    </td>
                    <td className="px-4 py-2.5 text-xs">
                      <span aria-hidden className="mr-1">
                        {accountEmoji(e.account_code)}
                      </span>
                      {accountNameByCode[e.account_code] ?? e.account_code}
                    </td>
                    <td className="px-4 py-2.5 truncate">{e.description ?? "—"}</td>
                    <td className="px-4 py-2.5 text-center">
                      {e.direction === "in" ? (
                        <ArrowDownLeft className="w-4 h-4 inline text-berry" />
                      ) : (
                        <ArrowUpRight className="w-4 h-4 inline text-coral" />
                      )}
                    </td>
                    <td
                      className={cn(
                        "px-4 py-2.5 text-right font-mono font-semibold tabular-nums",
                        e.direction === "in" ? "text-berry" : "text-coral",
                      )}
                    >
                      {e.direction === "in" ? "+" : "−"}
                      {formatPHP(e.amount)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <Modal
        open={showApprove}
        onClose={approving ? () => {} : () => setShowApprove(false)}
        title={`Approve payment to ${payment.payee ?? "—"} for ${formatPHP(payment.amount)}?`}
        description={`Purpose: ${payment.purpose} · Submitted by: ${payment.requested_by_name ?? "—"}`}
        size="md"
        footer={
          <>
            <Button variant="ghost" onClick={() => setShowApprove(false)} disabled={approving}>
              Cancel
            </Button>
            <Button onClick={handleApprove} disabled={approving || !approveAccount}>
              {approving ? "Approving…" : "Approve & lock account →"}
            </Button>
          </>
        }
      >
        <div className="space-y-3">
          <p className="text-[11px] text-inkSoft">
            Review and correct the details before approving — changes are saved with the approval.
          </p>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1">
              <Label htmlFor="approve_amount" required>
                Amount
              </Label>
              <NumberInput
                id="approve_amount"
                prefix="₱"
                min="0"
                step="1"
                value={approveAmount}
                onChange={(e) => setApproveAmount(e.target.value)}
                disabled={approving}
              />
            </div>
            {!isTransfer ? (
              <div className="space-y-1">
                <Label htmlFor="approve_category">Category</Label>
                <Select
                  id="approve_category"
                  value={approveCategory}
                  onChange={(e) => setApproveCategory(e.target.value)}
                  disabled={approving}
                >
                  <option value="">— none —</option>
                  {FINANCE_CATEGORIES.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </Select>
              </div>
            ) : null}
          </div>

          {!isTransfer ? (
            <div className="space-y-1">
              <Label htmlFor="approve_payee">Payee</Label>
              <Input
                id="approve_payee"
                value={approvePayee}
                onChange={(e) => setApprovePayee(e.target.value)}
                disabled={approving}
              />
            </div>
          ) : null}

          <div className="space-y-1">
            <Label htmlFor="approve_purpose">Purpose</Label>
            <Input
              id="approve_purpose"
              value={approvePurpose}
              onChange={(e) => setApprovePurpose(e.target.value)}
              disabled={approving}
            />
          </div>

          {!isTransfer ? (
            <div className="space-y-1">
              <Label htmlFor="approve_purchase_date">Purchase date</Label>
              <DateInput
                id="approve_purchase_date"
                value={approvePurchaseDate}
                onChange={(e) => setApprovePurchaseDate(e.target.value)}
                disabled={approving}
              />
              <p className="text-[11px] text-inkSoft">
                When it was actually bought (optional). Separate from the paid date.
              </p>
            </div>
          ) : null}

          <div className="space-y-1">
            <Label htmlFor="approve_account" required>
              Pay from
            </Label>
            {allowedAccounts.length === 0 ? (
              <p className="text-sm text-coral bg-salmonBg/50 border border-coral/30 rounded-md px-3 py-2">
                You don&rsquo;t have access to any accounts. Ask the owner to grant access.
              </p>
            ) : (
              <Select
                id="approve_account"
                value={approveAccount}
                onChange={(e) => setApproveAccount(e.target.value)}
                disabled={approving}
              >
                {allowedAccounts.map((a) => (
                  <option key={a.code} value={a.code}>
                    {a.name}
                  </option>
                ))}
              </Select>
            )}
            <p className="text-[11px] text-inkSoft">
              The chosen account is locked for the eventual payout. Only accounts you have
              access to are listed.
            </p>
          </div>
          <div className="space-y-1">
            <Label htmlFor="approve_notes">Notes (optional)</Label>
            <Textarea
              id="approve_notes"
              value={approveNotes}
              onChange={(e) => setApproveNotes(e.target.value)}
              rows={2}
              disabled={approving}
            />
          </div>
          {approveError ? (
            <p className="text-sm text-coral bg-salmonBg/50 border border-coral/30 rounded-md px-3 py-2">
              {approveError}
            </p>
          ) : null}
        </div>
      </Modal>

      <Modal
        open={showPay}
        onClose={paying ? () => {} : () => setShowPay(false)}
        title={
          isReimb
            ? `Pay back ${formatPHP(payment.amount)} to ${payment.payee ?? "—"} for "${payment.purpose}"`
            : "Mark payment paid"
        }
        description={
          reimbNeedsAccount
            ? "Choose which company account is paying this back."
            : payment.account_code
              ? `Pay ${formatPHP(payment.amount)} from ${accountNameByCode[payment.account_code] ?? payment.account_code}?`
              : `Pay ${formatPHP(payment.amount)}?`
        }
        size={reimbNeedsAccount ? "md" : "sm"}
        footer={
          <>
            <Button variant="ghost" onClick={() => setShowPay(false)} disabled={paying}>
              Cancel
            </Button>
            <Button
              onClick={handlePay}
              disabled={paying || (reimbNeedsAccount && !payAccount)}
            >
              {paying ? "Posting…" : isReimb ? "Confirm & Pay →" : "Confirm pay"}
            </Button>
          </>
        }
      >
        <div className="space-y-3">
          {reimbNeedsAccount ? (
            <div className="space-y-1">
              <Label htmlFor="pay_account" required>
                Which company account is paying this back?
              </Label>
              {allowedAccounts.length === 0 ? (
                <p className="text-sm text-coral bg-salmonBg/50 border border-coral/30 rounded-md px-3 py-2">
                  You don&rsquo;t have access to any accounts. Ask the owner to grant access.
                </p>
              ) : (
                <Select
                  id="pay_account"
                  value={payAccount}
                  onChange={(e) => setPayAccount(e.target.value)}
                  disabled={paying}
                >
                  <option value="">— pick an account —</option>
                  {allowedAccounts.map((a) => (
                    <option key={a.code} value={a.code}>
                      {a.name}
                    </option>
                  ))}
                </Select>
              )}
              <p className="text-[11px] text-inkSoft">
                Only accounts you have access to are listed.
              </p>
            </div>
          ) : null}
          <div className="space-y-1">
            <Label htmlFor="paid_date" required>
              Paid date
            </Label>
            <DateInput
              id="paid_date"
              value={paidDate}
              onChange={(e) => setPaidDate(e.target.value)}
              disabled={paying}
            />
          </div>
          {isReimb ? (
            <ul className="text-xs text-inkSoft bg-cream/40 border border-border rounded-md px-3 py-2 list-disc list-inside space-y-1">
              <li>Marks the reimbursement as Paid.</li>
              <li>Posts an outflow from the chosen account.</li>
              <li>Creates a matching Expense record automatically.</li>
            </ul>
          ) : (
            <p className="text-xs text-inkSoft">
              This posts the ledger entry{isTransfer ? " (both legs for transfers)" : ""} and marks
              the payment <span className="font-mono">paid</span>. This action cannot be cancelled
              via the UI once posted.
            </p>
          )}
          {payError ? (
            <p className="text-sm text-coral bg-salmonBg/50 border border-coral/30 rounded-md px-3 py-2">
              {payError}
            </p>
          ) : null}
        </div>
      </Modal>

      <Modal
        open={showCancel}
        onClose={cancelling ? () => {} : () => setShowCancel(false)}
        title="Cancel payment request"
        description="Pending payments can be cancelled without ledger impact."
        size="sm"
        footer={
          <>
            <Button variant="ghost" onClick={() => setShowCancel(false)} disabled={cancelling}>
              Back
            </Button>
            <Button variant="dangerGhost" onClick={handleCancel} disabled={cancelling}>
              {cancelling ? "Cancelling…" : "Confirm cancel"}
            </Button>
          </>
        }
      >
        <div className="space-y-3">
          <div className="space-y-1">
            <Label htmlFor="cancel_reason">Reason</Label>
            <Textarea
              id="cancel_reason"
              value={cancelReason}
              onChange={(e) => setCancelReason(e.target.value)}
              rows={3}
              disabled={cancelling}
            />
          </div>
          {cancelError ? (
            <p className="text-sm text-coral bg-salmonBg/50 border border-coral/30 rounded-md px-3 py-2">
              {cancelError}
            </p>
          ) : null}
        </div>
      </Modal>
    </div>
  );
}

// "Where to pay" — shows the payee's saved bank/e-wallet details, and (for
// owner/partner/manager) lets them be added or edited inline, right where the
// payment is approved/paid. Saved to the shared payee directory via save_payee,
// so the details are reused on every future payment, expense, and release.
// Edits target the matched payee (by id) so a qualifier in the payment's payee
// text (e.g. "Alex Unabia (Shuttlecocks)") never fragments the directory.
function WhereToPay({ initial, canEdit }: { initial: PayeeAccount; canEdit: boolean }) {
  const router = useRouter();
  const toast = useToast();
  const [open, setOpen] = React.useState(false);
  const [saving, setSaving] = React.useState(false);
  const [bank, setBank] = React.useState(initial.bank_name ?? "");
  const [acctName, setAcctName] = React.useState(initial.account_name ?? "");
  const [acctNo, setAcctNo] = React.useState(initial.account_number ?? "");
  const [contact, setContact] = React.useState(initial.contact_number ?? "");

  const hasDetails = !!(
    initial.bank_name ||
    initial.account_number ||
    initial.account_name ||
    initial.contact_number
  );

  // Nothing to show and nobody allowed to add — render nothing.
  if (!hasDetails && !canEdit) return null;

  async function save() {
    if (saving) return;
    setSaving(true);
    const supabase = createClient();
    // save_payee replaces every field each call, so we send all of them (and
    // carry notes through untouched). p_id updates the matched row in place;
    // when there's no directory entry yet, p_name creates one.
    const { error } = await supabase.rpc("save_payee", {
      p_id: initial.id ?? undefined,
      p_name: initial.name,
      p_bank_name: bank.trim() || undefined,
      p_account_name: acctName.trim() || undefined,
      p_account_number: acctNo.trim() || undefined,
      p_contact_number: contact.trim() || undefined,
      p_notes: initial.notes ?? undefined,
    });
    setSaving(false);
    if (error) {
      toast.push(error.message, "error");
      return;
    }
    toast.push("Pay details saved", "success");
    setOpen(false);
    router.refresh();
  }

  return (
    <div className="rounded-lg border border-border bg-cream/40 p-3 space-y-1.5">
      <div className="flex items-center justify-between">
        <div className="text-[11px] uppercase tracking-smallcaps font-semibold text-inkSoft">
          Where to pay
        </div>
        {canEdit ? (
          <button
            type="button"
            onClick={() => setOpen(true)}
            className="text-[11px] font-semibold text-berry hover:underline"
          >
            {hasDetails ? "Edit" : "Add details"}
          </button>
        ) : null}
      </div>

      {hasDetails ? (
        <>
          {initial.bank_name ? <Row label="Bank / e-wallet" value={initial.bank_name} /> : null}
          {initial.account_name ? <Row label="Account name" value={initial.account_name} /> : null}
          {initial.account_number ? (
            <Row label="Account no." value={<span className="font-mono">{initial.account_number}</span>} />
          ) : null}
          {initial.contact_number ? <Row label="Contact" value={initial.contact_number} /> : null}
        </>
      ) : (
        <p className="text-xs text-inkSoft">
          No saved pay details yet — add them so you can pay right away.
        </p>
      )}

      <Modal
        open={open}
        onClose={() => {
          if (!saving) setOpen(false);
        }}
        title={`Pay details — ${initial.name}`}
        description="Saved to the payee directory and reused on every future payment, expense, and release."
        size="sm"
        footer={
          <>
            <Button variant="ghost" size="sm" onClick={() => setOpen(false)} disabled={saving}>
              Cancel
            </Button>
            <Button size="sm" onClick={save} disabled={saving}>
              {saving ? "Saving…" : "Save"}
            </Button>
          </>
        }
      >
        <div className="space-y-3">
          <div className="space-y-1">
            <Label htmlFor="wtp-bank">Bank / e-wallet</Label>
            <Input
              id="wtp-bank"
              value={bank}
              onChange={(e) => setBank(e.target.value)}
              placeholder="e.g. GCash, BPI, Maya"
              disabled={saving}
            />
          </div>
          <div className="space-y-1">
            <Label htmlFor="wtp-acct-name">Account name</Label>
            <Input
              id="wtp-acct-name"
              value={acctName}
              onChange={(e) => setAcctName(e.target.value)}
              disabled={saving}
            />
          </div>
          <div className="space-y-1">
            <Label htmlFor="wtp-acct-no">Account / mobile number</Label>
            <Input
              id="wtp-acct-no"
              value={acctNo}
              onChange={(e) => setAcctNo(e.target.value)}
              placeholder="e.g. 09XX XXX XXXX"
              disabled={saving}
            />
          </div>
          <div className="space-y-1">
            <Label htmlFor="wtp-contact">Contact number</Label>
            <Input
              id="wtp-contact"
              value={contact}
              onChange={(e) => setContact(e.target.value)}
              disabled={saving}
            />
          </div>
        </div>
      </Modal>
    </div>
  );
}

function Row({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="grid grid-cols-[110px_1fr] gap-3 items-start">
      <dt className="text-[10px] uppercase tracking-smallcaps font-semibold text-inkSoft pt-0.5">
        {label}
      </dt>
      <dd className="text-ink break-words">{value}</dd>
    </div>
  );
}

function Step({
  label,
  stamp,
  actor,
  active,
  tone = "default",
}: {
  label: string;
  stamp: string | null;
  actor: string;
  active?: boolean;
  tone?: "default" | "success" | "danger" | "muted";
}) {
  const dotTone =
    tone === "success"
      ? "bg-emerald-500"
      : tone === "danger"
        ? "bg-coral"
        : tone === "muted"
          ? "bg-cream border border-border"
          : active
            ? "bg-berry"
            : "bg-cream border border-border";
  return (
    <div className="flex items-start gap-3">
      <span aria-hidden className={cn("w-3 h-3 rounded-full mt-1.5 shrink-0", dotTone)} />
      <div className="flex-1 min-w-0">
        <div className="text-sm font-semibold text-ink">{label}</div>
        <div className="text-xs text-inkSoft">{formatStamp(stamp)}</div>
        <div className="text-xs text-inkSoft truncate">{actor}</div>
      </div>
    </div>
  );
}
