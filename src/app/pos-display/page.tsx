"use client";

import * as React from "react";
import Image from "next/image";
import { Maximize2 } from "lucide-react";
import { COMPANY } from "@/lib/company";
import { formatPHP } from "@/lib/utils";
import {
  POS_DISPLAY_CHANNEL,
  POS_DISPLAY_LS_KEY,
  EMPTY_DISPLAY_STATE,
  type PosDisplayMessage,
  type PosDisplayState,
} from "@/lib/pos-display";

// Customer-facing screen for the till's second monitor. Listens on the POS
// BroadcastChannel and mirrors the live cart + total, with the GCash QR for
// scan-to-pay. No server data — everything arrives from the staff window.
export default function PosDisplayPage() {
  const [state, setState] = React.useState<PosDisplayState>(EMPTY_DISPLAY_STATE);

  React.useEffect(() => {
    // Restore the last cart immediately (in case the display opened mid-sale).
    try {
      const raw = localStorage.getItem(POS_DISPLAY_LS_KEY);
      if (raw) setState(JSON.parse(raw) as PosDisplayState);
    } catch {
      /* ignore */
    }

    if (typeof window === "undefined" || !("BroadcastChannel" in window)) return;
    const ch = new BroadcastChannel(POS_DISPLAY_CHANNEL);
    ch.onmessage = (e: MessageEvent<PosDisplayMessage>) => {
      if (e.data?.type === "state") setState(e.data.state);
    };
    // Ask the staff window to push the current cart now.
    ch.postMessage({ type: "request" });
    return () => ch.close();
  }, []);

  const hasItems = state.items.length > 0;

  return (
    <div className="min-h-screen bg-cream flex flex-col text-ink select-none">
      {/* Header */}
      <div className="bg-salmon flex items-center justify-between px-8 py-4">
        <Image src={COMPANY.logoSrc} alt={COMPANY.brandName} width={320} height={160} priority className="h-14 w-auto" />
        {state.eventName ? (
          <span className="text-white/90 font-semibold text-lg">{state.eventName}</span>
        ) : null}
        <button
          type="button"
          onClick={() => {
            const el = document.documentElement;
            if (el.requestFullscreen) void el.requestFullscreen().catch(() => {});
          }}
          className="text-white/70 hover:text-white transition"
          title="Fullscreen"
          aria-label="Fullscreen"
        >
          <Maximize2 className="w-5 h-5" />
        </button>
      </div>

      {!hasItems ? (
        // Idle / welcome
        <div className="flex-1 flex flex-col items-center justify-center gap-8 p-10 text-center">
          <div>
            <div className="font-serif font-bold text-5xl text-ink">Welcome!</div>
            <div className="text-xl text-inkSoft mt-3">Your order will appear here.</div>
          </div>
          <PayBlock total={null} />
        </div>
      ) : (
        <div className="flex-1 grid lg:grid-cols-[1fr_380px]">
          {/* Order */}
          <div className="flex flex-col p-8 lg:p-10 min-h-0">
            <div className="text-sm uppercase tracking-smallcaps font-semibold text-inkSoft mb-3">Your order</div>
            <div className="flex-1 overflow-y-auto space-y-1 pr-2">
              {state.items.map((it, i) => (
                <div key={i} className="flex items-center gap-3 py-2.5 border-b border-border/60">
                  <span className="w-12 text-center text-2xl font-bold tabular-nums text-berry shrink-0">{it.qty}×</span>
                  <span className="flex-1 text-2xl text-ink truncate">
                    {it.emoji ? <span className="mr-2">{it.emoji}</span> : null}
                    {it.label}
                  </span>
                  <span className="text-2xl tabular-nums text-inkSoft">{formatPHP(it.lineTotal)}</span>
                </div>
              ))}
            </div>

            {/* Totals */}
            <div className="mt-4 pt-4 border-t-2 border-border space-y-1.5">
              {state.discount > 0 ? (
                <>
                  <Line label="Subtotal" value={formatPHP(state.subtotal)} muted />
                  <Line label="Discount" value={`− ${formatPHP(state.discount)}`} muted />
                </>
              ) : null}
              <div className="flex items-end justify-between pt-1">
                <span className="font-serif font-bold text-3xl">Total</span>
                <span className="font-bold tabular-nums text-6xl text-ink">{formatPHP(state.total)}</span>
              </div>
              {state.cashTendered != null ? (
                <div className="flex items-center justify-between pt-2 text-xl text-inkSoft">
                  <span>Cash {formatPHP(state.cashTendered)}</span>
                  <span>
                    Change{" "}
                    <span className="font-semibold text-ink tabular-nums">
                      {formatPHP(Math.max(0, state.change ?? 0))}
                    </span>
                  </span>
                </div>
              ) : null}
            </div>
          </div>

          {/* Pay */}
          <div className="bg-white border-l border-border flex items-center justify-center p-8">
            <PayBlock total={state.total} />
          </div>
        </div>
      )}
    </div>
  );
}

function Line({ label, value, muted }: { label: string; value: string; muted?: boolean }) {
  return (
    <div className={`flex items-center justify-between text-lg ${muted ? "text-inkSoft" : "text-ink"}`}>
      <span>{label}</span>
      <span className="tabular-nums">{value}</span>
    </div>
  );
}

function PayBlock({ total }: { total: number | null }) {
  return (
    <div className="flex flex-col items-center gap-3 text-center">
      <div className="text-sm uppercase tracking-smallcaps font-semibold text-inkSoft">Scan to pay · GCash</div>
      <div className="bg-white rounded-xl border border-border shadow-card p-3">
        {/* Static GCash QR (same as the website's). Amount is shown below. */}
        <Image src="/pay-qr.jpg" alt="GCash payment QR" width={300} height={300} className="w-56 h-56 object-contain" />
      </div>
      {total != null && total > 0 ? (
        <div>
          <div className="text-sm text-inkSoft">Enter this amount</div>
          <div className="font-bold tabular-nums text-4xl text-ink">{formatPHP(total)}</div>
        </div>
      ) : (
        <div className="text-sm text-inkSoft max-w-[14rem]">
          Pay by cash, or scan to pay with GCash.
        </div>
      )}
    </div>
  );
}
