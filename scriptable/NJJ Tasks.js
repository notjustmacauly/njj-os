// NJJ — Tasks (Widget 5)   ·   best size: LARGE
// Your outstanding tasks, soonest due first. Tap a row (or the body) to open the
// Tasks page; tap "+ New" to jump straight to the create-task form.
// Parameter: (unit ignored)
const Core = importModule("NJJ Widget Core");

Core.run({
  endpoint: "tasks",
  theme: "tasks",
  defaultUnit: "company",
  title: "Tasks",
  render(w, d, meta, ctx) {
    const A = ctx.accent;
    const total = Core.val(d.total) || 0;
    const overdue = Core.val(d.overdue) || 0;

    // ── Header: title + "+ New" (its own tap target on medium/large) ──────
    const head = w.addStack();
    head.centerAlignContent();
    const dot = head.addStack();
    dot.size = new Size(10, 10);
    dot.backgroundColor = A;
    dot.cornerRadius = 5;
    head.addSpacer(7);
    Core.text(head, "TASKS", { size: 13, color: A, bold: true });
    head.addSpacer();
    const New = head.addStack();
    New.centerAlignContent();
    New.setPadding(4, 11, 4, 11);
    New.backgroundColor = A;
    New.cornerRadius = 9;
    Core.text(New, "+ New", { size: 12.5, color: Core.C.white, bold: true });
    if (d.new_link && ctx.appBase) New.url = ctx.appBase + d.new_link;
    w.addSpacer(10);

    // ── ALL CAUGHT UP ─────────────────────────────────────────────────────
    if (total === 0) {
      w.addSpacer();
      const row = w.addStack();
      row.addSpacer();
      const col = row.addStack();
      col.layoutVertically();
      col.centerAlignContent();
      Core.text(col, "✓", { size: 52, color: Core.C.green, rounded: true });
      Core.text(col, "All caught up", { size: 18, color: Core.C.green, bold: true });
      row.addSpacer();
      w.addSpacer();
      return;
    }

    // ── Headline count ────────────────────────────────────────────────────
    const hl = w.addStack();
    hl.bottomAlignContent();
    Core.text(hl, String(total), { size: 36, color: Core.C.ink, heavy: true, rounded: true });
    hl.addSpacer(8);
    const openLbl = overdue > 0 ? `open · ${overdue} overdue` : "open";
    const wrap = hl.addStack();
    wrap.layoutVertically();
    wrap.addSpacer(7);
    Core.text(wrap, openLbl, { size: 15, color: overdue > 0 ? Core.C.coral : Core.C.inkFaint, semibold: true });

    Core.divider(w, 11);

    // ── Task list ─────────────────────────────────────────────────────────
    const limit = ctx.fam === "large" ? 6 : ctx.fam === "medium" ? 3 : 4;
    const items = (d.items || []).slice(0, limit);
    items.forEach((it, i) => {
      if (i) w.addSpacer(ctx.fam === "large" ? 11 : 8);
      const di = dueInfo(it.due);
      const row = w.addStack();
      row.centerAlignContent();
      const dd = row.addStack();
      dd.size = new Size(9, 9);
      dd.backgroundColor = di.dot;
      dd.cornerRadius = 4.5;
      row.addSpacer(10);
      Core.text(row, it.title || "Untitled task", { size: 15, color: Core.C.ink, semibold: true, lines: 1 });
      row.addSpacer(8);
      Core.text(row, di.label, { size: 12, color: di.text, bold: di.urgent, semibold: !di.urgent });
    });

    const more = total - items.length;
    if (more > 0) {
      w.addSpacer(ctx.fam === "large" ? 9 : 7);
      Core.text(w, `+${more} more in Tasks`, { size: 12, color: Core.C.inkFaint, semibold: true });
    }
  },
});

// Due-date → short label + colour, computed in the phone's local time.
function dueInfo(iso) {
  const Core = importModule("NJJ Widget Core");
  if (!iso) return { label: "No date", text: Core.C.inkFaint, dot: Core.C.teal, urgent: false };
  const d0 = new Date();
  d0.setHours(0, 0, 0, 0);
  const du = new Date(String(iso).slice(0, 10) + "T00:00:00");
  du.setHours(0, 0, 0, 0);
  const days = Math.round((du - d0) / 86400000);
  if (days < 0) return { label: `${-days}d late`, text: Core.C.coral, dot: Core.C.coral, urgent: true };
  if (days === 0) return { label: "Today", text: Core.C.coral, dot: Core.C.coral, urgent: true };
  if (days === 1) return { label: "Tmrw", text: Core.C.gold, dot: Core.C.gold, urgent: false };
  if (days <= 6) return { label: WK[du.getDay()], text: Core.C.inkSoft, dot: Core.C.teal, urgent: false };
  return { label: `${MO[du.getMonth()]} ${du.getDate()}`, text: Core.C.inkSoft, dot: Core.C.teal, urgent: false };
}
const WK = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const MO = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
