"use client";

import * as React from "react";
import Link from "next/link";
import { ArrowLeft, Printer } from "lucide-react";
import { Select } from "@/components/ui/select";

export type ShiftRow = {
  id: string;
  clock_in_at: string;
  clock_out_at: string | null;
  clock_in_far: boolean | null;
};

const MONTHS_SHORT = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

function manilaYmd(iso: string): { y: number; m: number; d: number } {
  const s = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Manila",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date(iso));
  const [y, m, d] = s.split("-").map(Number);
  return { y, m, d };
}
function minutesOf(a: string, b: string | null): number {
  const end = b ? new Date(b).getTime() : Date.now();
  return Math.max(0, Math.round((end - new Date(a).getTime()) / 60000));
}
function hm(mins: number): string {
  return `${Math.floor(mins / 60)}h ${mins % 60}m`;
}
function timeStr(iso: string | null): string {
  if (!iso) return "—";
  return new Date(iso).toLocaleTimeString("en-PH", {
    timeZone: "Asia/Manila",
    hour: "numeric",
    minute: "2-digit",
  });
}
function dayStr(iso: string): string {
  const d = new Date(iso);
  const wd = new Intl.DateTimeFormat("en-PH", { timeZone: "Asia/Manila", weekday: "short" }).format(d);
  const p = manilaYmd(iso);
  return `${wd} ${MONTHS_SHORT[p.m - 1]} ${p.d}`;
}

type Period = { key: string; label: string; sort: number; y: number; m: number; half: "A" | "B" };

function periodFor(ymd: { y: number; m: number; d: number }): Period {
  const half: "A" | "B" = ymd.d <= 15 ? "A" : "B";
  const lastDay = new Date(ymd.y, ymd.m, 0).getDate();
  const from = half === "A" ? 1 : 16;
  const to = half === "A" ? 15 : lastDay;
  return {
    key: `${ymd.y}-${String(ymd.m).padStart(2, "0")}-${half}`,
    label: `${MONTHS_SHORT[ymd.m - 1]} ${from}–${to}, ${ymd.y}`,
    sort: ymd.y * 10000 + ymd.m * 100 + (half === "B" ? 2 : 1),
    y: ymd.y,
    m: ymd.m,
    half,
  };
}

