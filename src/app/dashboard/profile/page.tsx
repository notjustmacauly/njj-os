import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { type Role } from "@/lib/roles";
import { formatPhone, STAFF_EMAIL_DOMAIN } from "@/lib/staff-phone";
import { ProfileClient } from "./profile-client";

export const dynamic = "force-dynamic";

const ROLE_LABEL: Record<Role, string> = {
  owner: "Owner",
  partner: "Partner",
  manager: "Manager",
  staff: "Staff",
  marketing: "Marketing",
  production: "Production",
};

export default async function MyProfilePage() {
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
  if (!role) redirect("/dashboard");

  const { data: member } = await supabase
    .from("team_members")
    .select("display_name, phone, hire_date")
    .eq("user_id", user.id)
    .maybeSingle();

  // Phone-login accounts carry a synthetic email; show the real phone instead.
  const isPhoneAccount = (user.email ?? "").endsWith("@" + STAFF_EMAIL_DOMAIN);
  const phone = member?.phone ?? (isPhoneAccount ? (user.email ?? "").split("@")[0] : null);
  const contact = phone ? formatPhone(phone) : (isPhoneAccount ? "—" : user.email ?? "—");
  const contactLabel = phone || isPhoneAccount ? "Phone" : "Email";

  return (
    <div className="max-w-xl mx-auto space-y-6">
      <div>
        <h1 className="font-serif font-bold text-3xl text-ink">My Profile</h1>
        <p className="text-sm text-inkSoft mt-1">Your account details and password.</p>
      </div>

      <div className="bg-white border border-border rounded-lg shadow-card overflow-hidden">
        <div className="px-5 py-4 border-b border-border">
          <h2 className="font-serif font-bold text-lg text-ink">Your details</h2>
        </div>
        <dl className="divide-y divide-border">
          <Row label="Name" value={member?.display_name ?? "—"} />
          <Row label={contactLabel} value={contact} mono />
          <Row label="Role" value={ROLE_LABEL[role]} />
          {member?.hire_date ? (
            <Row
              label="Started"
              value={new Date(member.hire_date + "T00:00:00+08:00").toLocaleDateString("en-US", {
                timeZone: "Asia/Manila",
                month: "long",
                day: "numeric",
                year: "numeric",
              })}
            />
          ) : null}
        </dl>
        <p className="px-5 py-3 text-[11px] text-inkSoft border-t border-border">
          Need a detail changed? Ask Mac — your name and number are managed by the office.
        </p>
      </div>

      <ProfileClient />
    </div>
  );
}

function Row({ label, value, mono }: { label: string; value: string; mono?: boolean }) {
  return (
    <div className="flex items-center justify-between gap-4 px-5 py-3">
      <dt className="text-sm text-inkSoft">{label}</dt>
      <dd className={`text-sm font-medium text-ink text-right ${mono ? "font-mono tabular-nums" : ""}`}>
        {value}
      </dd>
    </div>
  );
}
