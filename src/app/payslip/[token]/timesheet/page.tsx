import Image from "next/image";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { createClient } from "@/lib/supabase/server";
import { COMPANY } from "@/lib/company";
import { formatPHP } from "@/lib/utils";
import { PrintButton } from "../print-button";

export const dynamic = "force-dynamic";

type Row = {
  label: string;
  date: string;
  start: string;
  end: string;
  hours: number | string;
  rate: number | string;
  amount: number | string;
  break1h: boolean;
};
type Timesheet = {
  run: { label: string; period_start: string; period_end: string; pay_date: string; status: string };
  name: string;
  pay_type: string;
  hours: number | string | null;
  base_amount: number | string;
  breakdown: Row[] | null;
};

function fmtDate(iso: string | null): string {
  if (!iso) return "—";
  return new Date(iso + "T00:00:00+08:00").toLocaleDateString("en-US", {
    timeZone: "Asia/Manila", month: "short", day: "numeric", year: "numeric",
  });
}
const n = (v: number | string | null | undefined) => Number(v ?? 0);
function netHours(r: Row): number {
  return Math.max(0, n(r.hours) - (r.break1h ? 1 : 0));
}

export default async function PayslipTimesheetPage({ params }: { params: { token: string } }) {
  const supabase = await createClient();
  const { data } = await supabase.rpc("get_payslip_timesheet", { p_token: params.token });
  const t = (data ?? null) as Timesheet | null;

  if (!t) {
    return (
      <div className="min-h-screen bg-cream flex items-center justify-center p-6">
        <div className="text-center">
          <p className="text-lg font-semibold text-ink">Timesheet not found</p>
          <p className="text-sm text-inkSoft mt-1">
            This link may be incorrect or the run isn&rsquo;t finalised yet. Please contact {COMPANY.email}.
          </p>
        </div>
      </div>
    );
  }

  const rows = Array.isArray(t.breakdown) ? t.breakdown : [];
  const showRate = rows.some((r) => n(r.rate) > 0);
  const totalHours = rows.reduce((s, r) => s + netHours(r), 0);
  const totalAmount = rows.reduce((s, r) => s + n(r.amount), 0);

  return (
    <div className="min-h-screen bg-cream print:bg-white">
      <div className="max-w-2xl mx-auto p-4 print:p-0">
        <div className="flex items-center justify-between mb-3 print:hidden">
          <Link
            href={`/payslip/${params.token}`}
            className="inline-flex items-center gap-1.5 text-sm text-inkSoft hover:text-ink"
          >
            <ArrowLeft className="w-4 h-4" /> Back to payslip
          </Link>
          <PrintButton />
        </div>

        <div className="bg-white border border-border rounded-xl shadow-card overflow-hidden print:border-0 print:shadow-none print:rounded-none">
          <div className="bg-salmon">
            <Image src={COMPANY.logoSrc} alt={COMPANY.brandName} width={320} height={160} priority className="w-40 h-auto p-4" />
          </div>

          <div className="p-8 space-y-7">
            <div className="flex items-start justify-between gap-6">
              <div className="text-sm">
                <div className="font-bold text-ink">{COMPANY.registeredName}</div>
                {COMPANY.address ? <div className="text-inkSoft whitespace-pre-line">{COMPANY.address}</div> : null}
                <div className="text-inkSoft">{COMPANY.email}</div>
              </div>
              <div className="text-right">
                <div className="text-2xl font-bold text-ink tracking-tight">TIMESHEET</div>
                <div className="text-xs uppercase tracking-smallcaps font-semibold text-inkSoft mt-2">Pay period</div>
                <div className="text-sm text-ink">{fmtDate(t.run.period_start)} – {fmtDate(t.run.period_end)}</div>
                <div className="text-xs text-inkSoft mt-1">Pay date {fmtDate(t.run.pay_date)}</div>
              </div>
            </div>

            {/* Employee */}
            <div className="grid grid-cols-2 gap-6 text-sm border-y border-border py-4">
              <div>
                <div className="text-xs uppercase tracking-smallcaps font-semibold text-inkSoft mb-1">Employee</div>
                <div className="font-semibold text-ink text-base">{t.name}</div>
                <div className="text-inkSoft capitalize">{t.pay_type} pay</div>
              </div>
              <div className="text-right">
                <div className="text-xs uppercase tracking-smallcaps font-semibold text-inkSoft mb-1">Total hours</div>
                <div className="text-ink">{totalHours > 0 ? `${totalHours.toFixed(2)} hrs` : "—"}</div>
              </div>
            </div>

            {/* Breakdown */}
            <div>
              <div className="text-xs uppercase tracking-smallcaps font-semibold text-inkSoft mb-2">
                Basis of pay — recorded shifts
              </div>
              {rows.length === 0 ? (
                <div className="text-sm text-inkSoft bg-cream/50 rounded-lg px-4 py-6 text-center">
                  No shift breakdown was recorded for this run
                  {t.pay_type === "fixed" ? " (fixed salary)." : "."}
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead>
                      <tr className="text-inkSoft border-b border-border">
                        <th className="py-1.5 text-left font-semibold">Date</th>
                        <th className="py-1.5 text-left font-semibold">In</th>
                        <th className="py-1.5 text-left font-semibold">Out</th>
                        <th className="py-1.5 text-right font-semibold">Hours</th>
                        {showRate ? <th className="py-1.5 text-right font-semibold">Rate</th> : null}
                        <th className="py-1.5 text-right font-semibold">Pay</th>
                      </tr>
                    </thead>
                    <tbody>
                      {rows.map((r, i) => (
                        <tr key={`${r.date}-${i}`} className="border-b border-border/60">
                          <td className="py-1.5 text-ink whitespace-nowrap">{r.label || fmtDate(r.date)}</td>
                          <td className="py-1.5 text-inkSoft">{r.start || "—"}</td>
                          <td className="py-1.5 text-inkSoft">
                            {r.end || "—"}
                            {r.break1h ? <span className="text-[10px] text-inkSoft ml-1">(−1h break)</span> : null}
                          </td>
                          <td className="py-1.5 text-right tabular-nums text-ink">{netHours(r).toFixed(2)}</td>
                          {showRate ? (
                            <td className="py-1.5 text-right tabular-nums text-inkSoft">
                              {n(r.rate) > 0 ? formatPHP(n(r.rate)) : "—"}
                            </td>
                          ) : null}
                          <td className="py-1.5 text-right tabular-nums text-ink">{formatPHP(n(r.amount))}</td>
                        </tr>
                      ))}
                      <tr className="font-semibold">
                        <td className="py-2 text-ink" colSpan={3}>Total</td>
                        <td className="py-2 text-right tabular-nums text-ink">{totalHours.toFixed(2)}</td>
                        {showRate ? <td /> : null}
                        <td className="py-2 text-right tabular-nums text-ink">{formatPHP(totalAmount || n(t.base_amount))}</td>
                      </tr>
                    </tbody>
                  </table>
                </div>
              )}
            </div>

            <p className="text-[11px] text-inkSoft border-t border-border pt-3">
              This timesheet is the basis of pay for the payslip covering {fmtDate(t.run.period_start)} –{" "}
              {fmtDate(t.run.period_end)}. Questions? Contact {COMPANY.email}.
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
