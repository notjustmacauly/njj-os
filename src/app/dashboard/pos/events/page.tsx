import { redirect } from "next/navigation";
import Link from "next/link";
import { ArrowLeft, CalendarCheck } from "lucide-react";
import { createClient } from "@/lib/supabase/server";
import { hasRole, OWNER_PARTNER_MANAGER, type Role } from "@/lib/roles";
import type { BatchOption } from "../types";
import type { Flavor } from "../stock-config";
import { EventsManager, type EventRow } from "./events-manager";

export default async function PosEventsPage() {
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
  if (!hasRole(role, OWNER_PARTNER_MANAGER)) redirect("/dashboard/pos");

  const [{ data: eventsData }, { data: invData }] = await Promise.all([
    supabase
      .from("pos_events")
      .select(
        "id, name, event_date, status, notes, pos_event_lines(id, sku_code, batch_id, expected_qty)",
      )
      .is("deleted_at", null)
      .neq("status", "cancelled")
      .order("event_date", { ascending: false, nullsFirst: false })
      .order("created_at", { ascending: false }),
    supabase
      .from("inventory_summary")
      .select("batch_id, batch_external_id, sku_code, remaining, batch_date")
      .gt("remaining", 0)
      .in("sku_code", ["PCL", "ACG", "WPM"])
      .order("batch_date", { ascending: true }),
  ]);

  const batchesBySku: Record<Flavor, BatchOption[]> = { PCL: [], ACG: [], WPM: [] };
  for (const r of (invData ?? []) as Array<{
    batch_id: string;
    batch_external_id: string;
    sku_code: string;
    remaining: number;
  }>) {
    const sku = r.sku_code as Flavor;
    if (!batchesBySku[sku]) continue;
    batchesBySku[sku].push({
      batch_id: r.batch_id,
      external_id: r.batch_external_id,
      remaining: r.remaining,
      sku_code: r.sku_code,
    });
  }

  const events = (eventsData ?? []) as EventRow[];

  return (
    <div className="space-y-6">
      <div>
        <Link
          href="/dashboard/pos"
          className="inline-flex items-center gap-1.5 text-sm text-inkSoft hover:text-ink"
        >
          <ArrowLeft className="w-4 h-4" />
          Back to POS
        </Link>
      </div>
      <header>
        <h1 className="font-serif font-bold text-3xl text-ink flex items-center gap-2">
          <CalendarCheck className="w-7 h-7 text-berry" />
          Event setup
        </h1>
        <p className="text-sm text-inkSoft mt-1">
          Pack ahead: set the cans per flavor/batch and water you&rsquo;re sending to each event. When
          someone opens the booth, the counts are prefilled and they just verify — so the pack and the
          count are done by different people.
        </p>
      </header>

      <EventsManager events={events} batchesBySku={batchesBySku} />
    </div>
  );
}
