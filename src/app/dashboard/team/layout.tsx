// Team is its own top-level page (/dashboard/team, owner-only — the page gates
// it). It used to live under Settings and share the Settings tab bar; now it
// stands alone, so no sub-nav here.
export default function TeamLayout({ children }: { children: React.ReactNode }) {
  return <div className="space-y-6">{children}</div>;
}
