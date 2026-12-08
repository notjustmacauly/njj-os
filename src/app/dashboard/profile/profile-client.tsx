"use client";

import * as React from "react";
import { KeyRound } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useToast } from "@/components/ui/toast";

export function ProfileClient() {
  const toast = useToast();
  const [pw, setPw] = React.useState("");
  const [confirm, setConfirm] = React.useState("");
  const [submitting, setSubmitting] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [done, setDone] = React.useState(false);

  async function submit(ev: React.FormEvent) {
    ev.preventDefault();
    if (submitting) return;
    setError(null);
    if (pw.length < 8) {
      setError("Use at least 8 characters.");
      return;
    }
    if (pw !== confirm) {
      setError("The two passwords don't match.");
      return;
    }
    setSubmitting(true);
    const supabase = createClient();
    const { error: upErr } = await supabase.auth.updateUser({ password: pw });
    setSubmitting(false);
    if (upErr) {
      setError(upErr.message);
      toast.push("Couldn't change password.", "error");
      return;
    }
    setPw("");
    setConfirm("");
    setDone(true);
    toast.push("Password changed.", "success");
  }

  return (
    <div className="bg-white border border-border rounded-lg shadow-card overflow-hidden">
      <div className="px-5 py-4 border-b border-border flex items-center gap-2">
        <KeyRound className="w-4 h-4 text-berry" />
        <h2 className="font-serif font-bold text-lg text-ink">Change password</h2>
      </div>
      <form onSubmit={submit} className="px-5 py-4 space-y-4">
        <p className="text-sm text-inkSoft">
          Pick a new password only you know. You&rsquo;ll use it next time you sign in.
        </p>
        <div className="space-y-1">
          <Label htmlFor="new_pw" required>New password</Label>
          <Input
            id="new_pw"
            type="password"
            autoComplete="new-password"
            value={pw}
            onChange={(e) => { setPw(e.target.value); setDone(false); }}
            disabled={submitting}
            placeholder="At least 8 characters"
          />
        </div>
        <div className="space-y-1">
          <Label htmlFor="confirm_pw" required>Confirm new password</Label>
          <Input
            id="confirm_pw"
            type="password"
            autoComplete="new-password"
            value={confirm}
            onChange={(e) => { setConfirm(e.target.value); setDone(false); }}
            disabled={submitting}
          />
        </div>

        {error ? (
          <p className="text-sm text-coral bg-salmonBg/50 border border-coral/30 rounded-md px-3 py-2">
            {error}
          </p>
        ) : null}
        {done ? (
          <p className="text-sm text-green bg-greenBg border border-green/30 rounded-md px-3 py-2">
            Password changed. Use the new one from now on.
          </p>
        ) : null}

        <div className="flex justify-end">
          <Button type="submit" disabled={submitting || !pw || !confirm}>
            {submitting ? "Saving…" : "Save new password"}
          </Button>
        </div>
      </form>
    </div>
  );
}
