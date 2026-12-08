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
    const comp = d.target.completion_pct;
    const compCtr = comp == null ? "—" : `${Math.round(comp)}%`;

    // ── SMALL: cans sold hero + growth + on hand ────────────
    if (ctx.fam === "small") {
      Core.hero(w, "Cans sold · MTD", Core.fmtNum(sold.total), { color: A, size: 32, sub: comp != null ? `${comp}% of target` : "no target" });
      w.addSpacer(9);
      Core.deltaChip(w.addStack(), sold.growth_pct, { label: "vs last mo" });
      w.addSpacer(7);
      const oh = w.addStack();
      oh.centerAlignContent();
      Core.text(oh, "On hand", { size: 12.5, color: Core.C.inkFaint, semibold: true });
      oh.addSpacer();
      Core.text(oh, Core.fmtNum(d.inventory.cans_on_hand), { size: 15, color: Core.C.peri, rounded: true });
      return;
    }

    // hero + target-completion ring (medium & large)
    const top = w.addStack();
    const left = top.addStack();
    left.layoutVertically();
    Core.hero(left, "Cans sold · MTD", Core.fmtNum(sold.total), { color: A, size: ctx.fam === "large" ? 38 : 30 });
    left.addSpacer(5);
    Core.deltaChip(left.addStack(), sold.growth_pct, { label: "vs last mo" });
    top.addSpacer();
    const ringSize = ctx.fam === "large" ? 106 : 80;
    const rimg = top.addImage(Core.ring(comp == null ? 0 : comp, { size: ringSize, lw: ctx.fam === "large" ? 15 : 12, fill: A, center: compCtr, sub: "of target" }));
    rimg.imageSize = new Size(ringSize, ringSize);

    Core.divider(w, ctx.fam === "large" ? 11 : 9);
    const row = w.addStack();
    Core.kpi(row, "Revenue", Core.fmtPHP(d.revenue), { color: Core.C.berry });
    row.addSpacer();
    Core.kpi(row, "Gross profit", Core.fmtPHP(d.gross_profit), { color: Core.C.green });
    row.addSpacer();
    Core.kpi(row, "On hand", Core.fmtNum(d.inventory.cans_on_hand), { color: Core.C.peri });

    // ── LARGE: by-flavour bars, space-filling ───────────────
    if (ctx.fam === "large" && Array.isArray(sold.by_sku) && sold.by_sku.length) {
      w.addSpacer(16); // fixed gap — fill via larger type, not a stretched void
      Core.text(w, "BY FLAVOUR — SOLD · ON HAND", { size: 13.5, color: Core.C.inkFaint, bold: true });
      w.addSpacer(8);
      const smax = Math.max(1, ...sold.by_sku.map((s) => Core.val(s.sold) || 0));
      sold.by_sku.forEach((s, i) => {
        if (i) w.addSpacer(11);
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
