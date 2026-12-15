"use client";

import * as React from "react";
import Image from "next/image";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { cn } from "@/lib/utils";
import {
  LayoutDashboard,
  Package,
  Factory,
  Boxes,
  Gift,
  // Ticket icon will return when /dashboard/tickets is built.
  Users,
  Wallet,
  ReceiptText,
  Banknote,
  Settings,
  ShoppingCart,
  Globe,
  ArrowUpRight,
  Coins,
  LogOut,
  Plus,
  ListChecks,
  Clock,
  CalendarClock,
  CalendarDays,
  HandCoins,
  LayoutGrid,
} from "lucide-react";

import type { Role } from "@/lib/roles";
import { ALL_ROLES, TRACKER_ROLES } from "@/lib/roles";

type NavItem = {
  href: string;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  roles: readonly Role[];
  // For the finance tabs, whose sub-pages don't share the href prefix, mark
  // which finance group owns the tab so it stays highlighted across them.
  financeGroup?: "billing" | "financials" | "spending" | "payroll" | "pos";
  // Extra path prefixes that should also highlight this item.
  alsoActive?: string[];
  // Match only the exact href (so a child route like /attendance/timesheet
  // doesn't also light up its parent).
  exact?: boolean;
};

// Which finance tab a path belongs to (mirrors the finance sub-nav grouping).
function financeGroupForPath(pathname: string): NavItem["financeGroup"] | null {
  const inAny = (...prefixes: string[]) =>
    prefixes.some((p) => pathname === p || pathname.startsWith(p + "/"));
  if (inAny("/dashboard/finance/billing", "/dashboard/finance/receivables", "/dashboard/finance/bills")) return "billing";
  if (inAny("/dashboard/finance/expenses", "/dashboard/finance/payments", "/dashboard/finance/reimbursements", "/dashboard/finance/payees")) return "spending";
  if (inAny("/dashboard/finance/payroll")) return "payroll";
  if (inAny("/dashboard/finance/pos")) return "pos";
  if (pathname === "/dashboard/finance" || inAny("/dashboard/finance/reports", "/dashboard/finance/revenue", "/dashboard/finance/accounts")) return "financials";
  return null;
}

type Section = {
  label: string;
  items: NavItem[];
};

const SECTIONS: Section[] = [
  {
    label: "Overview",
    items: [
      { href: "/dashboard", label: "Dashboard", icon: LayoutDashboard, roles: TRACKER_ROLES },
      { href: "/dashboard/tasks", label: "Tasks", icon: ListChecks, roles: TRACKER_ROLES },
      { href: "/dashboard/calendar", label: "Calendar", icon: CalendarDays, roles: TRACKER_ROLES },
      { href: "/dashboard/attendance", label: "Time-in", icon: Clock, roles: TRACKER_ROLES, exact: true },
      { href: "/dashboard/attendance/timesheet", label: "My Timesheet", icon: CalendarClock, roles: TRACKER_ROLES },
      { href: "/dashboard/payslips", label: "My Payslips", icon: Coins, roles: TRACKER_ROLES },
      // Submit-only payment/reimbursement requests — restricted marketing role.
      { href: "/dashboard/requests", label: "Requests", icon: HandCoins, roles: ["marketing"] },
    ],
  },
  {
    label: "Operations",
    items: [
      // All roles can view operational lists; matrix gates staff to read-only
      // at the component level inside each page.
      { href: "/dashboard/orders",     label: "Orders",     icon: Package,  roles: ALL_ROLES },
      { href: "/dashboard/production", label: "Production", icon: Factory,  roles: ALL_ROLES },
      // Inventory: owner/partner/manager (staff has no access — page redirects).
      { href: "/dashboard/inventory",  label: "Inventory",  icon: Boxes,    roles: ["owner", "partner", "manager"] },
      // Releases: marketing/replacement/wastage give-aways that deduct stock.
      { href: "/dashboard/releases",   label: "Releases",   icon: Gift,     roles: ["owner", "partner", "manager"] },
      { href: "/dashboard/partners",   label: "Partners",   icon: Users,    roles: ALL_ROLES },
    ],
  },
  // Events section temporarily removed — the /dashboard/tickets page has not
  // been built yet, so the sidebar link was generating console 404s every time
  // Next prefetched it. Re-enable this block once the tickets list/check-in
  // page exists.
  // {
  //   label: "Events",
  //   items: [
  //     { href: "/dashboard/tickets", label: "Tickets", icon: Ticket, roles: ["owner", "partner", "manager"] },
  //   ],
  // },
  {
    label: "Accounting",
    items: [
      // Billing — receivables → bills. Owner/partner/manager (Chrissia).
      { href: "/dashboard/finance/billing", label: "Billing", icon: ReceiptText, roles: ["owner", "partner", "manager"], financeGroup: "billing" },
      // Financials — overview, reports, revenue, accounts. Owner only.
      { href: "/dashboard/finance", label: "Financials", icon: Wallet, roles: ["owner"], financeGroup: "financials" },
      // POS — per-shift & event profitability. Owner + partner (sensitive COGS/margins).
      { href: "/dashboard/finance/pos", label: "POS", icon: ShoppingCart, roles: ["owner", "partner"], financeGroup: "pos" },
      // Spending — expenses, payments, reimbursements, payees. Manager+ land on
      // expenses; staff land on reimbursements (their only allowed page).
      { href: "/dashboard/finance/expenses", label: "Spending", icon: Banknote, roles: ["owner", "partner", "manager"], financeGroup: "spending" },
      // Payroll — confidential, OWNER ONLY (not even partner).
      { href: "/dashboard/finance/payroll", label: "Payroll", icon: Coins, roles: ["owner"], financeGroup: "payroll" },
      { href: "/dashboard/finance/reimbursements", label: "Reimbursement", icon: Banknote, roles: ["staff"], financeGroup: "spending" },
    ],
  },
  {
    label: "Team",
    items: [
      // Owner's full team hub (profiles, pay, payslips, invite) — its own
      // top-level page, above Settings.
      { href: "/dashboard/team", label: "Team", icon: Users, roles: ["owner"] },
    ],
  },
  {
    label: "Settings",
    items: [
      // One gear entry. Catalog, Notifications, Activity Log and the Expense
      // bot are tabs inside (see settings/settings-nav.tsx).
      { href: "/dashboard/settings", label: "Settings", icon: Settings, roles: TRACKER_ROLES },
    ],
  },
];

