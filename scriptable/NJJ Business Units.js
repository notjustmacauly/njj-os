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
        w.addSpacer(9);
        Core.deltaChip(w.addStack(), njj.growth_pct, { label: "vs last mo" });
        w.addSpacer(7);
        const t = w.addStack();
        t.centerAlignContent();
        Core.text(t, "vs target", { size: 12, color: Core.C.inkFaint, semibold: true });
        t.addSpacer();
        Core.text(t, njj.target_completion_pct != null ? `${njj.target_completion_pct}%` : "—", { size: 14, color: Core.C.peri, rounded: true });
      }
      return;
    }

    const barW = ctx.fam === "large" ? 300 : 300;

    // Revenue share split bar (both sizes).
    const rjj = Core.val(njj && njj.revenue) || 0;
    const rjf = Core.val(njf && njf.revenue) || 0;
    const sum = rjj + rjf;
    if (sum > 0) {
      Core.text(w, "REVENUE SHARE", { size: 11, color: Core.C.inkFaint, semibold: true });
      w.addSpacer(6);
      const split = w.addStack();
      split.cornerRadius = 6;
      const h = 12;
      const wjj = Math.max(3, Math.round((barW * rjj) / sum));
      const sjj = split.addStack();
      sjj.size = new Size(wjj, h);
      sjj.backgroundColor = Core.C.berry;
      const sjf = split.addStack();
      sjf.size = new Size(barW - wjj, h);
      sjf.backgroundColor = Core.C.teal;
      w.addSpacer(6);
      const leg = w.addStack();
      dotLabel(leg, Core.C.berry, `NJJ ${Math.round((rjj / sum) * 100)}%`);
      leg.addSpacer(14);
      dotLabel(leg, Core.C.teal, `NJF ${Math.round((rjf / sum) * 100)}%`);
    }

    // ── MEDIUM: compact two-column summary ──────────────────
    if (ctx.fam === "medium") {
      Core.divider(w, 9);
      const row = w.addStack();
      unitMini(row, njj);
      row.addSpacer();
      const sep = row.addStack();
      sep.size = new Size(1, 46);
      sep.backgroundColor = Core.C.border;
      row.addSpacer();
      unitMini(row, njf);
      return;
    }

    // ── LARGE: full per-unit rows, space-filling ────────────
    units.forEach((u, idx) => {
      Core.divider(w, idx === 0 ? 11 : 10);
      unitRow(w, u, barW);
    });
    w.addSpacer(); // flexible trailing
  },
});

// Compact column for the medium size.
function unitMini(row, u) {
  const Core = importModule("NJJ Widget Core");
  if (!u) return;
  const col = row.addStack();
  col.layoutVertically();
  const t = col.addStack();
  t.centerAlignContent();
  const dot = t.addStack();
  dot.size = new Size(8, 8);
  dot.backgroundColor = UNIT_COLOR[u.unit] || Core.C.berry;
  dot.cornerRadius = 4;
  t.addSpacer(6);
  Core.text(t, u.name, { size: 12, color: Core.C.ink, bold: true });
  col.addSpacer(3);
  Core.text(col, Core.fmtPHP(u.revenue), { size: 24, color: UNIT_COLOR[u.unit] || Core.C.berry, rounded: true, scale: 0.5 });
  col.addSpacer(5);
  Core.deltaChip(col.addStack(), u.growth_pct);
}

// Full per-unit block for the large size.
function unitRow(w, u, barW) {
  const Core = importModule("NJJ Widget Core");
  const titleRow = w.addStack();
  titleRow.centerAlignContent();
  const dot = titleRow.addStack();
  dot.size = new Size(9, 9);
  dot.backgroundColor = UNIT_COLOR[u.unit] || Core.C.berry;
  dot.cornerRadius = 4.5;
  titleRow.addSpacer(7);
  Core.text(titleRow, u.name, { size: 14, color: Core.C.ink, bold: true });
  titleRow.addSpacer();
  Core.deltaChip(titleRow, u.growth_pct);
  w.addSpacer(7);

  const figs = w.addStack();
  figs.bottomAlignContent();
  Core.text(figs, Core.fmtPHP(u.revenue), { size: 27, color: UNIT_COLOR[u.unit] || Core.C.berry, rounded: true, scale: 0.5 });
  figs.addSpacer(12);
  if (Core.val(u.gross_profit) != null) {
    const gp = figs.addStack();
    gp.layoutVertically();
    Core.text(gp, "GROSS", { size: 10, color: Core.C.inkFaint, semibold: true });
    Core.text(gp, Core.fmtPHP(u.gross_profit), { size: 15, color: Core.C.green, rounded: true });
  }

  const comp = u.target_completion_pct;
  if (comp != null || Core.val(u.revenue_target) != null) {
    w.addSpacer(7);
    const tgt = Core.val(u.revenue_target);
    const label = tgt != null ? `Target ${Core.fmtPHP(u.revenue_target)}` : "Target —";
    Core.progressRow(w, label, comp != null ? `${comp}%` : "—", comp == null ? 0 : comp, {
      color: comp != null && comp >= 100 ? Core.C.green : UNIT_COLOR[u.unit] || Core.C.peri,
      w: barW,
    });
  }

  if (u.split) {
    w.addSpacer(6);
    const sp = w.addStack();
    Core.text(sp, `Weekly ${Core.fmtPHP(u.split.weekly)}`, { size: 11, color: Core.C.inkSoft });
    sp.addSpacer();
    Core.text(sp, `Events ${Core.fmtPHP(u.split.events)}`, { size: 11, color: Core.C.inkSoft });
  }
}

function dotLabel(stack, color, label) {
  const Core = importModule("NJJ Widget Core");
  const row = stack.addStack();
  row.centerAlignContent();
  const d = row.addStack();
  d.size = new Size(8, 8);
  d.backgroundColor = color;
  d.cornerRadius = 4;
  row.addSpacer(5);
  Core.text(row, label, { size: 11.5, color: Core.C.inkSoft, semibold: true });
}
