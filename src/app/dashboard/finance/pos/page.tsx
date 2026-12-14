import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { OWNER_PARTNER, hasRole, type Role } from "@/lib/roles";
import { PosReports } from "./pos-reports-client";
import type { CupSpec } from "./pos-reports-client";

function manilaToday(): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Manila",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
}

function daysAgoIso(days: number): string {
  const d = new Date();
  d.setDate(d.getDate() - days);
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Manila",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(d);
}

export default async function PosReportsPage() {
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
  const role = (roleRow?.role as Role | null) ?? null;
  if (!hasRole(role, OWNER_PARTNER)) redirect("/dashboard");

  // Cup recipe (juice/ice per cup) for the owner/partner editor.
  const { data: cupData } = await supabase
    .from("cup_specs")
    .select("size, cup_code, lid_code, juice_ml, ice_code, ice_g")
    .order("size");

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-serif font-bold text-2xl text-ink">POS performance</h1>
        <p className="text-sm text-inkSoft mt-1">
          Per-shift and per-event profitability across the booth — revenue, true COGS, and margin by line.
        </p>
      </div>
      <PosReports
        initialFrom={daysAgoIso(90)}
        initialTo={manilaToday()}
        cupSpecs={(cupData ?? []) as CupSpec[]}
      />
    </div>
  );
}
