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
      Core.text(col, "✓", { size: 48, color: Core.C.green, rounded: true });
      Core.text(col, "Nothing to pay", { size: 16, color: Core.C.green, bold: true });
      row.addSpacer();
      w.addSpacer();
      return;
    }

    // ── SMALL: outstanding hero + split ─────────────────────
    if (ctx.fam === "small") {
      Core.hero(w, "Outstanding", Core.fmtPHP(total), { color: A, size: 30, sub: oldest != null ? `oldest ${oldest}d` : undefined });
      w.addSpacer(10);
      statRow(w, "Payments", Core.fmtPHP(pay.total), Core.C.gold);
      w.addSpacer(5);
      statRow(w, "Reimburse", Core.fmtPHP(rb.total), Core.C.peri);
      return;
    }

    // hero + oldest-age chip (medium & large)
    const top = w.addStack();
    const left = top.addStack();
    left.layoutVertically();
    Core.hero(left, "Outstanding", Core.fmtPHPfull(total), { color: A, size: ctx.fam === "large" ? 36 : 28 });
    left.addSpacer(4);
    Core.text(left, `${Core.fmtPHP(d.pending_total)} to approve`, { size: 12, color: Core.C.inkSoft, semibold: true });
    top.addSpacer();
    if (oldest != null) {
      const chip = top.addStack();
      chip.setPadding(6, 10, 6, 10);
      chip.backgroundColor = new Color((oldest >= 30 ? Core.C.coral : Core.C.inkSoft).hex, 0.13);
      chip.cornerRadius = 11;
      const cc = chip.addStack();
      cc.layoutVertically();
      cc.centerAlignContent();
      Core.text(cc, `${oldest}d`, { size: 22, color: oldest >= 30 ? Core.C.coral : Core.C.ink, rounded: true });
      Core.text(cc, "oldest", { size: 10, color: Core.C.inkFaint, semibold: true });
    }

    // Split share bar: payments vs reimbursements.
    if (sum > 0) {
      Core.divider(w, 10);
      const barW = 300;
      const split = w.addStack();
      split.cornerRadius = 6;
      const h = 12;
      const wp = Math.max(3, Math.round((barW * payTot) / sum));
      const sp = split.addStack();
      sp.size = new Size(wp, h);
      sp.backgroundColor = Core.C.gold;
      const sr = split.addStack();
      sr.size = new Size(barW - wp, h);
      sr.backgroundColor = Core.C.peri;
      w.addSpacer(8);
      const leg = w.addStack();
      legItem(leg, Core.C.gold, "Payments", pay.total, Core.val(pay.count));
      leg.addSpacer();
      legItem(leg, Core.C.peri, "Reimburse", rb.total, Core.val(rb.count));
    }

    // ── LARGE: biggest open items, space-filling ────────────
    if (ctx.fam === "large" && Array.isArray(d.items) && d.items.length) {
      w.addSpacer(16); // fixed gap — fill via larger type, not a stretched void
      Core.text(w, "BIGGEST OPEN ITEMS", { size: 13.5, color: Core.C.inkFaint, bold: true });
      w.addSpacer(8);
      d.items.slice(0, 5).forEach((it, i) => {
        if (i) w.addSpacer(11);
        const row = w.addStack();
        row.centerAlignContent();
        const dot = row.addStack();
        dot.size = new Size(9, 9);
        dot.backgroundColor = TYPE_COLOR[it.type] || Core.C.inkSoft;
        dot.cornerRadius = 4.5;
        row.addSpacer(9);
        Core.text(row, it.label, { size: 15, color: Core.C.ink, semibold: true, lines: 1 });
        const age = Core.val(it.age_days);
        if (age != null) {
          row.addSpacer(7);
          Core.text(row, `${age}d`, { size: 11, color: age >= 30 ? Core.C.coral : Core.C.inkFaint, semibold: true });
        }
        row.addSpacer();
        Core.text(row, Core.fmtPHP(it.amount), { size: 15, color: Core.C.ink, rounded: true });
      });
    }
  },
});

// Label left, coloured value right (small size).
function statRow(w, label, value, color) {
  const Core = importModule("NJJ Widget Core");
  const row = w.addStack();
  row.centerAlignContent();
  Core.text(row, label, { size: 12.5, color: Core.C.inkSoft, semibold: true });
  row.addSpacer();
  Core.text(row, value, { size: 15, color, rounded: true });
}

function legItem(stack, color, label, amountMetric, count) {
  const Core = importModule("NJJ Widget Core");
  const row = stack.addStack();
  row.centerAlignContent();
  const d = row.addStack();
  d.size = new Size(9, 9);
  d.backgroundColor = color;
  d.cornerRadius = 4.5;
  row.addSpacer(6);
  const col = row.addStack();
  col.layoutVertically();
  const l = col.addStack();
  Core.text(l, label, { size: 11, color: Core.C.inkFaint, semibold: true });
  if (count != null) {
    l.addSpacer(4);
    Core.text(l, `·${count}`, { size: 11, color: Core.C.inkFaint });
  }
  Core.text(col, Core.fmtPHP(amountMetric), { size: 15, color, rounded: true });
}
