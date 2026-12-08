"use client";

import * as React from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Menu, X } from "lucide-react";
import { cn } from "@/lib/utils";
import type { Role } from "@/lib/roles";
import { Sidebar } from "./sidebar";
import { FloorSidebar } from "./floor-sidebar";
import { WebsiteSidebar } from "./website/website-sidebar";
import { GamesSidebar } from "./games/games-sidebar";
import { STAFF_EMAIL_DOMAIN, formatPhone } from "@/lib/staff-phone";
import { NotificationsBell } from "./notifications-bell";
import { RegisterSW } from "./register-sw";
import { VersionWatcher } from "./version-watcher";
import { DailyBriefing, BriefingButton, type Briefing } from "./daily-briefing";

function displayNameFromEmail(email: string): string {
  const local = (email.split("@")[0] ?? "").replace(/^notjust/i, "");
  if (!local) return "User";
  return local.charAt(0).toUpperCase() + local.slice(1);
}

/**
 * Responsive shell for every authenticated dashboard route.
 *
 *  lg: and above — persistent sidebar on the left, no top bar (desktop).
 *  Below lg:     — slide-in sidebar drawer triggered by a hamburger in a
 *                  fixed top bar. Backdrop dismisses. Auto-closes on
 *                  navigation. Body content gets top padding to clear the
 *                  bar.
 *
 * The Sidebar component itself is unchanged — we just slide it as a
 * unit. The notifications bell + user identity still live inside its
 * footer; on mobile they're accessible after opening the drawer.
 */
export function AppShell({
  role,
  email,
  children,
  briefing = null,
}: {
  role: Role;
  email: string;
  children: React.ReactNode;
  briefing?: Briefing | null;
}) {
  const pathname = usePathname();
  const [navOpen, setNavOpen] = React.useState(false);

  // Close the drawer whenever the route changes — common pattern.
  React.useEffect(() => {
    setNavOpen(false);
  }, [pathname]);

  // Lock body scroll while the drawer is open (mobile only).
  React.useEffect(() => {
    if (!navOpen) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = prev;
    };
  }, [navOpen]);

  // Close on Escape.
  React.useEffect(() => {
    if (!navOpen) return;
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") setNavOpen(false);
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [navOpen]);

  // Phone-login accounts have a synthetic email; show the pretty phone instead.
  const displayName = email.endsWith("@" + STAFF_EMAIL_DOMAIN)
    ? formatPhone(email.split("@")[0])
    : displayNameFromEmail(email);
  // The Website studio is its own workspace: it swaps the whole OS sidebar
  // for its own, with a "Back to Operations" exit.
  const websiteMode = pathname === "/dashboard/website" || pathname.startsWith("/dashboard/website/");
  // Game Day is its own workspace too (no OS sidebar).
  const gamesMode = pathname === "/dashboard/games" || pathname.startsWith("/dashboard/games/");
  // Shop-floor (production) gets the stripped FloorSidebar, no briefing.
  const floorMode = role === "production";
  const darkMode = websiteMode || gamesMode;

  return (
    <div className="min-h-dvh flex flex-col lg:flex-row bg-cream">
      <RegisterSW />
      <VersionWatcher />
      {floorMode ? null : <DailyBriefing initial={briefing} name={displayName} />}
      {/* Mobile top bar — hamburger + brand + role chip. Hidden on lg+. */}
      <header className="lg:hidden fixed top-0 inset-x-0 h-14 bg-white border-b border-border z-30 flex items-center px-3 gap-2">
        <button
          type="button"
          onClick={() => setNavOpen(true)}
          aria-label="Open menu"
          aria-expanded={navOpen}
          className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-md text-ink hover:bg-cream touch-manipulation"
        >
          <Menu className="w-5 h-5" />
        </button>
        <Link
          href={websiteMode ? "/dashboard/website" : gamesMode ? "/dashboard/games" : "/dashboard"}
          className="font-serif font-bold text-ink text-base tracking-tight"
        >
          {websiteMode ? "NotJust Website" : gamesMode ? "Game Day" : "NJJ OS"}
        </Link>
        <div className="ml-auto flex items-center gap-1">
          {floorMode ? null : <BriefingButton />}
          <NotificationsBell role={role} />
          <div className="flex items-center gap-2 px-2 py-1 rounded-md bg-cream">
            <span aria-hidden>🐝</span>
            <span className="text-sm font-semibold text-ink truncate max-w-[90px]">
              {displayName}
            </span>
            <span className="text-[10px] uppercase tracking-smallcaps text-inkSoft">
              {role}
            </span>
          </div>
        </div>
      </header>

      {/* Backdrop while drawer is open. */}
      <div
        onClick={() => setNavOpen(false)}
        aria-hidden
        className={cn(
          "lg:hidden fixed inset-0 bg-ink/40 z-40 transition-opacity",
          navOpen ? "opacity-100 pointer-events-auto" : "opacity-0 pointer-events-none",
        )}
      />

      {/* Sidebar wrapper — slide-in on mobile, static on lg+. */}
      <div
        className={cn(
          "fixed inset-y-0 left-0 z-50 transition-transform duration-200 lg:relative lg:z-0 lg:translate-x-0",
          navOpen ? "translate-x-0" : "-translate-x-full lg:translate-x-0",
        )}
      >
        {/* Close button visible only inside the mobile drawer. */}
        <button
          type="button"
          onClick={() => setNavOpen(false)}
          aria-label="Close menu"
          className={cn(
            "lg:hidden absolute top-2 right-2 z-10 min-w-[40px] min-h-[40px] flex items-center justify-center rounded-md touch-manipulation",
            darkMode ? "text-white/60 hover:bg-white/10" : "text-inkSoft hover:bg-cream",
          )}
        >
          <X className="w-4 h-4" />
        </button>
        {floorMode ? (
          <FloorSidebar role={role} email={email} />
        ) : websiteMode ? (
          <WebsiteSidebar role={role} email={email} />
        ) : gamesMode ? (
          <GamesSidebar role={role} email={email} />
        ) : (
          <Sidebar role={role} email={email} />
        )}
      </div>

      <div className="flex-1 min-w-0 flex flex-col">
        {/* Desktop top bar — persistent notifications bell, top-right. */}
        <div className="hidden lg:flex sticky top-0 z-20 items-center justify-end gap-1 px-6 h-12 bg-cream/85 backdrop-blur border-b border-border/60">
          {floorMode ? null : <BriefingButton />}
          <NotificationsBell role={role} />
        </div>
        <main className={cn("w-full mx-auto px-4 pt-20 pb-8 lg:px-6 lg:py-8 lg:pt-8", gamesMode ? "max-w-[1800px]" : "max-w-6xl")}>
          {children}
        </main>
      </div>
    </div>
  );
}
