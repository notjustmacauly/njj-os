// NJJ — Pending Payments & Reimbursements (Widget 6)   ·   best size: MEDIUM or LARGE
// Parameter: (unit ignored) [, "mtd" | "last_month"]
const Core = importModule("NJJ Widget Core");

const TYPE_COLOR = { general: Core.C.gold, reimbursement: Core.C.peri };

Core.run({
  endpoint: "payments",
  theme: "payments",
  defaultUnit: "company",
  title: "Pending Payments",
  render(w, d, meta, ctx) {
    const A = ctx.accent;
    Core.header(w, "Pending Payments", A, `${Core.val(d.count) || 0} open`);

    const total = d.total_outstanding;
    const pay = d.payments;
    const rb = d.reimbursements;
    const payTot = Core.val(pay.total) || 0;
    const rbTot = Core.val(rb.total) || 0;
    const sum = payTot + rbTot;
    const oldest = Core.val(d.oldest_days);

    // ── ALL CLEAR ───────────────────────────────────────────
    if ((Core.val(d.count) || 0) === 0) {
      w.addSpacer();
      const row = w.addStack();
      row.addSpacer();
      const col = row.addStack();
      col.layoutVertically();
      col.centerAlignContent();
      Core.text(col, "✓", { size: 38, color: Core.C.green, rounded: true });
      Core.text(col, "Nothing to pay", { size: 14, color: Core.C.green, bold: true });
      row.addSpacer();
      w.addSpacer();
      return;
    }

    // ── SMALL: total outstanding hero + split pill ──────────
    if (ctx.fam === "small") {
      Core.hero(w, "Outstanding", Core.fmtPHP(total), { color: A, size: 30, sub: oldest != null ? `oldest ${oldest}d` : undefined });
      w.addSpacer(7);
      Core.text(w, `${Core.fmtPHP(pay.total)} pay`, { size: 11, color: Core.C.gold, bold: true });
      Core.text(w, `${Core.fmtPHP(rb.total)} reimburse`, { size: 11, color: Core.C.peri, bold: true });
      return;
    }

    // ── MEDIUM / LARGE ──────────────────────────────────────
    const barW = ctx.fam === "large" ? 300 : 182;

    const top = w.addStack();
    const left = top.addStack();
    left.layoutVertically();
    Core.hero(left, "Outstanding", Core.fmtPHPfull(total), { color: A, size: ctx.fam === "large" ? 32 : 28 });
    left.addSpacer(5);
    const meta2 = left.addStack();
    meta2.centerAlignContent();
    Core.text(meta2, `${Core.fmtPHP(d.pending_total)} to approve`, { size: 10.5, color: Core.C.inkSoft, semibold: true });
    top.addSpacer();
    if (oldest != null) {
      const chip = top.addStack();
      chip.setPadding(4, 8, 4, 8);
      chip.backgroundColor = new Color((oldest >= 30 ? Core.C.coral : Core.C.inkSoft).hex, 0.13);
      chip.cornerRadius = 9;
      const cc = chip.addStack();
      cc.layoutVertically();
      cc.centerAlignContent();
      Core.text(cc, `${oldest}d`, { size: 17, color: oldest >= 30 ? Core.C.coral : Core.C.ink, rounded: true });
      Core.text(cc, "oldest", { size: 8.5, color: Core.C.inkFaint, semibold: true });
    }

    // Split share bar: payments vs reimbursements.
    if (sum > 0) {
      Core.divider(w, 9);
      const split = w.addStack();
      split.cornerRadius = 5;
      const h = 10;
      const wp = Math.max(2, Math.round((barW * payTot) / sum));
      const sp = split.addStack();
      sp.size = new Size(wp, h);
      sp.backgroundColor = Core.C.gold;
      const sr = split.addStack();
      sr.size = new Size(barW - wp, h);
      sr.backgroundColor = Core.C.peri;
      w.addSpacer(6);
      const leg = w.addStack();
      legItem(leg, Core.C.gold, "Payments", pay.total, Core.val(pay.count));
      leg.addSpacer();
      legItem(leg, Core.C.peri, "Reimburse", rb.total, Core.val(rb.count));
    }

    // ── LARGE: biggest open items ───────────────────────────
    if (ctx.fam === "large" && Array.isArray(d.items) && d.items.length) {
      Core.divider(w, 10);
      Core.text(w, "BIGGEST OPEN ITEMS", { size: 9, color: Core.C.inkFaint, semibold: true });
      w.addSpacer(6);
      d.items.slice(0, 5).forEach((it, i) => {
        if (i) w.addSpacer(6);
        const row = w.addStack();
        row.centerAlignContent();
        const dot = row.addStack();
        dot.size = new Size(7, 7);
        dot.backgroundColor = TYPE_COLOR[it.type] || Core.C.inkSoft;
        dot.cornerRadius = 3.5;
        row.addSpacer(8);
        Core.text(row, it.label, { size: 11.5, color: Core.C.ink, lines: 1 });
        const age = Core.val(it.age_days);
        if (age != null) {
          row.addSpacer(6);
          Core.text(row, `${age}d`, { size: 9.5, color: age >= 30 ? Core.C.coral : Core.C.inkFaint, semibold: true });
        }
        row.addSpacer();
        Core.text(row, Core.fmtPHP(it.amount), { size: 11.5, color: Core.C.ink, bold: true });
      });
    }
  },
});

function legItem(stack, color, label, amountMetric, count) {
  const Core = importModule("NJJ Widget Core");
  const row = stack.addStack();
  row.centerAlignContent();
  const d = row.addStack();
  d.size = new Size(8, 8);
  d.backgroundColor = color;
  d.cornerRadius = 4;
  row.addSpacer(5);
  const col = row.addStack();
  col.layoutVertically();
  const l = col.addStack();
  Core.text(l, label, { size: 9.5, color: Core.C.inkFaint, semibold: true });
  if (count != null) {
    l.addSpacer(4);
    Core.text(l, `·${count}`, { size: 9.5, color: Core.C.inkFaint });
  }
  Core.text(col, Core.fmtPHP(amountMetric), { size: 13, color, rounded: true });
}
