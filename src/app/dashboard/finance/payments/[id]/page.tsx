import Link from "next/link";
import { redirect } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { createClient } from "@/lib/supabase/server";
import { PaymentDetailClient, type LedgerLink, type PaymentDetail } from "./payment-detail-client";
import { ALL_ROLES, type Role } from "@/lib/roles";
import { filterAllowedAccounts } from "@/lib/allowed-accounts";
import { RecordPager } from "@/components/record-pager";

// Staff is allowed in — RLS limits them to their own reimbursements, so the
// payment row will simply come back null for anything else (rendered as
// "Payment not found").
const READ_ROLES = ALL_ROLES;

export default async function PaymentDetailPage({
  params,
}: {
  params: { id: string };
}) {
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
  const role = roleRow?.role as Role | null;
  if (!role || !READ_ROLES.includes(role)) redirect("/dashboard");

  const [{ data: payment }, { data: accounts }, ledgerRes] = await Promise.all([
    supabase
      .from("payments")
      .select(
        "id, external_id, created_at, type, purpose, payee, paid_to, receipt_no, category, amount, account_code, transfer_to_account_code, status, approved_at, approved_by_user_id, paid_at, paid_date, purchase_date, paid_by_user_id, requested_by_user_id, requested_by_name, ledger_entry_id_out, ledger_entry_id_in, cancelled_at, cancelled_by_user_id, cancel_reason, notes",
      )
      .eq("id", params.id)
      .maybeSingle(),
    supabase.from("accounts").select("code, name").eq("is_active", true).order("name"),
    // Staff can't read ledger_entries (RLS is ops+); for staff this just
    // returns an empty list, which the detail page renders gracefully.
    role === "staff"
      ? Promise.resolve({ data: [] as unknown[] })
      : supabase
          .from("ledger_entries")
          .select("id, occurred_at, account_code, direction, amount, description, ref_external_id")
          .eq("ref_id", params.id)
          .order("occurred_at", { ascending: true }),
  ]);
  const ledgerEntries = ledgerRes.data;

  if (!payment) {
    return (
      <div className="space-y-6">
        <Link
          href="/dashboard/finance/payments"
          className="inline-flex items-center gap-1.5 text-sm text-inkSoft hover:text-ink"
        >
          <ArrowLeft className="w-4 h-4" />
          Back to payments
        </Link>
        <p className="text-sm text-inkSoft">Payment not found.</p>
      </div>
    );
  }

  const isReimbursement = payment.type === "reimbursement";
  const backHref = isReimbursement
    ? "/dashboard/finance/reimbursements"
    : "/dashboard/finance/payments";

  // Pull the payee's saved bank/account details so the approver can see where
  // to actually send the money. The payee field is free text and often carries
  // a qualifier like "Alex Unabia (Shuttlecocks)", so an exact name match alone
  // misses the directory entry. We try the full text first, then the name with
  // any trailing "(...)" stripped, and prefer the exact hit.
  let payeeAccount: {
    id: string | null;
    name: string;
    bank_name: string | null;
    account_number: string | null;
    account_name: string | null;
    contact_number: string | null;
    notes: string | null;
  } | null = null;
  if (payment.payee && payment.type !== "transfer") {
    const raw = payment.payee.trim().toLowerCase();
    const stripped = raw.replace(/\s*\([^)]*\)\s*$/, "").trim();
    const keys = Array.from(new Set([raw, stripped].filter(Boolean)));
    const { data: pds } = await supabase
      .from("payees")
      .select("id, name, normalized_name, bank_name, account_number, account_name, contact_number, notes")
      .in("normalized_name", keys)
      .is("deleted_at", null);
    const rows = (pds ?? []) as Array<{
      id: string;
      name: string;
      normalized_name: string;
      bank_name: string | null;
      account_number: string | null;
      account_name: string | null;
      contact_number: string | null;
      notes: string | null;
    }>;
    const pick =
      rows.find((r) => r.normalized_name === raw) ??
      rows.find((r) => r.normalized_name === stripped) ??
      null;
    payeeAccount = pick
      ? {
          id: pick.id,
          name: pick.name,
          bank_name: pick.bank_name,
          account_number: pick.account_number,
          account_name: pick.account_name,
          contact_number: pick.contact_number,
          notes: pick.notes,
        }
      : {
          // No directory entry yet — let the approver add one inline.
          id: null,
          name: payment.payee.trim(),
          bank_name: null,
          account_number: null,
          account_name: null,
          contact_number: null,
          notes: null,
        };
  }

  // For reimbursements, also fetch the auto-created expense (when payment is paid).
  let linkedExpense: { id: string; external_id: string | null; category: string } | null = null;
  if (isReimbursement && payment.status === "paid" && payment.external_id) {
    const { data: exp } = await supabase
      .from("expenses")
      .select("id, external_id, category")
      .eq("payment_ref", payment.external_id)
      .is("deleted_at", null)
      .limit(1)
      .maybeSingle();
    linkedExpense = exp;
  }

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between gap-2">
        <Link
          href={backHref}
          className="inline-flex items-center gap-1.5 text-sm text-inkSoft hover:text-ink"
        >
          <ArrowLeft className="w-4 h-4" />
          Back to {isReimbursement ? "reimbursements" : "payments"}
        </Link>
        <RecordPager
          entity={isReimbursement ? "reimbursements" : "payments"}
          current={params.id}
          basePath="/dashboard/finance/payments"
        />
      </div>

      <PaymentDetailClient
        role={role}
        currentUserId={user.id}
        payment={payment as PaymentDetail}
        accounts={(accounts ?? []) as Array<{ code: string; name: string }>}
        allowedAccounts={await filterAllowedAccounts(
          supabase,
          role,
          user.id,
          (accounts ?? []) as Array<{ code: string; name: string }>,
        )}
        ledgerEntries={(ledgerEntries ?? []) as LedgerLink[]}
        linkedExpense={linkedExpense}
        payeeAccount={payeeAccount}
      />
    </div>
  );
}
