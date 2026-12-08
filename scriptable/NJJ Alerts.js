// NJJ — Management Alerts (Widget 5)   ·   best size: MEDIUM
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

    // ── ALL CLEAR ───────────────────────────────────────────
    if (d.total === 0) {
      w.addSpacer();
      const row = w.addStack();
      row.addSpacer();
      const col = row.addStack();
      col.layoutVertically();
      col.centerAlignContent();
      Core.text(col, "✓", { size: 40, color: Core.C.green, rounded: true });
      Core.text(col, "All clear", { size: 15, color: Core.C.green, bold: true });
      row.addSpacer();
      w.addSpacer();
      if (ctx.fam !== "small") Core.text(w, "No approvals, overdue items or low stock.", { size: 10.5, color: Core.C.inkSoft, lines: 2, scale: 1 });
      return;
    }

    const action = d.by_severity.action || 0;
    const warning = d.by_severity.warning || 0;
    const ringColor = action > 0 ? Core.C.berry : Core.C.coral;

    // ── SMALL: big count ring ───────────────────────────────
    if (ctx.fam === "small") {
      w.addSpacer(2);
      const row = w.addStack();
      row.addSpacer();
      const img = row.addImage(Core.ring(100, { size: 92, fill: ringColor, center: String(d.total), sub: "open" }));
      img.imageSize = new Size(92, 92);
      row.addSpacer();
      w.addSpacer(6);
      Core.text(w, `${action} to action · ${warning} warnings`, { size: 10, color: Core.C.inkSoft, scale: 0.7 });
      return;
    }

    // ── MEDIUM / LARGE: count + list ────────────────────────
    const top = w.addStack();
    top.centerAlignContent();
    const img = top.addImage(Core.ring(100, { size: 70, fill: ringColor, center: String(d.total), sub: "open" }));
    img.imageSize = new Size(70, 70);
    top.addSpacer(12);
    const sevCol = top.addStack();
    sevCol.layoutVertically();
    sevBadge(sevCol, Core.C.berry, action, "to action");
    sevCol.addSpacer(5);
    sevBadge(sevCol, Core.C.coral, warning, "warnings");
    top.addSpacer();

    Core.divider(w, 9);
    const limit = ctx.fam === "large" ? 8 : 4;
    (d.alerts || []).slice(0, limit).forEach((al, i) => {
      if (i) w.addSpacer(ctx.fam === "large" ? 6 : 5);
      const row = w.addStack();
      row.centerAlignContent();
      const dot = row.addStack();
      dot.size = new Size(7, 7);
      dot.backgroundColor = (SEV[al.severity] || SEV.info).color;
      dot.cornerRadius = 3.5;
      row.addSpacer(8);
      Core.text(row, al.label, { size: 11.5, color: Core.C.ink, lines: 1 });
      row.addSpacer();
      if (al.value != null) {
        const pill = row.addStack();
        pill.setPadding(1, 7, 1, 7);
        pill.backgroundColor = new Color((SEV[al.severity] || SEV.info).color.hex, 0.13);
        pill.cornerRadius = 7;
        Core.text(pill, String(al.value), { size: 10.5, color: (SEV[al.severity] || SEV.info).color, bold: true });
      }
    });

    const shown = Math.min(limit, (d.alerts || []).length);
    if ((d.alerts || []).length > shown) {
      w.addSpacer(5);
      Core.text(w, `+${d.alerts.length - shown} more`, { size: 9.5, color: Core.C.inkFaint, semibold: true });
    }
  },
});

function sevBadge(stack, color, n, label) {
  const Core = importModule("NJJ Widget Core");
  const row = stack.addStack();
  row.centerAlignContent();
  Core.text(row, String(n), { size: 20, color, rounded: true });
  row.addSpacer(5);
  Core.text(row, label, { size: 10, color: Core.C.inkSoft, semibold: true });
}
