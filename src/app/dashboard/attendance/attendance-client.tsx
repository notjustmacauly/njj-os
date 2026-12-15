"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Clock, MapPin, LogIn, LogOut, Camera } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { Button } from "@/components/ui/button";
import { useToast } from "@/components/ui/toast";
import { cn } from "@/lib/utils";
import { SelfieCapture } from "./selfie-capture";

const SELFIE_BUCKET = "attendance-selfies";

export type AttendanceRow = {
  id: string;
  user_id: string;
  clock_in_at: string;
  clock_in_lat: number | null;
  clock_in_lng: number | null;
  clock_in_accuracy: number | null;
  clock_in_far: boolean | null;
  clock_in_selfie_path: string | null;
  clock_out_at: string | null;
  clock_out_lat: number | null;
  clock_out_lng: number | null;
  clock_out_accuracy: number | null;
  clock_out_selfie_path: string | null;
};
export type Member = { user_id: string; display_name: string };
export type HoursRow = {
  user_id: string;
  display_name: string;
  shifts: number;
  total_minutes: number;
  open_shifts: number;
};

function fmt(iso: string | null): string {
  if (!iso) return "—";
  return new Date(iso).toLocaleString("en-PH", {
    timeZone: "Asia/Manila",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}
function minutesOf(a: string, b: string | null): number {
  const end = b ? new Date(b).getTime() : Date.now();
  return Math.max(0, Math.round((end - new Date(a).getTime()) / 60000));
}
function hm(mins: number): string {
  return `${Math.floor(mins / 60)}h ${mins % 60}m`;
}
function duration(a: string, b: string | null): string {
  return hm(minutesOf(a, b));
}

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

// Manila calendar parts for a timestamp (payroll runs on Manila days).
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

function getPosition(): Promise<{ lat: number; lng: number; acc: number } | null> {
  const tryGet = (hi: boolean) =>
    new Promise<{ lat: number; lng: number; acc: number } | null>((resolve) => {
      if (typeof navigator === "undefined" || !navigator.geolocation) return resolve(null);
      navigator.geolocation.getCurrentPosition(
        (p) => resolve({ lat: p.coords.latitude, lng: p.coords.longitude, acc: p.coords.accuracy }),
        () => resolve(null),
        { enableHighAccuracy: hi, timeout: 10000, maximumAge: hi ? 0 : 60000 },
      );
    });
  // Try precise GPS first, then fall back to a coarse fix so a permission-
  // granted device still returns something.
  return tryGet(true).then((r) => r ?? tryGet(false));
}

export function AttendanceClient({
  currentUserId,
  canSeeAll,
  rows,
  members,
  hours,
}: {
  currentUserId: string;
  canSeeAll: boolean;
  rows: AttendanceRow[];
  members: Member[];
  hours: HoursRow[];
}) {
  const router = useRouter();
  const toast = useToast();
  const [busy, setBusy] = React.useState(false);

  const [selfieKind, setSelfieKind] = React.useState<"in" | "out" | null>(null);

  const nameOf = (id: string) => members.find((m) => m.user_id === id)?.display_name ?? "—";
  const myRows = rows.filter((r) => r.user_id === currentUserId);
  const openShift = myRows.find((r) => !r.clock_out_at) ?? null;

  // My own timesheet totals, computed from my punches (Manila days). Minutes
  // count an open shift up to now, matching the owner's "Hours this month".
  const mine = React.useMemo(() => {
    const now = manilaYmd(new Date().toISOString());
    const half: 1 | 2 = now.d <= 15 ? 1 : 2;
    const sum = (pred: (p: { y: number; m: number; d: number }) => boolean) => {
      let shifts = 0,
        minutes = 0,
        open = 0;
      for (const r of myRows) {
        const p = manilaYmd(r.clock_in_at);
        if (!pred(p)) continue;
        shifts += 1;
        minutes += minutesOf(r.clock_in_at, r.clock_out_at);
        if (!r.clock_out_at) open += 1;
      }
      return { shifts, minutes, open };
    };
    const inMonth = (p: { y: number; m: number }) => p.y === now.y && p.m === now.m;
    const period = sum((p) => inMonth(p) && (half === 1 ? p.d <= 15 : p.d >= 16));
    const month = sum((p) => inMonth(p));
    const monthName = MONTHS[now.m - 1];
    return {
      period,
      month,
      periodLabel: half === 1 ? `${monthName} 1–15` : `${monthName} 16–end`,
      monthLabel: monthName,
    };
  }, [myRows]);

  // A selfie is required to clock in/out. Tapping Time-in/out opens the camera;
  // the actual punch happens once a photo is captured.
  function startPunch(kind: "in" | "out") {
    if (busy) return;
    setSelfieKind(kind);
  }

  async function finishPunch(photo: Blob) {
    const kind = selfieKind;
    if (!kind || busy) return;
    setBusy(true);
    const supabase = createClient();

    // Location is required to clock in (unchanged rule).
    const pos = await getPosition();
    if (kind === "in" && !pos) {
      setBusy(false);
      toast.push("Location is required to time in. Allow location access, then try again.", "error");
      return;
    }

    // Upload the selfie to the private bucket under this user's folder.
    const path = `${currentUserId}/${Date.now()}-${kind}.jpg`;
    const up = await supabase.storage.from(SELFIE_BUCKET).upload(path, photo, {
      contentType: "image/jpeg",
      upsert: false,
    });
    if (up.error) {
      setBusy(false);
      toast.push(`Couldn't save the selfie: ${up.error.message}`, "error");
      return;
    }

    const fn = kind === "in" ? "clock_in" : "clock_out";
    const { error } = await supabase.rpc(fn, {
      p_lat: pos?.lat ?? null,
      p_lng: pos?.lng ?? null,
      p_accuracy: pos?.acc ?? null,
      p_selfie_path: path,
    });
    setBusy(false);
    if (error) {
      // Roll back the orphaned upload so a failed punch doesn't leave a photo.
      await supabase.storage.from(SELFIE_BUCKET).remove([path]).catch(() => {});
      toast.push(error.message, "error");
      return;
    }
    setSelfieKind(null);
    toast.push(kind === "in" ? "Timed in · selfie + location recorded" : "Timed out · selfie recorded", "success");
    router.refresh();
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-serif font-bold text-3xl text-ink">Time-in</h1>
        <p className="text-sm text-inkSoft mt-1">Clock in when you start and out when you finish.</p>
      </div>

      {/* Clock in/out card */}
      <div className="bg-white border border-border rounded-lg shadow-card p-6 max-w-md">
        {openShift ? (
          <div className="space-y-3">
            <div className="flex items-center gap-2 text-green">
              <span className="w-2.5 h-2.5 rounded-full bg-green inline-block" />
              <span className="font-semibold">Clocked in</span>
            </div>
            <div className="text-sm text-inkSoft flex items-center gap-1.5">
              <Clock className="w-4 h-4" />
              Since {fmt(openShift.clock_in_at)} · {duration(openShift.clock_in_at, null)}
            </div>
            {openShift.clock_in_lat != null ? (
              <a
                href={`https://maps.google.com/?q=${openShift.clock_in_lat},${openShift.clock_in_lng}`}
                target="_blank"
                rel="noopener noreferrer"
                className="text-xs text-berry hover:underline inline-flex items-center gap-1"
              >
                <MapPin className="w-3.5 h-3.5" /> Location recorded
                {openShift.clock_in_accuracy ? ` (±${Math.round(openShift.clock_in_accuracy)}m)` : ""}
              </a>
            ) : (
              <div className="text-xs text-inkSoft">No location recorded</div>
            )}
            <Button variant="dangerGhost" onClick={() => startPunch("out")} disabled={busy}>
              <LogOut className="w-4 h-4 mr-1.5" />
              {busy ? "…" : "Time out"}
            </Button>
          </div>
        ) : (
          <div className="space-y-3">
            <div className="flex items-center gap-2 text-inkSoft">
              <span className="w-2.5 h-2.5 rounded-full bg-inkSoft/40 inline-block" />
              <span className="font-semibold text-ink">Not clocked in</span>
            </div>
            <p className="text-xs text-inkSoft">
              You&rsquo;ll take a quick selfie, and your browser will ask to share your location, so we can record
              who timed in and where.
            </p>
            <Button onClick={() => startPunch("in")} disabled={busy}>
              <LogIn className="w-4 h-4 mr-1.5" />
              {busy ? "Working…" : "Time in"}
            </Button>
          </div>
        )}
      </div>

      {/* My timesheet — everyone sees their own hours */}
      <div>
        <div className="flex items-center justify-between gap-2 mb-2">
          <h2 className="font-serif font-bold text-lg text-ink">My timesheet</h2>
          <Link href="/dashboard/attendance/timesheet" className="text-sm text-berry hover:underline whitespace-nowrap">
            Open full timesheet →
          </Link>
        </div>
        <div className="grid grid-cols-2 gap-3 max-w-md">
          <HoursTile
            label={`This pay period · ${mine.periodLabel}`}
            value={hm(mine.period.minutes)}
            shifts={mine.period.shifts}
            open={mine.period.open}
          />
          <HoursTile
            label={`This month · ${mine.monthLabel}`}
            value={hm(mine.month.minutes)}
            shifts={mine.month.shifts}
            open={mine.month.open}
          />
        </div>
        <p className="text-[11px] text-inkSoft mt-1.5">
          Totals use your timed-in to timed-out. An open shift counts up to now until you time out.
        </p>
      </div>

      {/* My recent */}
      <div>
        <h2 className="font-serif font-bold text-lg text-ink mb-2">My recent shifts</h2>
        <AttendanceTable rows={myRows.slice(0, 20)} showName={false} nameOf={nameOf} />
      </div>

      {/* Hours this month + Team (owner/partner/manager) */}
      {canSeeAll ? (
        <>
          <div>
            <h2 className="font-serif font-bold text-lg text-ink mb-2">Hours this month</h2>
            {hours.length === 0 ? (
              <div className="bg-white border border-border rounded-lg shadow-card p-6 text-center text-sm text-inkSoft">
                No shifts logged this month yet.
              </div>
            ) : (
              <div className="bg-white border border-border rounded-lg shadow-card overflow-x-auto">
                <table className="w-full text-sm">
                  <thead className="bg-cream text-inkSoft">
                    <tr>
                      <th className="text-left font-semibold px-4 py-2">Who</th>
                      <th className="text-right font-semibold px-4 py-2">Shifts</th>
                      <th className="text-right font-semibold px-4 py-2">Hours</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {hours.map((h) => (
                      <tr key={h.user_id}>
                        <td className="px-4 py-2 font-medium text-ink">{h.display_name}</td>
                        <td className="px-4 py-2 text-right text-inkSoft">
                          {h.shifts}
                          {h.open_shifts > 0 ? <span className="text-green"> · {h.open_shifts} open</span> : null}
                        </td>
                        <td className="px-4 py-2 text-right font-mono tabular-nums text-ink">
                          {Math.floor(h.total_minutes / 60)}h {h.total_minutes % 60}m
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          <div>
            <h2 className="font-serif font-bold text-lg text-ink mb-2">Team shifts</h2>
            <AttendanceTable
              rows={rows.filter((r) => r.user_id !== currentUserId).slice(0, 100)}
              showName
              nameOf={nameOf}
            />
          </div>
        </>
      ) : null}

      <SelfieCapture
        open={selfieKind !== null}
        kind={selfieKind ?? "in"}
        busy={busy}
        onCancel={() => { if (!busy) setSelfieKind(null); }}
        onCapture={finishPunch}
      />
    </div>
  );
}

function HoursTile({ label, value, shifts, open }: { label: string; value: string; shifts: number; open: number }) {
  return (
    <div className="bg-white border border-border rounded-lg shadow-card px-4 py-3">
      <div className="text-[11px] uppercase tracking-smallcaps font-semibold text-inkSoft">{label}</div>
      <div className="text-2xl font-bold mt-0.5 font-mono tabular-nums text-ink">{value}</div>
      <div className="text-xs text-inkSoft mt-0.5">
        {shifts} shift{shifts === 1 ? "" : "s"}
        {open > 0 ? <span className="text-green"> · {open} open</span> : null}
      </div>
    </div>
  );
}

// Owner/supervisor (and the staffer themselves) can open the stored selfie; the
// bucket is private so we mint a short-lived signed URL on click.
function SelfiePhotoLink({ path, label }: { path: string | null; label: string }) {
  const toast = useToast();
  const [loading, setLoading] = React.useState(false);
  if (!path) return <span className="text-inkSoft/60">no photo</span>;
  async function open() {
    if (loading) return;
    setLoading(true);
    const supabase = createClient();
    const { data, error } = await supabase.storage.from(SELFIE_BUCKET).createSignedUrl(path!, 3600);
    setLoading(false);
    if (error || !data?.signedUrl) {
      toast.push("Couldn't open the photo.", "error");
      return;
    }
    window.open(data.signedUrl, "_blank", "noopener,noreferrer");
  }
  return (
    <button type="button" onClick={open} disabled={loading} className="inline-flex items-center gap-1 text-berry hover:underline">
      <Camera className="w-3.5 h-3.5" /> {loading ? "…" : label}
    </button>
  );
}

function LocationCell({ lat, lng, accuracy }: { lat: number | null; lng: number | null; accuracy: number | null }) {
  if (lat == null || lng == null) return <span className="text-inkSoft/60">no location</span>;
  // Accuracy over ~500m usually means WiFi/IP (not GPS) — unreliable.
  const coarse = accuracy != null && accuracy > 500;
  const acc =
    accuracy == null
      ? ""
      : accuracy >= 1000
        ? `±${(accuracy / 1000).toFixed(accuracy >= 10000 ? 0 : 1)}km`
        : `±${Math.round(accuracy)}m`;
  return (
    <a
      href={`https://maps.google.com/?q=${lat},${lng}`}
      target="_blank"
      rel="noopener noreferrer"
      className={cn("inline-flex items-center gap-1 hover:underline", coarse ? "text-coral" : "text-berry")}
      title={coarse ? "Low accuracy — likely WiFi/IP, not GPS" : undefined}
    >
      <MapPin className="w-3.5 h-3.5" /> Map
      {acc ? <span className="text-inkSoft">{acc}{coarse ? " · approx" : ""}</span> : null}
    </a>
  );
}

function AttendanceTable({
  rows,
  showName,
  nameOf,
}: {
  rows: AttendanceRow[];
  showName: boolean;
  nameOf: (id: string) => string;
}) {
  if (rows.length === 0) {
    return (
      <div className="bg-white border border-border rounded-lg shadow-card p-6 text-center text-sm text-inkSoft">
        No shifts yet.
      </div>
    );
  }
  return (
    <div className="bg-white border border-border rounded-lg shadow-card overflow-x-auto">
      <table className="w-full text-sm">
        <thead className="bg-cream text-inkSoft">
          <tr>
            {showName ? <th className="text-left font-semibold px-4 py-2">Who</th> : null}
            <th className="text-left font-semibold px-4 py-2">Time in</th>
            <th className="text-left font-semibold px-4 py-2">Time out</th>
            <th className="text-left font-semibold px-4 py-2">Duration</th>
            <th className="text-left font-semibold px-4 py-2">Location</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-border">
          {rows.map((r) => (
            <tr key={r.id}>
              {showName ? <td className="px-4 py-2 font-medium text-ink">{nameOf(r.user_id)}</td> : null}
              <td className="px-4 py-2 text-ink">{fmt(r.clock_in_at)}</td>
              <td className="px-4 py-2 text-inkSoft">
                {r.clock_out_at ? fmt(r.clock_out_at) : <span className="text-green font-semibold">Open</span>}
              </td>
              <td className="px-4 py-2 text-inkSoft">{duration(r.clock_in_at, r.clock_out_at)}</td>
              <td className="px-4 py-2">
                <div className="space-y-1 text-xs">
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <span className="text-inkSoft w-6 shrink-0">In</span>
                    <LocationCell lat={r.clock_in_lat} lng={r.clock_in_lng} accuracy={r.clock_in_accuracy} />
                    <SelfiePhotoLink path={r.clock_in_selfie_path} label="Selfie" />
                    {r.clock_in_far ? (
                      <span
                        className="inline-flex items-center rounded-full bg-salmonBg text-coral px-1.5 py-0.5 text-[10px] font-semibold"
                        title="Away from a known work site"
                      >
                        ⚠ Far
                      </span>
                    ) : null}
                  </div>
                  {r.clock_out_at ? (
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span className="text-inkSoft w-6 shrink-0">Out</span>
                      <LocationCell lat={r.clock_out_lat} lng={r.clock_out_lng} accuracy={r.clock_out_accuracy} />
                      <SelfiePhotoLink path={r.clock_out_selfie_path} label="Selfie" />
                    </div>
                  ) : null}
                </div>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
