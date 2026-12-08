import { authenticateWidget, widgetErrorResponse } from "@/lib/widgets/auth";
import { parseQuery, json, ok, n } from "@/lib/widgets/respond";
import { envelope, periodBounds, money, num } from "@/lib/widgets/contract";

// Widget — Pending Payments & Reimbursements.
// Outstanding (pending + approved) money in the payments queue, split into
// general payments vs reimbursements, with the biggest open items and how long
// the oldest has been waiting. Payments have no due date, so "age" is measured
// from purchase_date (fallback created_at) — the honest stand-in for ageing.
export const dynamic = "force-dynamic";
export const runtime = "nodejs";

type Bucket = { total: number; pending: number; approved: number; count: number };
type Item = { external_id: string; type: string; status: string; label: string; amount: number; age_days: number };
type Pending = {
  total_outstanding: number;
  pending_total: number;
  approved_total: number;
  count: number;
  oldest_days: number | null;
  payments: Bucket;
  reimbursements: Bucket;
  items: Item[];
};

export async function GET(req: Request) {
  try {
    const { period } = parseQuery(req, "company");
    const { role, supabase } = await authenticateWidget(req);
    const b = periodBounds(period);

    const res = await supabase.rpc("ceo_pending_payments", { p_from: b.from, p_to: b.to });
    const p = (ok(res, "pending_payments") ?? {}) as Partial<Pending>;
    const pay = (p.payments ?? {}) as Partial<Bucket>;
    const rb = (p.reimbursements ?? {}) as Partial<Bucket>;

    const bucket = (x: Partial<Bucket>) => ({
      total: money(n(x.total), "outstanding"),
      pending: money(n(x.pending), "outstanding"),
      approved: money(n(x.approved), "outstanding"),
      count: num(n(x.count), "count"),
    });

    const data = {
      total_outstanding: money(n(p.total_outstanding), "outstanding"),
      pending_total: money(n(p.pending_total), "outstanding"),
      approved_total: money(n(p.approved_total), "outstanding"),
      count: num(n(p.count), "count"),
      oldest_days: num(n(p.oldest_days), "actual"),
      payments: bucket(pay),
      reimbursements: bucket(rb),
      items: (p.items ?? []).map((it) => ({
        external_id: it.external_id,
        type: it.type,
        status: it.status,
        label: it.label,
        amount: money(n(it.amount), "outstanding"),
        age_days: num(n(it.age_days), "actual"),
      })),
      deep_link: "/dashboard/finance/payments",
    };

    const notes = [
      "Outstanding = payments with status pending or approved (approved = cleared, awaiting payout).",
      "Payments = type 'general'; Reimbursements = type 'reimbursement'.",
      "No due date exists; 'age' is days since purchase date (fallback created), not an overdue clock.",
    ];
    return json(envelope("pending_payments", { tier: role, unit: "company", period, period_label: b.label, notes }, data));
  } catch (e) {
    return widgetErrorResponse(e);
  }
}
