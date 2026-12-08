// NJJ — Executive Financial Overview (Widget 1)   ·   best size: LARGE
// Parameter: "company" | "njj" | "njf" [, "mtd" | "last_month"]
const Core = importModule("NJJ Widget Core");

Core.run({
  endpoint: "overview",
  theme: "overview",
  defaultUnit: "company",
  title: "Executive Overview",
  render(w, d, meta, ctx) {
    const A = ctx.accent;
    Core.header(w, "Executive Overview", A, ctx.unit.toUpperCase());

    const net = d.net_profit;
    const netV = Core.val(net);
    const netColor = netV != null && netV < 0 ? Core.C.coral : Core.C.ink;
    const marginV = Core.val(d.net_margin_pct);
    const marginTxt = marginV != null ? `${marginV}% net margin` : "margin —";

    // ── SMALL: hero net profit + delta ──────────────────────
    if (ctx.fam === "small") {
      Core.hero(w, "Net profit · MTD", Core.fmtPHP(net), { color: netColor, size: 32, sub: marginTxt });
      w.addSpacer(8);
      Core.deltaChip(w.addStack(), d.growth.net_pct, { label: "vs last mo" });
      return;
    }

    // ── MEDIUM: hero + margin ring + revenue/expenses bars ──
    if (ctx.fam === "medium") {
      const top = w.addStack();
      const left = top.addStack();
      left.layoutVertically();
      Core.hero(left, "Net profit · MTD", Core.fmtPHP(net), { color: netColor, size: 32 });
      left.addSpacer(5);
      Core.deltaChip(left.addStack(), d.growth.net_pct, { label: "vs last mo" });
      top.addSpacer();
      const rimg = top.addImage(Core.ring(marginV == null ? 0 : marginV, { size: 86, fill: A, center: marginV == null ? "—" : `${Math.round(marginV)}%`, sub: "margin" }));
      rimg.imageSize = new Size(86, 86);

      Core.divider(w, 9);
      const row = w.addStack();
      bar(row, "Revenue", Core.fmtPHP(d.revenue), Core.val(d.revenue), Core.C.berry, d.growth.revenue_pct);
      row.addSpacer(16);
      bar(row, "Expenses", Core.fmtPHP(d.expenses), Core.val(d.expenses), Core.C.coral, d.growth.expenses_pct);
      return;
    }

    // ── LARGE: hero + full area chart + KPI row ─────────────
    const top = w.addStack();
    const left = top.addStack();
    left.layoutVertically();
    Core.hero(left, "Net profit · MTD", Core.fmtPHPfull(net), { color: netColor, size: 36, sub: marginTxt });
    left.addSpacer(7);
    Core.deltaChip(left.addStack(), d.growth.net_pct, { label: `vs ${d.growth.basis}` });
    top.addSpacer();
    const rimg = top.addImage(Core.ring(marginV == null ? 0 : marginV, { size: 110, lw: 15, fill: A, center: marginV == null ? "—" : `${Math.round(marginV)}%`, sub: "margin" }));
    rimg.imageSize = new Size(110, 110);

    if (Array.isArray(d.trend) && d.trend.length > 1) {
      w.addSpacer(); // flexible — distributes space so there's no mid-widget void
      const cap = w.addStack();
      cap.centerAlignContent();
      Core.text(cap, "REVENUE — LAST 6 MONTHS", { size: 12, color: Core.C.inkFaint, semibold: true });
      cap.addSpacer();
      Core.text(cap, Core.fmtPHP({ value: d.trend[d.trend.length - 1].revenue }), { size: 15, color: Core.C.berry, bold: true });
      w.addSpacer(7);
      const img = w.addImage(Core.areaChart(d.trend.map((t) => t.revenue), 320, 108, Core.C.berry));
      img.resizable = true;
      img.imageSize = new Size(320, 108);
      w.addSpacer(3);
      const labels = w.addStack();
      for (let k = 0; k < d.trend.length; k++) {
        Core.text(labels, mon(d.trend[k].month), { size: 11, color: Core.C.inkFaint });
        if (k < d.trend.length - 1) labels.addSpacer();
      }
    }

    w.addSpacer(); // flexible — balances the chart spacer, pins KPIs to the lower third
    Core.divider(w, 9);
    const row = w.addStack();
    Core.kpi(row, "Revenue", Core.fmtPHP(d.revenue), { color: Core.C.berry, growth: d.growth.revenue_pct });
    row.addSpacer();
    Core.kpi(row, "Expenses", Core.fmtPHP(d.expenses), { color: Core.C.coral, growth: d.growth.expenses_pct });
    row.addSpacer();
    Core.kpi(row, "Margin", marginV == null ? "—" : `${marginV}%`, { color: Core.C.peri });
  },
});

// A labelled figure with a proportional bar beneath (medium layout).
function bar(stack, label, value, raw, color, growth) {
  const Core = importModule("NJJ Widget Core");
  const s = stack.addStack();
  s.layoutVertically();
  Core.text(s, label.toUpperCase(), { size: 11, color: Core.C.inkFaint, semibold: true });
  s.addSpacer(2);
  Core.text(s, value, { size: 20, color, rounded: true, scale: 0.5 });
  s.addSpacer(4);
  Core.deltaChip(s.addStack(), growth);
}

function mon(ym) {
  const m = Number(String(ym).slice(5, 7));
  return ["", "Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"][m] || String(ym).slice(5);
}
