import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { hasRole, OWNER_PARTNER, type Role } from "@/lib/roles";
import { WidgetsManager } from "./widgets-manager";

export const dynamic = "force-dynamic";

// Owner/partner settings for the iPhone CEO widgets: issue/revoke the
// read-only widget token (shown once) and set monthly unit targets.
export default async function WidgetsSettingsPage() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/login");

  const { data: roleRow } = await supabase.from("user_roles").select("role").eq("user_id", user.id).single();
  const role = (roleRow?.role as Role | null) ?? null;
  if (!hasRole(role, OWNER_PARTNER)) redirect("/dashboard");

  return <WidgetsManager />;
}
