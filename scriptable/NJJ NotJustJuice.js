// NJJ — NotJustJuice Performance (Widget 4)
// Parameter: (unit fixed njj) [, "mtd" | "last_month"]
const Core = importModule("NJJ Widget Core");

Core.run({
  endpoint: "njj",
  defaultUnit: "njj",
  title: "NotJustJuice",
  render(w, d, meta, ctx) {
    Core.header(w, "NotJustJuice");

    const sold = d.units_sold;
    const comp = d.target.completion_pct;

    if (ctx.fam === "small") {
      Core.text(w, "Cans sold (MTD)", { size: 10, color: Core.C.inkSoft });
      Core.text(w, Core.fmtNum(sold.total), { size: 26, color: Core.C.berry, bold: true });
      Core.text(w, comp != null ? `${comp}% of target` : "no target set", { size: 10, color: Core.C.inkSoft });
      w.addSpacer(6);
      Core.kpi(w.addStack(), "On hand", Core.fmtNum(d.inventory.cans_on_hand), { color: Core.C.ink });
      return;
    }

    const top = w.addStack();
    const left = top.addStack();
    left.layoutVertically();
    Core.text(left, "Cans sold (MTD)", { size: 10, color: Core.C.inkSoft });
    Core.text(left, Core.fmtNum(sold.total), { size: 28, color: Core.C.berry, bold: true });
    Core.text(left, Core.fmtPct(sold.growth_pct) + "  ·  " + (comp != null ? `${comp}% of target` : "no target"), {
      size: 10,
      color: Core.C.inkSoft,
    });
    top.addSpacer();
    const r = top.addStack();
    Core.kpi(r, "On hand", Core.fmtNum(d.inventory.cans_on_hand), { color: Core.C.ink });

    w.addSpacer(10);
    const row = w.addStack();
    Core.kpi(row, "Revenue", Core.fmtPHP(d.revenue), { color: Core.C.berry });
    row.addSpacer();
    Core.kpi(row, "Gross profit", Core.fmtPHP(d.gross_profit), { color: Core.C.green });
    row.addSpacer();
    Core.kpi(row, "Target", Core.val(d.target.units_target) != null ? Core.fmtNum(d.target.units_target) : "—", {
      color: Core.C.peri,
    });

    if (ctx.fam === "large" && Array.isArray(sold.by_sku)) {
      w.addSpacer(12);
      Core.text(w, "By flavour — sold / on hand", { size: 9, color: Core.C.inkSoft });
      w.addSpacer(3);
      sold.by_sku.forEach((s) => {
        const rw = w.addStack();
        rw.centerAlignContent();
        Core.text(rw, s.sku, { size: 11, color: Core.C.ink, semibold: true });
        rw.addSpacer(6);
        Core.text(rw, s.name, { size: 10, color: Core.C.inkSoft, lines: 1 });
        rw.addSpacer();
        Core.text(rw, `${Core.fmtNum(s.sold)} / ${Core.fmtNum(s.on_hand)}`, { size: 11, color: Core.C.ink });
        w.addSpacer(2);
      });
    }
  },
});
