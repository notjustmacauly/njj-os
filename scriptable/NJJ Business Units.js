// NJJ — Business Unit Performance (Widget 3)
// Parameter: (unit ignored — shows NJJ + NJF) [, "mtd" | "last_month"]
const Core = importModule("NJJ Widget Core");

Core.run({
  endpoint: "business-units",
  defaultUnit: "company",
  title: "Business Units",
  render(w, d, meta, ctx) {
    Core.header(w, "Business Units");
    const units = d.units || [];

    function unitRow(u, big) {
      const card = w.addStack();
      card.layoutVertically();
      const titleRow = card.addStack();
      titleRow.centerAlignContent();
      Core.text(titleRow, u.name, { size: big ? 13 : 12, color: Core.C.ink, semibold: true });
      titleRow.addSpacer();
      Core.text(titleRow, Core.fmtPct(u.growth_pct), { size: 11, color: Core.trendColor(u.growth_pct) });
      card.addSpacer(3);
      const row = card.addStack();
      Core.kpi(row, "Revenue", Core.fmtPHP(u.revenue), { color: Core.C.berry, size: big ? 17 : 15 });
      row.addSpacer();
      Core.kpi(row, "Gross profit", u.gross_profit ? Core.fmtPHP(u.gross_profit) : "—", {
        color: Core.C.green,
        size: big ? 17 : 15,
      });
      row.addSpacer();
      const comp = u.target_completion_pct;
      Core.kpi(row, "vs target", comp != null ? `${comp}%` : "—", {
        color: comp != null && comp >= 100 ? Core.C.green : Core.C.peri,
        size: big ? 17 : 15,
      });
    }

    if (ctx.fam === "small") {
      // Small: just NJJ revenue + growth.
      const njj = units.find((u) => u.unit === "njj");
      if (njj) {
        Core.text(w, njj.name, { size: 11, color: Core.C.inkSoft });
        Core.text(w, Core.fmtPHP(njj.revenue), { size: 24, color: Core.C.berry, bold: true });
        Core.text(w, Core.fmtPct(njj.growth_pct), { size: 11, color: Core.trendColor(njj.growth_pct) });
      }
      return;
    }

    units.forEach((u, idx) => {
      unitRow(u, ctx.fam === "large");
      if (idx < units.length - 1) {
        w.addSpacer(8);
        const line = w.addStack();
        line.size = new Size(0, 1);
        line.backgroundColor = Core.C.border;
        w.addSpacer(8);
      }
    });
  },
});