export function TimesheetClient({ myName, rows }: { myName: string; rows: ShiftRow[] }) {
  // Every pay period present in the data, plus the current one, newest first.
  const periods = React.useMemo(() => {
    const map = new Map<string, Period>();
    const cur = periodFor(manilaYmd(new Date().toISOString()));
    map.set(cur.key, cur);
    for (const r of rows) {
      const p = periodFor(manilaYmd(r.clock_in_at));
      map.set(p.key, p);
    }
    return Array.from(map.values()).sort((a, b) => b.sort - a.sort);
  }, [rows]);

  const [selected, setSelected] = React.useState(periods[0]?.key ?? "");
  const period = periods.find((p) => p.key === selected) ?? periods[0];

  const shifts = React.useMemo(() => {
    if (!period) return [];
    return rows
      .filter((r) => periodFor(manilaYmd(r.clock_in_at)).key === period.key)
      .sort((a, b) => new Date(a.clock_in_at).getTime() - new Date(b.clock_in_at).getTime());
  }, [rows, period]);

  const totalMinutes = shifts.reduce((s, r) => s + minutesOf(r.clock_in_at, r.clock_out_at), 0);
  const openCount = shifts.filter((r) => !r.clock_out_at).length;

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between gap-2 print:hidden">
        <Link
          href="/dashboard/attendance"
          className="inline-flex items-center gap-1.5 text-sm text-inkSoft hover:text-ink"
        >
          <ArrowLeft className="w-4 h-4" /> Back to Time-in
        </Link>
        <button
          type="button"
          onClick={() => window.print()}
          className="inline-flex items-center gap-1.5 text-sm text-berry hover:underline"
        >
          <Printer className="w-4 h-4" /> Print
        </button>
      </div>

      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-serif font-bold text-3xl text-ink">My timesheet</h1>
          <p className="text-sm text-inkSoft mt-1">{myName}</p>
        </div>
        <div className="print:hidden">
          <label htmlFor="period" className="block text-[11px] uppercase tracking-smallcaps font-semibold text-inkSoft mb-1">
            Pay period
          </label>
          <Select id="period" value={selected} onChange={(e) => setSelected(e.target.value)} className="min-w-[12rem]">
            {periods.map((p) => (
              <option key={p.key} value={p.key}>
                {p.label}
              </option>
            ))}
          </Select>
        </div>
      </div>

      {/* Period total */}
      <div className="grid grid-cols-3 gap-3 max-w-lg">
        <Tile label="Total hours" value={hm(totalMinutes)} />
        <Tile label="Shifts" value={String(shifts.length)} />
        <Tile label="Still open" value={String(openCount)} tone={openCount > 0 ? "green" : undefined} />
      </div>

      {/* Breakdown */}
      <div className="bg-white border border-border rounded-lg shadow-card overflow-hidden">
        <div className="px-4 py-2.5 border-b border-border bg-cream/40 flex items-center justify-between">
          <h2 className="text-sm font-semibold text-ink">{period ? period.label : "—"}</h2>
          <span className="text-xs text-inkSoft">{shifts.length} shift{shifts.length === 1 ? "" : "s"}</span>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-cream/60 text-inkSoft">
              <tr>
                <th className="px-4 py-2 text-left font-semibold">Day</th>
                <th className="px-4 py-2 text-left font-semibold">Time in</th>
                <th className="px-4 py-2 text-left font-semibold">Time out</th>
                <th className="px-4 py-2 text-right font-semibold">Hours</th>
              </tr>
            </thead>
            <tbody>
              {shifts.length === 0 ? (
                <tr>
                  <td colSpan={4} className="px-4 py-8 text-center text-sm text-inkSoft">
                    No shifts in this pay period.
                  </td>
                </tr>
              ) : (
                shifts.map((r) => (
                  <tr key={r.id} className="border-t border-border">
                    <td className="px-4 py-2 font-medium text-ink whitespace-nowrap">
                      {dayStr(r.clock_in_at)}
                      {r.clock_in_far ? (
                        <span
                          className="ml-1.5 inline-flex items-center rounded-full bg-salmonBg text-coral px-1.5 py-0.5 text-[10px] font-semibold align-middle"
                          title="Timed in away from a known work site"
                        >
                          ⚠ Far
                        </span>
                      ) : null}
                    </td>
                    <td className="px-4 py-2 text-ink whitespace-nowrap">{timeStr(r.clock_in_at)}</td>
                    <td className="px-4 py-2 whitespace-nowrap">
                      {r.clock_out_at ? (
                        <span className="text-inkSoft">{timeStr(r.clock_out_at)}</span>
                      ) : (
                        <span className="text-green font-semibold">Open</span>
                      )}
                    </td>
                    <td className="px-4 py-2 text-right font-mono tabular-nums text-ink">
                      {hm(minutesOf(r.clock_in_at, r.clock_out_at))}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
            {shifts.length > 0 ? (
              <tfoot>
                <tr className="border-t-2 border-border bg-cream/40 font-semibold">
                  <td className="px-4 py-2.5" colSpan={3}>
                    Total{openCount > 0 ? " (incl. open shift to now)" : ""}
                  </td>
                  <td className="px-4 py-2.5 text-right font-mono tabular-nums text-ink">{hm(totalMinutes)}</td>
                </tr>
              </tfoot>
            ) : null}
          </table>
        </div>
      </div>

      <p className="text-[11px] text-inkSoft">
        Hours are from your timed-in to your timed-out, on Manila days. An open shift counts up to now until you
        time out. Pay periods run 1–15 and 16–end of month.
      </p>
    </div>
  );
}

function Tile({ label, value, tone }: { label: string; value: string; tone?: "green" }) {
  return (
    <div className="bg-white border border-border rounded-lg shadow-card px-4 py-3">
      <div className="text-[11px] uppercase tracking-smallcaps font-semibold text-inkSoft">{label}</div>
      <div className={`text-2xl font-bold mt-0.5 font-mono tabular-nums ${tone === "green" ? "text-green" : "text-ink"}`}>
        {value}
      </div>
    </div>
  );
}
