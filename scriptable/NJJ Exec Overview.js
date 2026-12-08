// NJJ — Executive Financial Overview (Widget 1)
// Parameter: "company" | "njj" | "njf" [, "mtd" | "last_month"]
const Core = importModule("NJJ Widget Core");

Core.run({
  endpoint: "overview",
  defaultUnit: "company",
  title: "Executive Overview",
  render(w, d, meta, ctx) {
    Core.header(w, "Executive Overview", ctx.unit.toUpperCase());

    const net = d.net_profit;
    const netColor = Core.val(net) != null && Core.val(net) < 0 ? Core.C.coral : Core.C.ink;
    const marginTxt = Core.val(d.net_margin_pct) != null ? `${Core.val(d.net_margin_pct)}% margin` : "margin —";

    if (ctx.fam === "small") {
      Core.text(w, "Net profit", { size: 10, color: Core.C.inkSoft });
      Core.text(w, Core.fmtPHP(net), { size: 26, color: netColor, bold: true });
      Core.text(w, marginTxt, { size: 10, color: Core.C.inkSoft });
      w.addSpacer(6);
      const row = w.addStack();
      Core.kpi(row, "Revenue", Core.fmtPHP(d.revenue), { growth: d.growth.revenue_pct });
      return;
    }

    // medium + large
    const top = w.addStack();
    const left = top.addStack();
    left.layoutVertically();
    Core.text(left, "Net profit (MTD)", { size: 10, color: Core.C.inkSoft });
    Core.text(left, Core.fmtPHP(net), { size: 28, color: netColor, bold: true });
    Core.text(left, marginTxt, { size: 10, color: Core.C.inkSoft });
    top.addSpacer();
    const rightCol = top.addStack();
    rightCol.layoutVertically();
    Core.text(rightCol, Core.fmtPct(d.growth.net_pct), { size: 13, color: Core.trendColor(d.growth.net_pct), semibold: true });
    Core.text(rightCol, `vs ${d.growth.basis}`, { size: 9, color: Core.C.inkSoft });

    w.addSpacer(10);
    const row = w.addStack();
    Core.kpi(row, "Revenue (collected)", Core.fmtPHP(d.revenue), { color: Core.C.berry, growth: d.growth.revenue_pct });
    row.addSpacer();
    Core.kpi(row, "Expenses", Core.fmtPHP(d.expenses), { color: Core.C.coral, growth: d.growth.expenses_pct });
    row.addSpacer();
    Core.kpi(row, "Margin", marginTxt === "margin —" ? "—" : `${Core.val(d.net_margin_pct)}%`, { color: Core.C.peri });

    if (ctx.fam === "large" && Array.isArray(d.trend) && d.trend.length) {
      w.addSpacer(12);
      Core.text(w, "Revenue — last 6 months", { size: 9, color: Core.C.inkSoft });
      w.addSpacer(4);
      const img = Core.sparkline(d.trend.map((t) => t.revenue), 320, 70, Core.C.berry);
      const i = w.addImage(img);
      i.resizable = true;
      const labels = w.addStack();
      for (let k = 0; k < d.trend.length; k++) {
        Core.text(labels, d.trend[k].month.slice(5), { size: 8, color: Core.C.inkSoft });
        if (k < d.trend.length - 1) labels.addSpacer();
      }
    }
  },
});
