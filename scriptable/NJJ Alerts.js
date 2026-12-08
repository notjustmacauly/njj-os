// NJJ — Management Alerts (Widget 5)   ·   best size: SMALL or MEDIUM
// Parameter: (unit ignored) [, "mtd" | "last_month"]
const Core = importModule("NJJ Widget Core");

const SEV = {
  action: { color: Core.C.berry, label: "to action" },
  warning: { color: Core.C.coral, label: "warnings" },
  info: { color: Core.C.inkSoft, label: "info" },
};

Core.run({
  endpoint: "alerts",
  theme: "alerts",
  defaultUnit: "company",
  title: "Management Alerts",
  render(w, d, meta, ctx) {
    const A = ctx.accent;
    Core.header(w, "Alerts", A, `${d.total} open`);

    const action = d.by_severity.action || 0;
    const warning = d.by_severity.warning || 0;
    const ringColor = action > 0 ? Core.C.berry : Core.C.coral;

    // ── ALL CLEAR ───────────────────────────────────────────
    if (d.total === 0) {
      w.addSpacer();
      const row = w.addStack();
      row.addSpacer();
      const col = row.addStack();
      col.layoutVertically();
      col.centerAlignContent();
      Core.text(col, "✓", { size: 52, color: Core.C.green, rounded: true });
      Core.text(col, "All clear", { size: 18, color: Core.C.green, bold: true });
      row.addSpacer();
      w.addSpacer();
      return;
    }

    // ── SMALL: big count ring + readable breakdown ──────────
    if (ctx.fam === "small") {
      w.addSpacer();
      const row = w.addStack();
      row.addSpacer();
      const img = row.addImage(Core.ring(100, { size: 104, lw: 14, fill: ringColor, center: String(d.total), sub: "open" }));
      img.imageSize = new Size(104, 104);
      row.addSpacer();
      w.addSpacer(10);
      statLine(w, Core.C.berry, action, "to action", 14);
      w.addSpacer(4);
      statLine(w, Core.C.coral, warning, "warnings", 14);
      w.addSpacer();
      return;
    }

    // ── MEDIUM / LARGE: ring + badges + list, centred ───────
    const big = ctx.fam === "large";
    w.addSpacer(); // flexible — centres the content block, kills bottom void

    const top = w.addStack();
    top.centerAlignContent();
    const ringSize = big ? 104 : 86;
    const img = top.addImage(Core.ring(100, { size: ringSize, lw: 14, fill: ringColor, center: String(d.total), sub: "open" }));
    img.imageSize = new Size(ringSize, ringSize);
    top.addSpacer(18);
    const sevCol = top.addStack();
    sevCol.layoutVertically();
    sevBadge(sevCol, Core.C.berry, action, "to action", big);
    sevCol.addSpacer(big ? 12 : 9);
    sevBadge(sevCol, Core.C.coral, warning, "warnings", big);
    top.addSpacer();

    Core.divider(w, big ? 13 : 11);

    const limit = big ? 6 : 3;
    (d.alerts || []).slice(0, limit).forEach((al, i) => {
      if (i) w.addSpacer(big ? 13 : 11);
      const row = w.addStack();
      row.centerAlignContent();
      const dot = row.addStack();
      dot.size = new Size(9, 9);
      dot.backgroundColor = (SEV[al.severity] || SEV.info).color;
      dot.cornerRadius = 4.5;
      row.addSpacer(10);
      Core.text(row, al.label, { size: big ? 16 : 15, color: Core.C.ink, semibold: true, lines: 1 });
      row.addSpacer();
      if (al.value != null) {
        const pill = row.addStack();
        pill.setPadding(3, 9, 3, 9);
        pill.backgroundColor = new Color((SEV[al.severity] || SEV.info).color.hex, 0.14);
        pill.cornerRadius = 9;
        Core.text(pill, String(al.value), { size: big ? 14 : 13, color: (SEV[al.severity] || SEV.info).color, bold: true });
      }
    });

    const shown = Math.min(limit, (d.alerts || []).length);
    if ((d.alerts || []).length > shown) {
      w.addSpacer(big ? 9 : 7);
      Core.text(w, `+${d.alerts.length - shown} more`, { size: 12, color: Core.C.inkFaint, semibold: true });
    }

    w.addSpacer(); // flexible — balances the top spacer
  },
});

// Big severity count: number + label (medium/large hero area).
function sevBadge(stack, color, n, label, big) {
  const Core = importModule("NJJ Widget Core");
  const row = stack.addStack();
  row.centerAlignContent();
  Core.text(row, String(n), { size: big ? 34 : 28, color, rounded: true });
  row.addSpacer(7);
  Core.text(row, label, { size: big ? 15 : 13, color: Core.C.inkSoft, semibold: true });
}

// Compact stat line for the small size.
function statLine(stack, color, n, label, size) {
  const Core = importModule("NJJ Widget Core");
  const row = stack.addStack();
  row.centerAlignContent();
  const dot = row.addStack();
  dot.size = new Size(9, 9);
  dot.backgroundColor = color;
  dot.cornerRadius = 4.5;
  row.addSpacer(7);
  Core.text(row, String(n), { size: size + 2, color, rounded: true });
  row.addSpacer(5);
  Core.text(row, label, { size, color: Core.C.inkSoft, semibold: true });
}
