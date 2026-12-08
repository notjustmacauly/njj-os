// NJJ — Cash Flow (Widget 2)   ·   best size: MEDIUM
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
    const scale = Math.max(ar || 0, ap || 0, 1);

    // ── SMALL: cash + runway pill ───────────────────────────
    if (ctx.fam === "small") {
      Core.hero(w, "Cash position", Core.fmtPHP(cash), { color: A, size: 30, sub: rm != null ? `${rm} mo runway` : "runway —" });
      w.addSpacer(8);
      Core.progressRow(w, "Overdue A/R", Core.fmtPHP(d.receivables.overdue), overdue == null ? 0 : (overdue / Math.max(ar || overdue, 1)) * 100, { color: Core.C.coral, w: 118 });
      return;
    }

    // ── MEDIUM / LARGE: cash + runway ring + A/R vs A/P ─────
    const barW = ctx.fam === "large" ? 300 : 180;

    const top = w.addStack();
    const left = top.addStack();
    left.layoutVertically();
    Core.hero(left, "Cash position", Core.fmtPHPfull(cash), { color: A, size: ctx.fam === "large" ? 32 : 28 });
    left.addSpacer(5);
    const burn = w ? Core.fmtPHP(d.runway.avg_monthly_burn) : "—";
    Core.text(left, `≈ ${burn}/mo burn`, { size: 10.5, color: Core.C.inkSoft, semibold: true });
    top.addSpacer();
    const rimg = top.addImage(Core.ring(runwayPct, { size: 84, fill: A, center: runwayCtr, sub: "mo runway" }));
    rimg.imageSize = new Size(84, 84);

    Core.divider(w, 10);
    // Receivables vs payables as scaled comparison bars.
    Core.progressRow(w, "Receivable (A/R)", Core.fmtPHP(d.receivables.outstanding), ((ar || 0) / scale) * 100, { color: Core.C.teal, w: barW });
    w.addSpacer(7);
    Core.progressRow(w, "Overdue A/R", Core.fmtPHP(d.receivables.overdue), ((overdue || 0) / scale) * 100, { color: Core.C.coral, w: barW });
    w.addSpacer(7);
    Core.progressRow(w, "Payable (A/P)", Core.fmtPHP(d.payables.approved), ((ap || 0) / scale) * 100, { color: Core.C.gold, w: barW });

    if (ctx.fam === "large" && Array.isArray(d.accounts) && d.accounts.length) {
      Core.divider(w, 10);
      Core.text(w, "ACCOUNTS", { size: 9, color: Core.C.inkFaint, semibold: true });
      w.addSpacer(5);
      const amax = Math.max(1, ...d.accounts.map((a) => Math.abs(Core.val(a.balance) || 0)));
      d.accounts.slice(0, 4).forEach((a, i) => {
        if (i) w.addSpacer(6);
        Core.progressRow(w, a.name, Core.fmtPHP(a.balance), ((Core.val(a.balance) || 0) / amax) * 100, { color: A, w: 300 });
      });
    }
  },
});
