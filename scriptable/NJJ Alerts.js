// NJJ — Management Alerts (Widget 6)
// Parameter: (unit ignored) [, "mtd" | "last_month"]
const Core = importModule("NJJ Widget Core");

const SEV_COLOR = { action: Core.C.berry, warning: Core.C.coral, info: Core.C.inkSoft };

Core.run({
  endpoint: "alerts",
  defaultUnit: "company",
  title: "Management Alerts",
  render(w, d, meta, ctx) {
    const head = Core.header(w, "Alerts", `${d.total} open`);

    if (d.total === 0) {
      Core.text(w, "All clear 🎉", { size: 16, color: Core.C.green, bold: true });
      Core.text(w, "No approvals, overdue items or low stock.", { size: 11, color: Core.C.inkSoft, lines: 2, scale: 1 });
      return;
    }

    if (ctx.fam === "small") {
      const a = d.by_severity.action || 0;
      const wn = d.by_severity.warning || 0;
      Core.text(w, String(d.total), { size: 30, color: Core.C.coral, bold: true });
      Core.text(w, "items need attention", { size: 10, color: Core.C.inkSoft });
      w.addSpacer(4);
      Core.text(w, `${a} to action · ${wn} warnings`, { size: 10, color: Core.C.inkSoft });
      return;
    }

    const limit = ctx.fam === "large" ? 9 : 4;
    (d.alerts || []).slice(0, limit).forEach((al) => {
      const row = w.addStack();
      row.centerAlignContent();
      const dot = row.addStack();
      dot.size = new Size(7, 7);
      dot.backgroundColor = SEV_COLOR[al.severity] || Core.C.inkSoft;
      dot.cornerRadius = 3.5;
      row.addSpacer(7);
      Core.text(row, al.label, { size: 11, color: Core.C.ink, lines: 1 });
      row.addSpacer();
      if (al.value != null) Core.text(row, String(al.value), { size: 11, color: Core.C.ink, semibold: true });
      w.addSpacer(ctx.fam === "large" ? 5 : 4);
    });

    const shown = Math.min(limit, (d.alerts || []).length);
    if ((d.alerts || []).length > shown) {
      Core.text(w, `+${d.alerts.length - shown} more`, { size: 9, color: Core.C.inkSoft, op: 0.8 });
    }
  },
});
