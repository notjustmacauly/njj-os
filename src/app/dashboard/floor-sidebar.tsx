"use client";

import * as React from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { cn } from "@/lib/utils";
import { Clock, CalendarClock, ShoppingCart, Coins, UserRound, LogOut } from "lucide-react";
import { STAFF_EMAIL_DOMAIN, formatPhone } from "@/lib/staff-phone";

// Phone-login accounts have a synthetic email like 639XXXXXXXXX@<domain>.
// Show the pretty phone number instead of that address.
function identityLabel(email: string): string {
  if (email.endsWith("@" + STAFF_EMAIL_DOMAIN)) {
    return formatPhone(email.split("@")[0]);
  }
  return email || "You";
}

// Stripped-down sidebar for phone-login shop-floor staff (the `production`
// role). Only four destinations, large tap targets, no office chrome.
type FloorItem = {
  href: string;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  // Extra path prefixes that keep this item highlighted.
  alsoActive?: string[];
  // Match only the exact href (so a child route doesn't light up its parent).
  exact?: boolean;
};

const FLOOR_ITEMS: FloorItem[] = [
  { href: "/dashboard/attendance", label: "Time-in", icon: Clock, exact: true },
  { href: "/dashboard/attendance/timesheet", label: "My Timesheet", icon: CalendarClock },
  { href: "/dashboard/pos", label: "Register", icon: ShoppingCart, alsoActive: ["/dashboard/pos"] },
  { href: "/dashboard/payslips", label: "My Payroll", icon: Coins },
  { href: "/dashboard/profile", label: "My Profile", icon: UserRound },
];

export function FloorSidebar({ email }: { email: string; role?: string }) {
  const pathname = usePathname();
  const router = useRouter();

  async function handleLogout() {
    const supabase = createClient();
    await supabase.auth.signOut();
    router.push("/login");
    router.refresh();
  }

  function isActive(item: FloorItem): boolean {
    if (pathname === item.href) return true;
    if (!item.exact && pathname.startsWith(item.href + "/")) return true;
    return (item.alsoActive ?? []).some(
      (p) => pathname === p || pathname.startsWith(p + "/"),
    );
  }

  return (
    <aside className="w-64 h-dvh bg-white border-r border-border flex flex-col">
      <div className="px-5 py-5 border-b border-border">
        <div className="font-serif font-bold text-xl text-ink">NJJ OS</div>
        <p className="text-xs text-inkSoft mt-0.5">Shop floor</p>
      </div>

      <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-1.5">
        {FLOOR_ITEMS.map((item) => {
          const active = isActive(item);
          return (
            <Link
              key={item.href}
              href={item.href}
              className={cn(
                "flex items-center gap-3 rounded-lg px-3.5 min-h-[52px] text-[15px] font-semibold transition touch-manipulation",
                active
                  ? "bg-berry text-white shadow-card"
                  : "text-ink hover:bg-cream",
              )}
            >
              <item.icon className={cn("w-5 h-5 shrink-0", active ? "text-white" : "text-berry")} />
              {item.label}
            </Link>
          );
        })}
      </nav>

      <div className="border-t border-border px-4 py-3">
        <div className="flex items-center gap-2 mb-2 px-1">
          <span aria-hidden className="text-lg">🐝</span>
          <span className="text-sm font-semibold text-ink truncate">{identityLabel(email)}</span>
        </div>
        <button
          type="button"
          onClick={handleLogout}
          className="w-full flex items-center justify-center gap-2 rounded-lg border border-border px-3 min-h-[44px] text-sm font-medium text-inkSoft hover:bg-cream hover:text-ink transition touch-manipulation"
        >
          <LogOut className="w-4 h-4" />
          Sign out
        </button>
      </div>
    </aside>
  );
}
