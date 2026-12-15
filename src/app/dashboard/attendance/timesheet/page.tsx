import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { TRACKER_ROLES, FLOOR_ROLES, type Role } from "@/lib/roles";
import { TimesheetClient, type ShiftRow } from "./timesheet-client";

export const dynamic = "force-dynamic";

export default async function TimesheetPage() {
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
  if (!role || !(TRACKER_ROLES.includes(role) || FLOOR_ROLES.includes(role))) {
    redirect("/dashboard");
  }

  const { data: nameRows } = await supabase.rpc("list_team_names");
  const myName =
    (nameRows as Array<{ user_id: string; display_name: string }> | null)?.find((m) => m.user_id === user.id)
      ?.display_name ?? "Me";

  // My own punches for the last ~4 months — enough for several pay periods.
  // Scoped to the current user explicitly so this is strictly my timesheet,
  // even for owner/partner/supervisors who can see others elsewhere.
  const cutoff = new Date(Date.now() - 125 * 24 * 60 * 60 * 1000).toISOString();
  const { data: rows } = await supabase
    .from("attendance")
    .select("id, clock_in_at, clock_out_at, clock_in_far, clock_in_lat, clock_in_lng, clock_in_accuracy, clock_out_lat, clock_out_lng, clock_out_accuracy")
    .eq("user_id", user.id)
    .gte("clock_in_at", cutoff)
    .order("clock_in_at", { ascending: false });

  return <TimesheetClient myName={myName} rows={(rows ?? []) as ShiftRow[]} />;
}
