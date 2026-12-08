"use client";

import * as React from "react";
import { Smartphone, KeyRound, Target, Copy, Trash2, Plus } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { useToast } from "@/components/ui/toast";

type TokenRow = {
  id: string;
  label: string;
  token_prefix: string;
  created_at: string;
  last_used_at: string | null;
  revoked: boolean;
};

type TargetRow = {
  unit: string;
  revenue_target: number | null;
  gross_profit_target: number | null;
  units_target: number | null;
};

const UNITS: { unit: string; name: string; fields: Array<"revenue" | "gross" | "units"> }[] = [
  { unit: "company", name: "Company (all units)", fields: ["revenue"] },
  { unit: "njj", name: "NotJustJuice", fields: ["revenue", "gross", "units"] },
  { unit: "njf", name: "NotJustFriends", fields: ["revenue"] },
];

function thisMonth(): string {
  const d = new Date(Date.now() + 8 * 3600 * 1000); // Manila
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
}

export function WidgetsManager() {
  const { push: show } = useToast();
  const supabase = React.useMemo(() => createClient(), []);

  const [tokens, setTokens] = React.useState<TokenRow[]>([]);
  const [label, setLabel] = React.useState("iPhone widget");
  const [plaintext, setPlaintext] = React.useState<string | null>(null);
  const [busy, setBusy] = React.useState(false);
  const [baseUrl, setBaseUrl] = React.useState("");

  const [month, setMonth] = React.useState(thisMonth());
  const [targets, setTargets] = React.useState<Record<string, { revenue: string; gross: string; units: string }>>({});
  const [savingTargets, setSavingTargets] = React.useState(false);

  React.useEffect(() => {
    setBaseUrl(`${window.location.origin}/api/widgets/v1`);
  }, []);

  const loadTokens = React.useCallback(async () => {
    const { data, error } = await supabase.rpc("list_widget_tokens");
    if (error) return show("Could not load tokens", "error");
    setTokens((data ?? []) as TokenRow[]);
  }, [supabase, show]);

  const loadTargets = React.useCallback(async () => {
    const { data, error } = await supabase.rpc("get_unit_targets", { p_month: `${month}-01` });
    if (error) return;
    const rows = (data ?? []) as TargetRow[];
    const next: Record<string, { revenue: string; gross: string; units: string }> = {};
    for (const u of UNITS) {
      const r = rows.find((x) => x.unit === u.unit);
      next[u.unit] = {
        revenue: r?.revenue_target != null ? String(r.revenue_target) : "",
        gross: r?.gross_profit_target != null ? String(r.gross_profit_target) : "",
        units: r?.units_target != null ? String(r.units_target) : "",
      };
    }
    setTargets(next);
  }, [supabase, month]);

  React.useEffect(() => {
    loadTokens();
  }, [loadTokens]);
  React.useEffect(() => {
    loadTargets();
  }, [loadTargets]);

  async function generate() {
    setBusy(true);
    const { data, error } = await supabase.rpc("create_widget_token", { p_label: label.trim() || "iPhone widget" });
    setBusy(false);
    if (error || !data) return show("Could not create token", "error");
    setPlaintext(data as string);
    show("Token created — copy it now", "success");
    loadTokens();
  }

  async function revoke(id: string) {
    const { error } = await supabase.rpc("revoke_widget_token", { p_id: id });
    if (error) return show("Could not revoke", "error");
    show("Token revoked", "success");
    loadTokens();
  }

  async function copy(text: string) {
    try {
      await navigator.clipboard.writeText(text);
      show("Copied", "success");
    } catch {
      show("Copy failed — select manually", "error");
    }
  }

  async function saveTargets() {
    setSavingTargets(true);
    try {
      for (const u of UNITS) {
        const t = targets[u.unit] ?? { revenue: "", gross: "", units: "" };
        const rev = t.revenue === "" ? null : Number(t.revenue);
        const gross = u.fields.includes("gross") && t.gross !== "" ? Number(t.gross) : null;
        const units = u.fields.includes("units") && t.units !== "" ? Number(t.units) : null;
        const { error } = await supabase.rpc("set_unit_target", {
          p_unit: u.unit,
          p_month: `${month}-01`,
          p_revenue: rev,
          p_gross_profit: gross,
          p_units: units,
        });
        if (error) throw error;
      }
      show("Targets saved", "success");
    } catch {
      show("Could not save targets", "error");
    } finally {
      setSavingTargets(false);
    }
  }

  const activeTokens = tokens.filter((t) => !t.revoked);

  return (
    <div className="space-y-8 max-w-2xl">
      <header>
        <h1 className="font-serif font-bold text-3xl text-ink flex items-center gap-2">
          <Smartphone className="w-7 h-7 text-berry" />
          iPhone widgets
        </h1>
        <p className="text-sm text-inkSoft mt-1">
          Read-only CEO widgets for your Home Screen (Scriptable). Issue a token below, then paste it into the widget
          script on your phone.
        </p>
      </header>

      {/* ── Token ─────────────────────────────────────────── */}
      <section className="bg-white border border-border rounded-lg shadow-card p-5 space-y-4">
        <h2 className="font-serif font-bold text-lg text-ink flex items-center gap-2">
          <KeyRound className="w-5 h-5 text-berry" /> Widget token
        </h2>

        {baseUrl ? (
          <div className="text-sm">
            <span className="text-inkSoft">API base URL (paste into the script): </span>
            <button onClick={() => copy(baseUrl)} className="font-mono text-ink underline decoration-dotted">
              {baseUrl}
            </button>
          </div>
        ) : null}

        {plaintext ? (
          <div className="rounded-md border border-berry/40 bg-berry/5 p-3 space-y-2">
            <p className="text-xs font-semibold text-berry uppercase tracking-smallcaps">
              Copy now — shown only once
            </p>
            <div className="flex items-center gap-2">
              <code className="flex-1 break-all text-sm text-ink font-mono bg-white border border-border rounded px-2 py-1">
                {plaintext}
              </code>
              <button
                onClick={() => copy(plaintext)}
                className="shrink-0 inline-flex items-center gap-1 text-sm font-semibold text-white bg-berry rounded-md px-3 py-1.5"
              >
                <Copy className="w-4 h-4" /> Copy
              </button>
            </div>
            <p className="text-[11px] text-inkSoft">
              Store it in the widget script on your phone. If you lose it, revoke and generate a new one.
            </p>
          </div>
        ) : null}

        <div className="flex items-end gap-2">
          <label className="flex-1 text-sm">
            <span className="text-inkSoft">Label</span>
            <input
              value={label}
              onChange={(e) => setLabel(e.target.value)}
              className="mt-1 w-full border border-border rounded-md px-3 py-2 text-sm"
              placeholder="iPhone widget"
            />
          </label>
          <button
            onClick={generate}
            disabled={busy}
            className="inline-flex items-center gap-1 text-sm font-semibold text-white bg-ink rounded-md px-4 py-2 disabled:opacity-50"
          >
            <Plus className="w-4 h-4" /> Generate
          </button>
        </div>

        <div className="divide-y divide-border">
          {activeTokens.length === 0 ? (
            <p className="text-sm text-inkSoft">No active tokens.</p>
          ) : (
            activeTokens.map((t) => (
              <div key={t.id} className="flex items-center justify-between py-2 gap-3">
                <div className="min-w-0">
                  <p className="text-sm font-medium text-ink truncate">
                    {t.label} <span className="text-inkSoft font-mono">· {t.token_prefix}…</span>
                  </p>
                  <p className="text-[11px] text-inkSoft">
                    created {new Date(t.created_at).toLocaleDateString()} ·{" "}
                    {t.last_used_at ? `last used ${new Date(t.last_used_at).toLocaleString()}` : "never used"}
                  </p>
                </div>
                <button
                  onClick={() => revoke(t.id)}
                  className="shrink-0 inline-flex items-center gap-1 text-xs font-semibold text-coral border border-coral/40 rounded-md px-2.5 py-1.5"
                >
                  <Trash2 className="w-3.5 h-3.5" /> Revoke
                </button>
              </div>
            ))
          )}
        </div>
      </section>

      {/* ── Targets ───────────────────────────────────────── */}
      <section className="bg-white border border-border rounded-lg shadow-card p-5 space-y-4">
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <h2 className="font-serif font-bold text-lg text-ink flex items-center gap-2">
            <Target className="w-5 h-5 text-berry" /> Monthly targets
          </h2>
          <input
            type="month"
            value={month}
            onChange={(e) => setMonth(e.target.value)}
            className="border border-border rounded-md px-3 py-1.5 text-sm"
          />
        </div>
        <p className="text-xs text-inkSoft">
          Feeds the completion % and pace alerts in the widgets. Leave blank to clear a target. Amounts in ₱.
        </p>

        <div className="space-y-4">
          {UNITS.map((u) => {
            const t = targets[u.unit] ?? { revenue: "", gross: "", units: "" };
            const setField = (f: "revenue" | "gross" | "units", v: string) =>
              setTargets((prev) => ({ ...prev, [u.unit]: { ...t, [f]: v } }));
            return (
              <div key={u.unit} className="border border-border rounded-md p-3">
                <p className="text-sm font-semibold text-ink mb-2">{u.name}</p>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <label className="text-xs">
                    <span className="text-inkSoft">Revenue target (₱)</span>
                    <input
                      inputMode="numeric"
                      value={t.revenue}
                      onChange={(e) => setField("revenue", e.target.value)}
                      className="mt-1 w-full border border-border rounded-md px-2 py-1.5 text-sm tabular-nums"
                    />
                  </label>
                  {u.fields.includes("gross") ? (
                    <label className="text-xs">
                      <span className="text-inkSoft">Gross profit target (₱)</span>
                      <input
                        inputMode="numeric"
                        value={t.gross}
                        onChange={(e) => setField("gross", e.target.value)}
                        className="mt-1 w-full border border-border rounded-md px-2 py-1.5 text-sm tabular-nums"
                      />
                    </label>
                  ) : null}
                  {u.fields.includes("units") ? (
                    <label className="text-xs">
                      <span className="text-inkSoft">Units target (cans)</span>
                      <input
                        inputMode="numeric"
                        value={t.units}
                        onChange={(e) => setField("units", e.target.value)}
                        className="mt-1 w-full border border-border rounded-md px-2 py-1.5 text-sm tabular-nums"
                      />
                    </label>
                  ) : null}
                </div>
              </div>
            );
          })}
        </div>

        <button
          onClick={saveTargets}
          disabled={savingTargets}
          className="inline-flex items-center gap-1 text-sm font-semibold text-white bg-berry rounded-md px-4 py-2 disabled:opacity-50"
        >
          Save targets
        </button>
      </section>
    </div>
  );
}
