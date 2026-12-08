// NJJ — NotJustJuice Performance (Widget 4)   ·   best size: LARGE
// Parameter: (unit fixed njj) [, "mtd" | "last_month"]
const Core = importModule("NJJ Widget Core");

const SKU_SHORT = { PCL: "Pineapple·Coconut·Lime", ACG: "Apple·Carrot·Ginger", WPM: "Watermelon·Passion·Mint" };

Core.run({
  endpoint: "njj",
  theme: "njj",
  defaultUnit: "njj",
  title: "NotJustJuice",
  render(w, d, meta, ctx) {
    const A = ctx.accent;
    Core.header(w, "NotJustJuice", A, "cans");

    const sold = d.units_sold;
    const soldTotal = Core.val(sold.total);
    const comp = d.target.completion_pct;
    const compCtr = comp == null ? "—" : `${Math.round(comp)}%`;

    // ── SMALL: cans sold hero + small ring ──────────────────
    if (ctx.fam === "small") {
      Core.hero(w, "Cans sold · MTD", Core.fmtNum(sold.total), { color: A, size: 32, sub: comp != null ? `${comp}% of target` : "no target" });
      w.addSpacer(8);
      Core.deltaChip(w.addStack(), sold.growth_pct, { label: "vs last mo" });
      w.addSpacer(6);
      const oh = w.addStack();
      Core.text(oh, "On hand  ", { size: 11, color: Core.C.inkFaint, semibold: true });
      Core.text(oh, Core.fmtNum(d.inventory.cans_on_hand), { size: 13, color: Core.C.peri, bold: true });
      return;
    }

    // ── MEDIUM / LARGE ──────────────────────────────────────
    const top = w.addStack();
    const left = top.addStack();
    left.layoutVertically();
    Core.hero(left, "Cans sold · MTD", Core.fmtNum(sold.total), { color: A, size: ctx.fam === "large" ? 34 : 30 });
    left.addSpacer(5);
    Core.deltaChip(left.addStack(), sold.growth_pct, { label: "vs last mo" });
    top.addSpacer();
    const ringSize = ctx.fam === "large" ? 96 : 84;
    const rimg = top.addImage(Core.ring(comp == null ? 0 : comp, { size: ringSize, fill: A, center: compCtr, sub: "of target" }));
    rimg.imageSize = new Size(ringSize, ringSize);

    Core.divider(w, 9);
    const row = w.addStack();
    Core.kpi(row, "Revenue", Core.fmtPHP(d.revenue), { color: Core.C.berry });
    row.addSpacer();
    Core.kpi(row, "Gross profit", Core.fmtPHP(d.gross_profit), { color: Core.C.green });
    row.addSpacer();
    Core.kpi(row, "On hand", Core.fmtNum(d.inventory.cans_on_hand), { color: Core.C.peri });

    if (ctx.fam === "large" && Array.isArray(sold.by_sku) && sold.by_sku.length) {
      Core.divider(w, 10);
      Core.text(w, "BY FLAVOUR — SOLD · ON HAND", { size: 9, color: Core.C.inkFaint, semibold: true });
      w.addSpacer(6);
      const smax = Math.max(1, ...sold.by_sku.map((s) => Core.val(s.sold) || 0));
      sold.by_sku.forEach((s, i) => {
        if (i) w.addSpacer(7);
        const soldN = Core.val(s.sold);
        Core.progressRow(
          w,
          SKU_SHORT[s.sku] || s.sku,
          `${Core.fmtNum(s.sold)} · ${Core.fmtNum(s.on_hand)}`,
          ((soldN || 0) / smax) * 100,
          { color: Core.C.berry, w: 300 },
        );
      });
    }
  },
});
