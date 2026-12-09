"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Modal } from "@/components/ui/modal";
import { Select } from "@/components/ui/select";
import type { Role } from "@/lib/roles";
import { normalizePhone, formatPhone } from "@/lib/staff-phone";

export const INVITE_ROLES: Array<{ value: Role; label: string }> = [
  { value: "production", label: "Production (phone login — Time-in, Register, Payroll, Profile)" },
  { value: "marketing", label: "Marketing (restricted — tasks/calendar/time-in only)" },
  { value: "staff", label: "Staff" },
  { value: "manager", label: "Manager / Ops" },
  { value: "partner", label: "Partner" },
  { value: "owner", label: "Owner" },
];

const SUPABASE_USERS_URL =
  "https://supabase.com/dashboard/project/hatqqguxdezdhlocffqc/auth/users";

export function InviteMemberModal({
  open,
  adminApiAvailable,
  onClose,
}: {
  open: boolean;
  adminApiAvailable: boolean;
  onClose: () => void;
}) {
  const router = useRouter();
  const [email, setEmail] = React.useState("");
  const [phone, setPhone] = React.useState("");
  const [displayName, setDisplayName] = React.useState("");
  const [role, setRole] = React.useState<Role>("staff");
  const [submitting, setSubmitting] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [result, setResult] = React.useState<{ identifier: string; password: string; isPhone: boolean } | null>(null);

  // Production = phone login (no email). Every other role uses email.
  const isPhoneRole = role === "production";

  React.useEffect(() => {
    if (open) {
      setEmail("");
      setPhone("");
      setDisplayName("");
      setRole("staff");
      setError(null);
      setResult(null);
    }
  }, [open]);

  async function submit() {
    if (submitting) return;
    setError(null);
    if (!displayName.trim()) return setError("Enter a display name.");
    if (isPhoneRole) {
      if (!normalizePhone(phone)) return setError("Enter a valid mobile number, e.g. 0917 123 4567.");
    } else if (!email.includes("@")) {
      return setError("Enter a valid email.");
    }
    setSubmitting(true);
    const res = await fetch("/api/team/invite", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(
        isPhoneRole
          ? { phone: phone.trim(), displayName: displayName.trim(), role }
          : { email: email.trim(), displayName: displayName.trim(), role },
      ),
    });
    const json = (await res.json().catch(() => ({}))) as {
      ok?: boolean; email?: string; phone?: string; tempPassword?: string; error?: string;
    };
    setSubmitting(false);
    if (!res.ok || !json.ok || !json.tempPassword) {
      setError(json.error ?? "Invite failed.");
      return;
    }
    setResult({
      identifier: isPhoneRole ? (json.phone ?? phone.trim()) : (json.email ?? email.trim()),
      password: json.tempPassword,
      isPhone: isPhoneRole,
    });
    router.refresh();
  }

  return (
    <Modal
      open={open}
      onClose={submitting ? () => {} : onClose}
      title="Invite a team member"
      size="md"
      footer={
        result ? (
          <Button onClick={onClose}>Done</Button>
        ) : (
          <>
            <Button variant="ghost" onClick={onClose} disabled={submitting}>
              Cancel
            </Button>
            <Button onClick={submit} disabled={submitting || !adminApiAvailable}>
              {submitting ? "Creating…" : "Create & get password"}
            </Button>
          </>
        )
      }
    >
      {result ? (
        <div className="rounded-lg border border-green/40 bg-greenBg/50 p-3 space-y-2">
          <div className="text-sm font-semibold text-green">Account created — send these to them:</div>
          <div className="text-sm space-y-0.5">
            <div>
              <span className="text-inkSoft">{result.isPhone ? "Phone:" : "Email:"}</span>{" "}
              <span className="font-mono">{result.isPhone ? formatPhone(result.identifier) : result.identifier}</span>
            </div>
            <div className="flex items-center gap-2">
              <span className="text-inkSoft">Password:</span>
              <span className="font-mono font-semibold">{result.password}</span>
              <button
                type="button"
                onClick={() =>
                  navigator.clipboard?.writeText(
                    `${result.isPhone ? "Phone" : "Email"}: ${result.isPhone ? formatPhone(result.identifier) : result.identifier}\nPassword: ${result.password}`,
                  )
                }
                className="text-xs text-berry hover:underline"
              >
                Copy
              </button>
            </div>
          </div>
          <p className="text-[11px] text-inkSoft">
            {result.isPhone ? (
              <>
                They sign in at <span className="font-mono">njj-os.netlify.app/login</span> with their
                phone number + this password, then change it under <span className="font-mono">My Profile</span>.
              </>
            ) : (
              <>
                They sign in at <span className="font-mono">njj-os.netlify.app/login</span>, then can change it at{" "}
                <span className="font-mono">/auth/set-password</span>.
              </>
            )}
          </p>
        </div>
      ) : !adminApiAvailable ? (
        <div className="text-sm text-ink space-y-2">
          <p>
            In-app invites need <code className="font-mono">SUPABASE_SERVICE_ROLE_KEY</code> set in
            Netlify env (then redeploy). Until then, invite from the{" "}
            <Link href={SUPABASE_USERS_URL} target="_blank" rel="noopener noreferrer" className="text-berry underline">
              Supabase dashboard
            </Link>
            .
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          <div className="space-y-1">
            <Label htmlFor="inv_name" required>Display name</Label>
            <Input id="inv_name" value={displayName} onChange={(e) => setDisplayName(e.target.value)} disabled={submitting} />
          </div>
          <div className="space-y-1">
            <Label htmlFor="inv_role" required>Role</Label>
            <Select id="inv_role" value={role} onChange={(e) => setRole(e.target.value as Role)} disabled={submitting}>
              {INVITE_ROLES.map((r) => (
                <option key={r.value} value={r.value}>{r.label}</option>
              ))}
            </Select>
          </div>
          {isPhoneRole ? (
            <div className="space-y-1">
              <Label htmlFor="inv_phone" required>Mobile number</Label>
              <Input id="inv_phone" type="tel" inputMode="numeric" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="0917 123 4567" disabled={submitting} />
              <p className="text-[11px] text-inkSoft">She&rsquo;ll sign in with this number — no email needed.</p>
            </div>
          ) : (
            <div className="space-y-1">
              <Label htmlFor="inv_email" required>Email</Label>
              <Input id="inv_email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="name@gmail.com" disabled={submitting} />
            </div>
          )}
          <p className="text-xs text-inkSoft">
            Creates the account with a temporary password you can share. They land in the app with
            this role and can change the password themselves.
          </p>
          {error ? (
            <p className="text-sm text-coral bg-salmonBg/50 border border-coral/30 rounded-md px-3 py-2">{error}</p>
          ) : null}
        </div>
      )}
    </Modal>
  );
}
