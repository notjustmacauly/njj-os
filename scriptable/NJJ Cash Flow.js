// NJJ — Cash Flow (Widget 2)   ·   best size: MEDIUM or LARGE
// Parameter: (unit ignored) [, "mtd" | "last_month"]
const Core = importModule("NJJ Widget Core");

Core.run({
  endpoint: "cashflow",
  theme: "cashflow",
  defaultUnit: "company",
  title: "Cash Flow",
  render(w, d, meta, ctx) {
    const A = ctx.accent;
    Core.header(w, "Cash Flow", A);

    const cash = d.cash_position;
    const rm = Core.val(d.runway.months);
    const runwayPct = rm == null ? 0 : Math.min(100, (rm / 12) * 100);
    const runwayCtr = rm == null ? "—" : `${rm}`;
    const ar = Core.val(d.receivables.outstanding);
    const overdue = Core.val(d.receivables.overdue);
    const ap = Core.val(d.payables.approved);

    // ── SMALL: cash hero + two key stats ────────────────────
    if (ctx.fam === "small") {
      Core.hero(w, "Cash position", Core.fmtPHP(cash), { color: A, size: 30, sub: rm != null ? `${rm} mo runway` : "runway —" });
      w.addSpacer(10);
      statRow(w, "Overdue A/R", Core.fmtPHP(d.receivables.overdue), Core.C.coral);
      w.addSpacer(5);
      statRow(w, "Payable", Core.fmtPHP(d.payables.approved), Core.C.gold);
      return;
    }

    // hero + runway ring (both medium & large)
    const top = w.addStack();
    const left = top.addStack();
    left.layoutVertically();
    Core.hero(left, "Cash position", Core.fmtPHPfull(cash), { color: A, size: ctx.fam === "large" ? 34 : 28 });
    left.addSpacer(4);
    Core.text(left, `≈ ${Core.fmtPHP(d.runway.avg_monthly_burn)}/mo burn`, { size: 12, color: Core.C.inkSoft, semibold: true });
    top.addSpacer();
    const rs = ctx.fam === "large" ? 106 : 78;
    const rimg = top.addImage(Core.ring(runwayPct, { size: rs, lw: ctx.fam === "large" ? 15 : 12, fill: A, center: runwayCtr, sub: "mo runway" }));
    rimg.imageSize = new Size(rs, rs);

    // ── MEDIUM: one compact KPI row (fits the short height) ──
    if (ctx.fam === "medium") {
      Core.divider(w, 9);
      const row = w.addStack();
      Core.kpi(row, "Receivable", Core.fmtPHP(d.receivables.outstanding), { color: Core.C.teal });
      row.addSpacer();
      Core.kpi(row, "Overdue", Core.fmtPHP(d.receivables.overdue), { color: Core.C.coral });
      row.addSpacer();
      Core.kpi(row, "Payable", Core.fmtPHP(d.payables.approved), { color: Core.C.gold });
      return;
    }

    // ── LARGE: comparison bars + accounts, space-filling ────
    const scale = Math.max(ar || 0, ap || 0, overdue || 0, 1);
    w.addSpacer(); // flexible — no void under the hero
    Core.progressRow(w, "Receivable (A/R)", Core.fmtPHP(d.receivables.outstanding), ((ar || 0) / scale) * 100, { color: Core.C.teal, w: 300 });
    w.addSpacer(12);
    Core.progressRow(w, "Overdue A/R", Core.fmtPHP(d.receivables.overdue), ((overdue || 0) / scale) * 100, { color: Core.C.coral, w: 300 });
    w.addSpacer(12);
    Core.progressRow(w, "Payable (A/P)", Core.fmtPHP(d.payables.approved), ((ap || 0) / scale) * 100, { color: Core.C.gold, w: 300 });

    if (Array.isArray(d.accounts) && d.accounts.length) {
      w.addSpacer(); // flexible
      Core.text(w, "ACCOUNTS", { size: 11, color: Core.C.inkFaint, semibold: true });
      w.addSpacer(8);
      const amax = Math.max(1, ...d.accounts.map((a) => Math.abs(Core.val(a.balance) || 0)));
      d.accounts.slice(0, 3).forEach((a, i) => {
        if (i) w.addSpacer(10);
        Core.progressRow(w, a.name, Core.fmtPHP(a.balance), ((Core.val(a.balance) || 0) / amax) * 100, { color: A, w: 300 });
      });
    }
    w.addSpacer(); // flexible trailing
  },
});

// Label left, coloured value right.
function statRow(w, label, value, color) {
  const Core = importModule("NJJ Widget Core");
  const row = w.addStack();
  row.centerAlignContent();
  Core.text(row, label, { size: 12.5, color: Core.C.inkSoft, semibold: true });
  row.addSpacer();
  Core.text(row, value, { size: 15, color, rounded: true });
}
