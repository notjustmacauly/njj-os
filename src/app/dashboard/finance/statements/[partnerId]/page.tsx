import Link from "next/link";
import { redirect } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { createClient } from "@/lib/supabase/server";
import { COMPANY } from "@/lib/company";
import { formatDate, formatPHP } from "@/lib/utils";
import { OWNER_PARTNER_MANAGER, type Role } from "@/lib/roles";
import { PrintButton } from "@/app/bill/[id]/print-button";

export const dynamic = "force-dynamic";

type SoaLine = {
  external_id: string | null;
  bill_date: string;
  due_date: string | null;
  total: number | string;
  paid_amount: number | string;
  balance: number | string;
  days_overdue: number | string;
};
type Soa = {
  as_of: string;
  partner: {
    id: string;
    external_id: string | null;
    name: string;
    registered_business_name: string | null;
    address: string | null;
    city: string | null;
    tin: string | null;
    email: string | null;
    contact: string | null;
  };
  lines: SoaLine[];
  aging: {
    not_due: number | string;
    d1_15: number | string;
    d16_30: number | string;
    d31_plus: number | string;
    total: number | string;
  };
  total_outstanding: number | string;
};

export default async function StatementPage({
  params,
}: {
  params: Promise<{ partnerId: string }>;
}) {
  const { partnerId } = await params;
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
  if (!role || !OWNER_PARTNER_MANAGER.includes(role)) redirect("/dashboard/finance");

  const { data, error } = await supabase.rpc("get_statement_of_account", {
    p_partner_id: partnerId,
  });

  if (error || !data) {
    return (
      <div className="space-y-4">
        <Link
          href="/dashboard/finance/bills"
          className="inline-flex items-center gap-1.5 text-sm text-inkSoft hover:text-berry"
        >
          <ArrowLeft className="w-4 h-4" /> Back to Bills
        </Link>
        <p className="text-sm text-coral">
          {error?.message ?? "Couldn't load this statement."}
        </p>
      </div>
    );
  }

  const soa = data as unknown as Soa;
  const p = soa.partner;
  const billTo = p.registered_business_name || p.name;
  const aging = soa.aging;
  const bands: { label: string; value: number }[] = [
    { label: "Not yet due", value: Number(aging.not_due) },
    { label: "1–15 days", value: Number(aging.d1_15) },
    { label: "16–30 days", value: Number(aging.d16_30) },
    { label: "31+ days", value: Number(aging.d31_plus) },
  ];
  const totalOutstanding = Number(soa.total_outstanding);

  return (
    <div className="space-y-4">
      {/* Toolbar — not printed. */}
      <div className="print:hidden flex items-center justify-between gap-3">
        <Link
          href="/dashboard/finance/bills"
          className="inline-flex items-center gap-1.5 text-sm text-inkSoft hover:text-berry"
        >
          <ArrowLeft className="w-4 h-4" /> Back to Bills
        </Link>
        <PrintButton />
      </div>

      <div className="mx-auto max-w-3xl bg-white border border-border rounded-lg shadow-card p-8 print:shadow-none print:border-0 print:p-0">
        {/* Header: seller + title */}
        <div className="flex items-start justify-between gap-6 pb-6 border-b border-border">
          <div>
            <div className="font-serif font-bold text-xl text-ink">{COMPANY.registeredName}</div>
            <div className="text-xs text-inkSoft mt-1 leading-relaxed">
              {COMPANY.address}
              <br />
              TIN {COMPANY.tin} · {COMPANY.email}
            </div>
          </div>
          <div className="text-right">
            <div className="font-serif font-bold text-2xl text-ink uppercase tracking-smallcaps">
              Statement
            </div>
            <div className="text-xs text-inkSoft mt-1">of Account</div>
            <div className="text-xs text-inkSoft mt-2">As of {formatDate(soa.as_of)}</div>
          </div>
        </div>

        {/* Bill-to */}
        <div className="py-5 border-b border-border">
          <div className="text-[10px] uppercase tracking-smallcaps font-semibold text-inkSoft mb-1">
            Statement for
          </div>
          <div className="font-semibold text-ink">{billTo}</div>
          {p.registered_business_name && p.registered_business_name !== p.name ? (
            <div className="text-xs text-inkSoft">{p.name}</div>
          ) : null}
          <div className="text-xs text-inkSoft mt-0.5 leading-relaxed">
            {p.address ? <>{p.address}<br /></> : null}
            {p.city ? <>{p.city}<br /></> : null}
            {p.tin ? <>TIN {p.tin}</> : null}
          </div>
        </div>

        {/* Lines */}
        {soa.lines.length === 0 ? (
          <div className="py-10 text-center text-sm text-inkSoft">
            No outstanding balance. All issued bills are settled.
          </div>
        ) : (
          <table className="w-full text-sm mt-5">
            <thead>
              <tr className="text-left text-inkSoft border-b border-border">
                <th className="py-2 font-semibold">Bill #</th>
                <th className="py-2 font-semibold">Bill date</th>
                <th className="py-2 font-semibold">Due</th>
                <th className="py-2 font-semibold text-right">Amount</th>
                <th className="py-2 font-semibold text-right">Balance</th>
                <th className="py-2 font-semibold text-right">Overdue</th>
              </tr>
            </thead>
            <tbody>
              {soa.lines.map((l, i) => {
                const overdue = Number(l.days_overdue);
                return (
                  <tr key={l.external_id ?? i} className="border-b border-border/60">
                    <td className="py-2 font-mono text-xs">{l.external_id ?? "—"}</td>
                    <td className="py-2 text-xs text-inkSoft">{formatDate(l.bill_date)}</td>
                    <td className="py-2 text-xs text-inkSoft">
                      {l.due_date ? formatDate(l.due_date) : "—"}
                    </td>
                    <td className="py-2 text-right font-mono tabular-nums">
                      {formatPHP(Number(l.total))}
                    </td>
                    <td className="py-2 text-right font-mono tabular-nums">
                      {formatPHP(Number(l.balance))}
                    </td>
                    <td
                      className={`py-2 text-right text-xs tabular-nums ${overdue > 30 ? "text-coral font-semibold" : overdue > 0 ? "text-coral" : "text-inkSoft"}`}
                    >
                      {overdue > 0 ? `${overdue}d` : "—"}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}

        {/* Aging + total */}
        {soa.lines.length > 0 ? (
          <div className="mt-6 flex flex-col sm:flex-row sm:items-end sm:justify-between gap-4">
            <div className="grid grid-cols-4 gap-px bg-border rounded-md overflow-hidden text-center flex-1 max-w-md">
              {bands.map((b) => (
                <div key={b.label} className="bg-white px-2 py-2">
                  <div className="text-[9px] uppercase tracking-smallcaps text-inkSoft">
                    {b.label}
                  </div>
                  <div className="text-xs font-mono tabular-nums text-ink mt-0.5">
                    {formatPHP(b.value)}
                  </div>
                </div>
              ))}
            </div>
            <div className="text-right">
              <div className="text-[10px] uppercase tracking-smallcaps font-semibold text-inkSoft">
                Total outstanding
              </div>
              <div className="font-serif font-bold text-2xl text-berry tabular-nums">
                {formatPHP(totalOutstanding)}
              </div>
            </div>
          </div>
        ) : null}

        {/* Pay-to */}
        {totalOutstanding > 0 && COMPANY.paymentAccounts.length > 0 ? (
          <div className="mt-8 pt-5 border-t border-border">
            <div className="text-[10px] uppercase tracking-smallcaps font-semibold text-inkSoft mb-2">
              Please settle to
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              {COMPANY.paymentAccounts.map((a) => (
                <div key={a.accountNumber} className="leading-relaxed">
                  <div className="font-semibold text-ink">{a.label}</div>
                  <div className="text-inkSoft">
                    {a.bank}
                    <br />
                    {a.accountName}
                    <br />
                    {a.accountNumber}
                  </div>
                </div>
              ))}
            </div>
          </div>
        ) : null}

        <p className="mt-8 text-[10px] text-inkSoft">
          This statement reflects issued bills with an outstanding balance as of{" "}
          {formatDate(soa.as_of)}. Payments in transit may not yet be reflected.
        </p>
      </div>
    </div>
  );
}
