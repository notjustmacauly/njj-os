// NJJ — Business Unit Performance (Widget 3)   ·   best size: MEDIUM or LARGE
// Parameter: (unit ignored — shows NJJ + NJF) [, "mtd" | "last_month"]
const Core = importModule("NJJ Widget Core");

const UNIT_COLOR = { njj: Core.C.berry, njf: Core.C.teal };

Core.run({
  endpoint: "business-units",
  theme: "units",
  defaultUnit: "company",
  title: "Business Units",
  render(w, d, meta, ctx) {
    const A = ctx.accent;
    Core.header(w, "Business Units", A);
    const units = d.units || [];
    const njj = units.find((u) => u.unit === "njj");
    const njf = units.find((u) => u.unit === "njf");

    // ── SMALL: NJJ revenue hero + growth ────────────────────
    if (ctx.fam === "small") {
      if (njj) {
        Core.hero(w, njj.name, Core.fmtPHP(njj.revenue), { color: Core.C.berry, size: 30 });
        w.addSpacer(8);
        Core.deltaChip(w.addStack(), njj.growth_pct, { label: "vs last mo" });
      }
      return;
    }

    const barW = ctx.fam === "large" ? 300 : 182;

    // Revenue share split bar (NJJ vs NJF).
    const rjj = Core.val(njj && njj.revenue) || 0;
    const rjf = Core.val(njf && njf.revenue) || 0;
    const sum = rjj + rjf;
    if (sum > 0) {
      Core.text(w, "REVENUE SHARE", { size: 9, color: Core.C.inkFaint, semibold: true });
      w.addSpacer(5);
      const split = w.addStack();
      split.cornerRadius = 5;
      const h = 10;
      const wjj = Math.max(2, Math.round((barW * rjj) / sum));
      const sjj = split.addStack();
      sjj.size = new Size(wjj, h);
      sjj.backgroundColor = Core.C.berry;
      const sjf = split.addStack();
      sjf.size = new Size(barW - wjj, h);
      sjf.backgroundColor = Core.C.teal;
      w.addSpacer(5);
      const leg = w.addStack();
      dotLabel(leg, Core.C.berry, `NJJ ${Math.round((rjj / sum) * 100)}%`);
      leg.addSpacer(12);
      dotLabel(leg, Core.C.teal, `NJF ${Math.round((rjf / sum) * 100)}%`);
      Core.divider(w, 9);
    }

    units.forEach((u, idx) => {
      if (idx) Core.divider(w, 9);
      unitRow(w, u, ctx.fam === "large", barW);
    });
  },
});

function unitRow(w, u, big, barW) {
  const Core = importModule("NJJ Widget Core");
  const titleRow = w.addStack();
  titleRow.centerAlignContent();
  const dot = titleRow.addStack();
  dot.size = new Size(8, 8);
  dot.backgroundColor = UNIT_COLOR[u.unit] || Core.C.berry;
  dot.cornerRadius = 4;
  titleRow.addSpacer(6);
  Core.text(titleRow, u.name, { size: 12.5, color: Core.C.ink, bold: true });
  titleRow.addSpacer();
  Core.deltaChip(titleRow, u.growth_pct);
  w.addSpacer(6);

  const figs = w.addStack();
  Core.text(figs, Core.fmtPHP(u.revenue), { size: big ? 24 : 20, color: UNIT_COLOR[u.unit] || Core.C.berry, rounded: true, scale: 0.5 });
  figs.addSpacer(10);
  if (Core.val(u.gross_profit) != null) {
    const gp = figs.addStack();
    gp.layoutVertically();
    gp.bottomAlignContent();
    Core.text(gp, "GROSS", { size: 8, color: Core.C.inkFaint, semibold: true });
    Core.text(gp, Core.fmtPHP(u.gross_profit), { size: 13, color: Core.C.green, semibold: true });
  }

  const comp = u.target_completion_pct;
  if (comp != null || Core.val(u.revenue_target) != null) {
    w.addSpacer(6);
    const tgt = Core.val(u.revenue_target);
    const label = tgt != null ? `Target ${Core.fmtPHP(u.revenue_target)}` : "Target —";
    Core.progressRow(
      w,
      label,
      comp != null ? `${comp}%` : "—",
      comp == null ? 0 : comp,
      { color: comp != null && comp >= 100 ? Core.C.green : UNIT_COLOR[u.unit] || Core.C.peri, w: barW },
    );
  }

  if (big && u.split) {
    w.addSpacer(6);
    const sp = w.addStack();
    Core.text(sp, `Weekly ${Core.fmtPHP(u.split.weekly)}`, { size: 10, color: Core.C.inkSoft });
    sp.addSpacer();
    Core.text(sp, `Events ${Core.fmtPHP(u.split.events)}`, { size: 10, color: Core.C.inkSoft });
  }
}

function dotLabel(stack, color, label) {
  const Core = importModule("NJJ Widget Core");
  const row = stack.addStack();
  row.centerAlignContent();
  const d = row.addStack();
  d.size = new Size(7, 7);
  d.backgroundColor = color;
  d.cornerRadius = 3.5;
  row.addSpacer(4);
  Core.text(row, label, { size: 9.5, color: Core.C.inkSoft, semibold: true });
}
