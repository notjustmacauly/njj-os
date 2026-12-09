import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { BillsList, type BillRow } from "./bills-list";
import { GenerateBillsButton } from "./generate-bills-button";
import { OWNER_PARTNER, OWNER_PARTNER_MANAGER, type Role } from "@/lib/roles";

// Always render fresh so newly created/issued bills show up immediately.
export const dynamic = "force-dynamic";

const READ_ROLES = OWNER_PARTNER_MANAGER;

export default async function BillsPage() {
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
  if (!role || !READ_ROLES.includes(role)) redirect("/dashboard/finance");
  const canGenerate = OWNER_PARTNER.includes(role);

  const { data: bills } = await supabase
    .from("bills")
    .select(
      "id, external_id, bill_date, due_date, status, subtotal, total, paid_amount, paid_date, paid_account_code, partner_id, wix_invoice_url, source, period_start, period_end, partner:partners(name)",
    )
    .is("deleted_at", null)
    .order("bill_date", { ascending: false })
    .order("created_at", { ascending: false });

  const normalized: BillRow[] = ((bills ?? []) as unknown as Array<{
    id: string;
    external_id: string | null;
    bill_date: string;
    due_date: string | null;
    status: BillRow["status"];
    subtotal: number | string;
    total: number | string;
    paid_amount: number | string;
    paid_date: string | null;
    paid_account_code: string | null;
    partner_id: string;
    wix_invoice_url: string | null;
    source: string | null;
    period_start: string | null;
    period_end: string | null;
    partner: { name: string } | { name: string }[] | null;
  }>).map((b) => {
    const partner = Array.isArray(b.partner) ? b.partner[0] : b.partner;
    return {
      id: b.id,
      external_id: b.external_id,
      bill_date: b.bill_date,
      due_date: b.due_date,
      status: b.status,
      subtotal: Number(b.subtotal ?? 0),
      total: Number(b.total ?? 0),
      paid_amount: Number(b.paid_amount ?? 0),
      paid_date: b.paid_date,
      paid_account_code: b.paid_account_code,
      partner_id: b.partner_id,
      partner_name: partner?.name ?? "—",
      wix_invoice_url: b.wix_invoice_url,
      source: b.source ?? "manual",
      period_start: b.period_start,
      period_end: b.period_end,
    };
  });

  // Each partner's outstanding prior balance (issued, unpaid) — drives the
  // "statement attached" hint on an agent draft.
  const priorBalance: Record<string, number> = {};
  for (const b of normalized) {
    if (b.status === "issued") {
      const bal = b.total - b.paid_amount;
      if (bal > 0) priorBalance[b.partner_id] = (priorBalance[b.partner_id] ?? 0) + bal;
    }
  }

  return (
    <div className="space-y-5">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="font-serif font-bold text-3xl text-ink">Bills</h1>
          <p className="text-sm text-inkSoft mt-1">
            B2B invoices grouping one or more delivered orders into a single payable.
          </p>
        </div>
        {canGenerate ? <GenerateBillsButton /> : null}
      </header>

      <BillsList rows={normalized} priorBalance={priorBalance} />
    </div>
  );
}
