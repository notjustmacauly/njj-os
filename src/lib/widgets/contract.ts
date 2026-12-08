// Shared JSON contract for the CEO widget endpoints.
//
// This contract IS the architecture boundary. Scriptable consumes it today;
// native SwiftUI/WidgetKit widgets will consume the exact same shapes later —
// no endpoint rework needed when we migrate.
//
// Rules the whole suite obeys:
//   * Every money/number field is a typed Metric, tagged with what KIND of
//     figure it is (actual | projected | collected | outstanding), so the UI
//     never conflates, say, collected revenue with booked revenue.
//   * Missing data is `null`, never 0 — the widgets render "—" for null so a
//     real zero (e.g. zero sales today) stays distinguishable from "no data".
//   * Every response carries meta.generated_at so the widget can show the last
//     successful refresh time.

export const CONTRACT_VERSION = 1;
export const TZ = "Asia/Manila";

export type MetricKind = "actual" | "projected" | "collected" | "outstanding" | "count";

export type Metric = {
  value: number | null;
  kind: MetricKind;
  currency?: "PHP";
};

export const money = (value: number | null | undefined, kind: MetricKind = "actual"): Metric => ({
  value: value == null || Number.isNaN(value) ? null : Number(value),
  kind,
  currency: "PHP",
});

export const num = (value: number | null | undefined, kind: MetricKind = "actual"): Metric => ({
  value: value == null || Number.isNaN(value) ? null : Number(value),
  kind,
});

export type Unit = "company" | "njj" | "njf";
export type Period = "mtd" | "last_month";

export type WidgetMeta = {
  contract_version: number;
  generated_at: string; // ISO
  tz: string;
  tier: string; // role
  unit: Unit;
  period: Period;
  period_label: string;
  notes?: string[]; // honest caveats (attribution gaps, missing data)
};

export type WidgetEnvelope<T> = {
  ok: true;
  widget: string;
  meta: WidgetMeta;
  data: T;
};

export type WidgetError = {
  ok: false;
  error: { code: string; message: string };
};

export function envelope<T>(
  widget: string,
  meta: Omit<WidgetMeta, "contract_version" | "generated_at" | "tz">,
  data: T,
): WidgetEnvelope<T> {
  return {
    ok: true,
    widget,
    meta: { contract_version: CONTRACT_VERSION, generated_at: new Date().toISOString(), tz: TZ, ...meta },
    data,
  };
}

// ── Manila date helpers (PH = UTC+8, no DST) ─────────────────
const MNL_OFFSET_MS = 8 * 60 * 60 * 1000;

function manilaParts(d = new Date()) {
  const m = new Date(d.getTime() + MNL_OFFSET_MS);
  return { y: m.getUTCFullYear(), mo: m.getUTCMonth(), day: m.getUTCDate() };
}
const iso = (y: number, mo: number, day: number) =>
  `${y.toString().padStart(4, "0")}-${(mo + 1).toString().padStart(2, "0")}-${day.toString().padStart(2, "0")}`;

export type PeriodBounds = {
  from: string; // YYYY-MM-DD (first of month)
  to: string; // YYYY-MM-DD (today, or last day of month for last_month)
  monthKey: string; // YYYY-MM
  label: string;
  // Equivalent window in the previous month, for growth comparison.
  prevFrom: string;
  prevTo: string;
  prevMonthKey: string;
  // The "same day of previous month" cutoff used for MTD growth.
  sameDayPrev: string;
};

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

export function periodBounds(period: Period): PeriodBounds {
  const { y, mo, day } = manilaParts();
  if (period === "last_month") {
    const pm = mo === 0 ? 11 : mo - 1;
    const py = mo === 0 ? y - 1 : y;
    const ppm = pm === 0 ? 11 : pm - 1;
    const ppy = pm === 0 ? py - 1 : py;
    const lastDay = new Date(Date.UTC(py, pm + 1, 0)).getUTCDate();
    const prevLastDay = new Date(Date.UTC(ppy, ppm + 1, 0)).getUTCDate();
    return {
      from: iso(py, pm, 1),
      to: iso(py, pm, lastDay),
      monthKey: `${py}-${(pm + 1).toString().padStart(2, "0")}`,
      label: `${MONTHS[pm]} ${py}`,
      prevFrom: iso(ppy, ppm, 1),
      prevTo: iso(ppy, ppm, prevLastDay),
      prevMonthKey: `${ppy}-${(ppm + 1).toString().padStart(2, "0")}`,
      sameDayPrev: iso(ppy, ppm, prevLastDay),
    };
  }
  // mtd (default): 1st of this month → today, compared to 1st→same-day last month
  const pm = mo === 0 ? 11 : mo - 1;
  const py = mo === 0 ? y - 1 : y;
  const prevLastDay = new Date(Date.UTC(py, pm + 1, 0)).getUTCDate();
  const prevSameDay = Math.min(day, prevLastDay);
  return {
    from: iso(y, mo, 1),
    to: iso(y, mo, day),
    monthKey: `${y}-${(mo + 1).toString().padStart(2, "0")}`,
    label: `${MONTHS[mo]} ${y} (to ${day})`,
    prevFrom: iso(py, pm, 1),
    prevTo: iso(py, pm, prevSameDay),
    prevMonthKey: `${py}-${(pm + 1).toString().padStart(2, "0")}`,
    sameDayPrev: iso(py, pm, prevSameDay),
  };
}

// Growth % between two values; null when the base is missing or zero (so the
// widget shows "—" rather than a meaningless ∞ / 100%).
export function growthPct(current: number | null, base: number | null): number | null {
  if (current == null || base == null || base === 0) return null;
  return Math.round(((current - base) / Math.abs(base)) * 1000) / 10;
}

export function monthKey(d: string): string {
  return d.slice(0, 7);
}