const POS_ROLES: readonly Role[] = ALL_ROLES;
// Website admin (storefront, events, members) — owner + partner.
const WEBSITE_ROLES: readonly Role[] = ["owner", "partner"];
// Create Order / Create Expense both require owner/partner/manager
// (their pages redirect staff away), so gate the quick actions to match.
const QUICK_ACTION_ROLES: readonly Role[] = ["owner", "partner", "manager"];

function displayNameFromEmail(email: string): string {
  const local = (email.split("@")[0] ?? "").replace(/^notjust/i, "");
  if (!local) return "User";
  return local.charAt(0).toUpperCase() + local.slice(1);
}

export function Sidebar({ role, email }: { role: Role; email: string }) {
  const pathname = usePathname();
  const router = useRouter();
  const [now, setNow] = React.useState<string>("");

  React.useEffect(() => {
    const fmt = () =>
      new Date().toLocaleTimeString("en-PH", {
        timeZone: "Asia/Manila",
        hour: "numeric",
        minute: "2-digit",
      });
    setNow(fmt());
    const id = setInterval(() => setNow(fmt()), 60_000);
    return () => clearInterval(id);
  }, []);

  async function handleLogout() {
    const supabase = createClient();
    await supabase.auth.signOut();
    router.push("/login");
    router.refresh();
  }

  const name = displayNameFromEmail(email);

  return (
    <aside className="w-60 bg-white border-r border-border flex flex-col h-dvh overflow-y-auto lg:h-auto lg:overflow-visible overscroll-contain">
      {/* Salmon header band — brand wordmark */}
      <div className="bg-salmon">
        <Image
          src="/just-juice-logo.png"
          alt="Just Juice."
          width={480}
          height={240}
          priority
          className="w-full h-auto block"
        />
      </div>

      {/* Big Event POS CTA */}
      {POS_ROLES.includes(role) ? (
        <div className="px-3 pt-4">
          <Link
            href="/dashboard/pos"
            className="flex items-center justify-between gap-2 bg-berry text-white px-4 py-3 rounded-lg font-bold text-sm shadow-card hover:bg-berry/90 transition"
          >
            <span className="flex items-center gap-2">
              <ShoppingCart className="w-4 h-4" />
              Event POS
            </span>
            <span className="bg-white/15 rounded-md p-1">
              <Plus className="w-3.5 h-3.5" />
            </span>
          </Link>

          {/* Event pre-setup — pack/plan the load-out before the booth opens. */}
          {(["owner", "partner", "manager"] as Role[]).includes(role) ? (
            <Link
              href="/dashboard/pos/events"
              className="mt-2 flex items-center justify-center gap-1.5 text-xs font-semibold text-berry hover:underline"
            >
              <ShoppingCart className="w-3.5 h-3.5" />
              Set up events
            </Link>
          ) : null}

          {/* Quick actions — the two most-used create flows. */}
          {QUICK_ACTION_ROLES.includes(role) ? (
            <div className="grid grid-cols-2 gap-2 mt-2">
              <Link
                href="/dashboard/orders/new"
                className="flex items-center justify-center gap-1.5 bg-white border border-border text-ink px-2 py-2 rounded-lg text-xs font-semibold hover:bg-cream hover:border-berry/40 transition"
              >
                <Package className="w-3.5 h-3.5" />
                Create Order
              </Link>
              <Link
                href="/dashboard/finance/expenses?new=1"
                className="flex items-center justify-center gap-1.5 bg-white border border-border text-ink px-2 py-2 rounded-lg text-xs font-semibold hover:bg-cream hover:border-berry/40 transition"
              >
                <Wallet className="w-3.5 h-3.5" />
                Create Expense
              </Link>
            </div>
          ) : null}
        </div>
      ) : null}

      {/* Website admin — its own dashboard for the public site */}
      {WEBSITE_ROLES.includes(role) ? (
        <div className="px-3 pt-2">
          <Link
            href="/dashboard/website"
            className="flex items-center justify-between gap-2 bg-berry text-white px-4 py-3 rounded-lg font-bold text-sm shadow-card hover:bg-berry/90 transition"
          >
            <span className="flex items-center gap-2">
              <Globe className="w-4 h-4" />
              Website
            </span>
            <span className="bg-white/15 rounded-md p-1">
              <ArrowUpRight className="w-3.5 h-3.5" />
            </span>
          </Link>
        </div>
      ) : null}

      <nav className="flex-1 px-3 py-2 overflow-y-auto">
        {SECTIONS.map((section) => {
          const items = section.items.filter((i) => i.roles.includes(role));
          if (items.length === 0) return null;
          return (
            <div key={section.label} className="mt-5 first:mt-4">
              <div className="px-3 mb-2 text-[10px] uppercase tracking-smallcaps font-semibold text-inkSoft">
                {section.label}
              </div>
              <div className="space-y-0.5">
                {items.map((item) => {
                  const Icon = item.icon;
                  const active = item.financeGroup
                    ? financeGroupForPath(pathname) === item.financeGroup
                    : item.exact
                      ? pathname === item.href
                      : [item.href, ...(item.alsoActive ?? [])].some(
                          (p) => pathname === p || pathname.startsWith(p + "/"),
                        );
                  return (
                    <Link
                      key={item.href}
                      href={item.href}
                      className={cn(
                        "flex items-center gap-3 px-3 py-2 rounded-md text-sm transition",
                        active
                          ? "bg-berryBg text-berry font-semibold"
                          : "text-inkSoft hover:bg-cream hover:text-ink",
                      )}
                    >
                      <Icon className="w-4 h-4" />
                      {item.label}
                    </Link>
                  );
                })}
              </div>
            </div>
          );
        })}
      </nav>

      {/* Footer: user identity + sign-out + live status */}
      <div className="px-3 py-3 border-t border-border space-y-2">
        <div
          className="flex items-center gap-2 px-3 py-2 rounded-md bg-cream"
          title={email}
        >
          <span aria-hidden>🐝</span>
          <div className="min-w-0">
            <div className="text-sm font-semibold text-ink truncate">{name}</div>
            <div className="text-[10px] uppercase tracking-smallcaps text-inkSoft">
              {role}
            </div>
          </div>
        </div>
        <Link
          href="/hub"
          className="w-full flex items-center gap-2 px-3 py-2 rounded-md text-sm font-medium text-inkSoft hover:bg-cream hover:text-ink transition"
        >
          <LayoutGrid className="w-4 h-4" />
          Directory
        </Link>
        <button
          onClick={handleLogout}
          className="w-full flex items-center gap-2 px-3 py-2 rounded-md text-sm font-medium text-inkSoft hover:bg-cream hover:text-ink transition"
        >
          <LogOut className="w-4 h-4" />
          Switch User
        </button>
        <div className="px-3 pt-1 flex items-center gap-2 text-xs text-inkSoft">
          <span className="inline-block w-2 h-2 rounded-full bg-green" />
          Live{now ? ` · synced ${now}` : ""}
        </div>
      </div>
    </aside>
  );
}
