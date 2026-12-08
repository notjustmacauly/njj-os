// NJJ — Cash Flow (Widget 2)
// Parameter: (unit ignored) [, "mtd" | "last_month"]
const Core = importModule("NJJ Widget Core");

Core.run({
  endpoint: "cashflow",
  defaultUnit: "company",
  title: "Cash Flow",
  render(w, d, meta, ctx) {
    Core.header(w, "Cash Flow");

    if (ctx.fam === "small") {
      Core.text(w, "Cash position", { size: 10, color: Core.C.inkSoft });
      Core.text(w, Core.fmtPHP(d.cash_position), { size: 24, color: Core.C.berry, bold: true });
      const rm = Core.val(d.runway.months);
      Core.text(w, rm != null ? `${rm} mo runway` : "runway —", { size: 10, color: Core.C.inkSoft });
      w.addSpacer(6);
      Core.kpi(w.addStack(), "Overdue A/R", Core.fmtPHP(d.receivables.overdue), { color: Core.C.coral });
      return;
    }

    // Cash position headline
    Core.text(w, "Cash position", { size: 10, color: Core.C.inkSoft });
    Core.text(w, Core.fmtPHPfull(d.cash_position), { size: 26, color: Core.C.berry, bold: true });

    w.addSpacer(10);
    const r1 = w.addStack();
    Core.kpi(r1, "Receivable", Core.fmtPHP(d.receivables.outstanding), { color: Core.C.peri });
    r1.addSpacer();
    Core.kpi(r1, "Overdue A/R", Core.fmtPHP(d.receivables.overdue), { color: Core.C.coral });
    r1.addSpacer();
    Core.kpi(r1, "Payable", Core.fmtPHP(d.payables.approved), { color: Core.C.coral });

    w.addSpacer(8);
    const r2 = w.addStack();
    const rm = Core.val(d.runway.months);
    Core.kpi(r2, "Runway", rm != null ? `${rm} mo` : "—", { color: Core.C.ink });
    r2.addSpacer();
    Core.kpi(r2, "Avg burn/mo", Core.fmtPHP(d.runway.avg_monthly_burn), { color: Core.C.inkSoft });
    r2.addSpacer();
    Core.kpi(r2, "To approve", Core.fmtPHP(d.payables.pending_approval), { color: Core.C.yellow });

    if (ctx.fam === "large" && Array.isArray(d.accounts) && d.accounts.length) {
      w.addSpacer(12);
      Core.text(w, "Accounts", { size: 9, color: Core.C.inkSoft });
      w.addSpacer(3);
      d.accounts.slice(0, 5).forEach((a) => {
        const row = w.addStack();
        row.centerAlignContent();
        Core.text(row, a.name, { size: 11, color: Core.C.ink, lines: 1 });
        row.addSpacer();
        Core.text(row, Core.fmtPHP(a.balance), { size: 11, color: Core.C.ink, semibold: true });
        w.addSpacer(2);
      });
    }
  },
});
