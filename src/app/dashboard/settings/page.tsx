import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";

export default async function SettingsPage() {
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
  const role = roleRow?.role as import("@/lib/roles").Role | null;
  // Per matrix: catalog view is all-roles, so everyone with a role can hit
  // /dashboard/settings and land on /dashboard/settings/catalog.
  if (!role) redirect("/dashboard");
  // Phone-login shop-floor staff have no settings — send them to their profile.
  if (role === "production") redirect("/dashboard/profile");

  redirect("/dashboard/settings/catalog?tab=skus");
}
