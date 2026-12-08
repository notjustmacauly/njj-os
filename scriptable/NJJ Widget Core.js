// ============================================================
// NJJ Widget Core — shared design + data engine for the CEO widgets
// ============================================================
// Import from each widget script with:  const Core = importModule("NJJ Widget Core")
//
// This module owns EVERYTHING shared so the widgets stay one visual system and
// the eventual SwiftUI/WidgetKit port has a single contract to mirror:
//   * Secure config (iOS Keychain): API base URL + widget token.
//   * Authenticated, read-only fetch of the widget endpoints.
//   * A real chart toolkit drawn with DrawContext — ring gauges, area/line
//     charts, bar charts — plus native progress bars, delta chips and hero
//     numbers, so widgets show shape, not just digits.
//   * null-safe formatting — missing data renders "—", never a fake 0.
//   * Per-family layout harness, last-refresh stamp, deep-link on tap.
//
// Config per placed widget: set the widget's Parameter to "unit[,period]",
//   njj  ·  njf  ·  company   (+ optional  ,mtd  or  ,last_month)
// ============================================================

const STORE_BASE = "njj_widget_base";
const STORE_TOKEN = "njj_widget_token";
const DEFAULT_BASE = "https://njj-os.netlify.app/api/widgets/v1";

// ── Palette (matches the web app) ────────────────────────────
const C = {
  ink: new Color("#1A1A2E"),
  inkSoft: new Color("#6B6B7B"),
  inkFaint: new Color("#9A9AA8"),
  berry: new Color("#A62655"),
  berryDk: new Color("#7E1B41"),
  coral: new Color("#E0563F"),
  green: new Color("#1F9254"),
  peri: new Color("#6D54C9"),
  teal: new Color("#2A9D8F"),
  gold: new Color("#D99A20"),
  cream: new Color("#FBF6EE"),
  creamDk: new Color("#EFE6D8"),
  border: new Color("#E7DECF"),
  white: new Color("#FFFFFF"),
  ink05: new Color("#1A1A2E", 0.05),
};

// Per-widget accent theme — a hero colour + a gradient wash for the card.
const THEMES = {
  overview: { accent: C.berry, g0: "#FFFFFF", g1: "#FBEFF2" },
  cashflow: { accent: C.peri, g0: "#FFFFFF", g1: "#F0EDFB" },
  units: { accent: C.teal, g0: "#FFFFFF", g1: "#E9F6F3" },
  njj: { accent: C.berry, g0: "#FFFFFF", g1: "#FBEEF0" },
  tasks: { accent: C.teal, g0: "#FFFFFF", g1: "#E9F6F3" },
  payments: { accent: C.gold, g0: "#FFFFFF", g1: "#FBF3E2" },
};

// ── Config / credentials ─────────────────────────────────────
function getConfig() {
  if (!Keychain.contains(STORE_BASE) || !Keychain.contains(STORE_TOKEN)) return null;
  const base = Keychain.get(STORE_BASE).replace(/\/+$/, "");
  const token = Keychain.get(STORE_TOKEN);
  const appBase = base.replace(/\/api\/widgets\/v1$/, "");
  return { base, token, appBase };
}
function setConfig(base, token) {
  Keychain.set(STORE_BASE, String(base).trim().replace(/\/+$/, ""));
  Keychain.set(STORE_TOKEN, String(token).trim());
}
async function promptSetup() {
  const existing = getConfig();
  const a = new Alert();
  a.title = "NJJ Widgets setup";
  a.message = "Paste the API base URL and widget token from the OS → Settings → iPhone widgets page.";
  a.addTextField("API base URL", (existing && existing.base) || DEFAULT_BASE);
  a.addSecureTextField("Widget token", "");
  a.addAction("Save");
  a.addCancelAction("Cancel");
  const i = await a.present();
  if (i === -1) return false;
  const base = a.textFieldValue(0);
  const token = a.textFieldValue(1);
  if (!base || !token) return false;
  setConfig(base, token);
  return true;
}

// ── Fetch ────────────────────────────────────────────────────
async function api(cfg, endpoint, unit, period) {
  const url = `${cfg.base}/${endpoint}?unit=${encodeURIComponent(unit)}&period=${encodeURIComponent(period)}`;
  const r = new Request(url);
  r.method = "GET";
  r.headers = { Authorization: `Bearer ${cfg.token}`, Accept: "application/json" };
  r.timeoutInterval = 20;
  return await r.loadJSON();
}

// ── Params ───────────────────────────────────────────────────
function parseParams(def) {
  let unit = def || "company";
  let period = "mtd";
  const p = (typeof args !== "undefined" && args.widgetParameter ? String(args.widgetParameter) : "").trim();
  if (p) {
    const parts = p.split(",").map((s) => s.trim().toLowerCase());
    if (parts[0]) unit = parts[0];
    if (parts[1]) period = parts[1];
  }
  return { unit, period };
}
function family() {
  return (typeof config !== "undefined" && config.widgetFamily) || "medium";
}

// ── Formatting (null-safe) ───────────────────────────────────
function val(m) {
  return m && typeof m === "object" && "value" in m ? m.value : m;
}
function fmtPHP(m) {
  let v = val(m);
  if (v == null || isNaN(v)) return "—";
  const neg = v < 0;
  v = Math.abs(Number(v));
  let s;
  if (v >= 1e6) s = "₱" + (v / 1e6).toFixed(v >= 1e7 ? 0 : 1) + "M";
  else if (v >= 1e3) s = "₱" + (v / 1e3).toFixed(v >= 1e4 ? 0 : 1) + "k";
  else s = "₱" + Math.round(v);
  return neg ? "-" + s : s;
}
function fmtPHPfull(m) {
  const v = val(m);
  if (v == null || isNaN(v)) return "—";
  const neg = v < 0;
  const s = "₱" + Math.round(Math.abs(Number(v))).toLocaleString("en-US");
  return neg ? "-" + s : s;
}
function fmtNum(m) {
  const v = val(m);
  if (v == null || isNaN(v)) return "—";
  if (Math.abs(v) >= 1e4) return (v / 1e3).toFixed(1) + "k";
  return String(Math.round(Number(v)));
}
function pctText(v) {
  if (v == null || isNaN(v)) return "—";
  return `${Math.abs(v)}%`;
}
function trendColor(v) {
  if (v == null) return C.inkSoft;
  return v > 0 ? C.green : v < 0 ? C.coral : C.inkSoft;
}
function clampPct(v) {
  if (v == null || isNaN(v)) return 0;
  return Math.max(0, Math.min(100, Number(v)));
}

// ── Fonts ────────────────────────────────────────────────────
function roundedBold(size) {
  try {
    return Font.boldRoundedSystemFont(size);
  } catch (e) {
    return Font.boldSystemFont(size);
  }
}
function roundedHeavy(size) {
  try {
    return Font.heavyRoundedSystemFont(size);
  } catch (e) {
    return Font.heavySystemFont(size);
  }
}

// ── Text primitive ───────────────────────────────────────────
function text(stack, s, opt = {}) {
  const { size = 12, color = C.ink, bold = false, semibold = false, heavy = false, rounded = false, op = 1, lines = 1, scale = 0.6 } = opt;
  const t = stack.addText(String(s));
  if (rounded) t.font = heavy ? roundedHeavy(size) : roundedBold(size);
  else t.font = heavy ? Font.heavySystemFont(size) : bold ? Font.boldSystemFont(size) : semibold ? Font.semiboldSystemFont(size) : Font.systemFont(size);
  t.textColor = color;
  t.textOpacity = op;
  t.lineLimit = lines;
  t.minimumScaleFactor = scale;
  return t;
}

// ── Card background + header ─────────────────────────────────
function styleBg(w, theme) {
  const th = theme || THEMES.overview;
  const g = new LinearGradient();
  g.colors = [new Color(th.g0), new Color(th.g1)];
  g.locations = [0, 1];
  g.startPoint = new Point(0, 0);
  g.endPoint = new Point(0.3, 1);
  w.backgroundGradient = g;
  w.setPadding(14, 15, 13, 15);
}
function header(w, titleText, accent, rightText) {
  const row = w.addStack();
  row.centerAlignContent();
  const dot = row.addStack();
  dot.size = new Size(9, 9);
  dot.backgroundColor = accent || C.berry;
  dot.cornerRadius = 4.5;
  row.addSpacer(7);
  text(row, titleText.toUpperCase(), { size: 12, color: accent || C.berry, bold: true });
  row.addSpacer();
  if (rightText) {
    const pill = row.addStack();
    pill.setPadding(3, 8, 3, 8);
    pill.backgroundColor = C.ink05;
    pill.cornerRadius = 8;
    text(pill, rightText, { size: 11, color: C.inkSoft, semibold: true });
  }
  w.addSpacer(10);
  return row;
}

// ── Hero number + label ──────────────────────────────────────
function hero(stack, label, value, { color = C.ink, size = 36, sub, subColor } = {}) {
  const s = stack.addStack();
  s.layoutVertically();
  if (label) text(s, label.toUpperCase(), { size: 11.5, color: C.inkFaint, semibold: true });
  s.addSpacer(2);
  text(s, value, { size, color, rounded: true, scale: 0.5 });
  if (sub != null) {
    s.addSpacer(2);
    text(s, sub, { size: 13, color: subColor || C.inkSoft, semibold: true });
  }
  return s;
}

// ── Delta chip (▲/▼ coloured pill) ───────────────────────────
function deltaChip(stack, pct, { label } = {}) {
  const up = pct != null && pct > 0;
  const down = pct != null && pct < 0;
  const col = up ? C.green : down ? C.coral : C.inkSoft;
  const chip = stack.addStack();
  chip.centerAlignContent();
  chip.setPadding(3, 7, 3, 7);
  chip.backgroundColor = new Color(col.hex, 0.13);
  chip.cornerRadius = 8;
  const arrow = pct == null ? "•" : up ? "▲" : down ? "▼" : "•";
  text(chip, `${arrow} ${pctText(pct)}`, { size: 12, color: col, bold: true });
  if (label) {
    chip.addSpacer(4);
    text(chip, label, { size: 10.5, color: C.inkFaint });
  }
  return chip;
}

// ── Labelled KPI (compact, optional growth) ──────────────────
function kpi(stack, label, value, { color = C.ink, size = 20, growth = undefined } = {}) {
  const s = stack.addStack();
  s.layoutVertically();
  text(s, label.toUpperCase(), { size: 11, color: C.inkFaint, semibold: true });
  s.addSpacer(2);
  text(s, value, { size, color, rounded: true, scale: 0.5 });
  if (growth !== undefined) {
    s.addSpacer(3);
    const gr = s.addStack();
    deltaChip(gr, growth);
  }
  return s;
}

// ── Native progress bar (crisp, fixed width) ─────────────────
function progressBar(stack, pct, { color = C.berry, track = C.creamDk, w = 120, h = 8, minFill = 3 } = {}) {
  const outer = stack.addStack();
  outer.size = new Size(w, h);
  outer.backgroundColor = track;
  outer.cornerRadius = h / 2;
  const p = clampPct(pct) / 100;
  let fw = Math.round(w * p);
  if (pct != null && pct > 0 && fw < minFill) fw = minFill;
  if (fw > 0) {
    const fill = outer.addStack();
    fill.size = new Size(fw, h);
    fill.backgroundColor = color;
    fill.cornerRadius = h / 2;
  }
  return outer;
}

// A labelled progress row: label left, value right, bar beneath.
function progressRow(stack, label, value, pct, { color = C.berry, w = 120 } = {}) {
  const s = stack.addStack();
  s.layoutVertically();
  const top = s.addStack();
  top.centerAlignContent();
  text(top, label, { size: 13, color: C.ink, semibold: true });
  top.addSpacer();
  text(top, value, { size: 13, color: C.inkSoft, semibold: true });
  s.addSpacer(5);
  progressBar(s, pct, { color, w, h: 9 });
  return s;
}

// ── Ring gauge (circular % with centred figure) ──────────────
function ring(pct, { size = 118, lw = 13, track = C.creamDk, fill = C.berry, center, centerColor, sub, centerScale = 0.25 } = {}) {
  const dc = new DrawContext();
  dc.size = new Size(size, size);
  dc.opaque = false;
  dc.respectScreenScale = true;
  const cx = size / 2;
  const cy = size / 2;
  const r = (size - lw) / 2;
  // track
  const tp = new Path();
  tp.addEllipse(new Rect(cx - r, cy - r, 2 * r, 2 * r));
  dc.addPath(tp);
  dc.setStrokeColor(track);
  dc.setLineWidth(lw);
  dc.strokePath();
  // fill arc (segmented polyline, starts at 12 o'clock, clockwise)
  const p = clampPct(pct) / 100;
  if (p > 0) {
    const steps = Math.max(2, Math.round(p * 160));
    const start = -Math.PI / 2;
    const path = new Path();
    for (let i = 0; i <= steps; i++) {
      const a = start + 2 * Math.PI * p * (i / steps);
      const x = cx + r * Math.cos(a);
      const y = cy + r * Math.sin(a);
      if (i === 0) path.move(new Point(x, y));
      else path.addLine(new Point(x, y));
    }
    dc.addPath(path);
    dc.setStrokeColor(fill);
    dc.setLineWidth(lw);
    dc.strokePath();
    // rounded end-caps (small discs at both ends)
    for (const a of [start, start + 2 * Math.PI * p]) {
      const d = new Path();
      d.addEllipse(new Rect(cx + r * Math.cos(a) - lw / 2, cy + r * Math.sin(a) - lw / 2, lw, lw));
      dc.addPath(d);
      dc.setFillColor(fill);
      dc.fillPath();
    }
  }
  // centre figure — number (optionally with a small label beneath), as a
  // group balanced on the circle's centre. centerScale shrinks longer figures
  // (e.g. "-81%") so they read neatly instead of crowding the band.
  if (center != null) {
    dc.setTextAlignedCenter();
    dc.setFont(roundedHeavy(size * centerScale));
    dc.setTextColor(centerColor || C.ink);
    dc.drawTextInRect(String(center), new Rect(0, cy - size * (centerScale - 0.04), size, size * 0.4));
  }
  if (sub != null) {
    dc.setTextAlignedCenter();
    dc.setFont(Font.semiboldSystemFont(size * 0.1));
    dc.setTextColor(C.inkSoft);
    dc.drawTextInRect(String(sub), new Rect(0, cy + size * 0.09, size, size * 0.18));
  }
  return dc.getImage();
}

// ── Area / line chart with soft fill ─────────────────────────
function areaChart(series, w, h, color) {
  const dc = new DrawContext();
  dc.size = new Size(w, h);
  dc.opaque = false;
  dc.respectScreenScale = true;
  const vals = (series || []).map((x) => Number(x) || 0);
  const n = vals.length;
  if (n < 2) return dc.getImage();
  const max = Math.max(...vals);
  const min = Math.min(...vals, 0);
  const pad = 6;
  const span = max - min || 1;
  const px = (i) => pad + (w - 2 * pad) * (i / (n - 1));
  const py = (v) => h - pad - (h - 2 * pad) * ((v - min) / span);
  // fill
  const fp = new Path();
  fp.move(new Point(px(0), h - pad));
  for (let i = 0; i < n; i++) fp.addLine(new Point(px(i), py(vals[i])));
  fp.addLine(new Point(px(n - 1), h - pad));
  fp.closeSubpath();
  dc.addPath(fp);
  dc.setFillColor(new Color(color.hex, 0.14));
  dc.fillPath();
  // line
  const lp = new Path();
  lp.move(new Point(px(0), py(vals[0])));
  for (let i = 1; i < n; i++) lp.addLine(new Point(px(i), py(vals[i])));
  dc.addPath(lp);
  dc.setStrokeColor(color);
  dc.setLineWidth(2.5);
  dc.strokePath();
  // end dot
  const dot = new Path();
  dot.addEllipse(new Rect(px(n - 1) - 4, py(vals[n - 1]) - 4, 8, 8));
  dc.addPath(dot);
  dc.setFillColor(color);
  dc.fillPath();
  const halo = new Path();
  halo.addEllipse(new Rect(px(n - 1) - 6.5, py(vals[n - 1]) - 6.5, 13, 13));
  dc.addPath(halo);
  dc.setStrokeColor(new Color(color.hex, 0.3));
  dc.setLineWidth(2);
  dc.strokePath();
  return dc.getImage();
}

// ── Bar chart (last bar highlighted) ─────────────────────────
function barChart(series, w, h, color, { highlightLast = true } = {}) {
  const dc = new DrawContext();
  dc.size = new Size(w, h);
  dc.opaque = false;
  dc.respectScreenScale = true;
  const vals = (series || []).map((x) => Number(x) || 0);
  const n = vals.length;
  if (n === 0) return dc.getImage();
  const max = Math.max(1, ...vals.map((v) => Math.abs(v)));
  const gap = n > 8 ? 3 : 6;
  const bw = (w - gap * (n - 1)) / n;
  for (let i = 0; i < n; i++) {
    const bh = Math.max(3, (Math.abs(vals[i]) / max) * (h - 3));
    const x = i * (bw + gap);
    const y = h - bh;
    const p = new Path();
    p.addRoundedRect(new Rect(x, y, bw, bh), 3, 3);
    dc.addPath(p);
    const last = i === n - 1 && highlightLast;
    dc.setFillColor(last ? color : new Color(color.hex, 0.35));
    dc.fillPath();
  }
  return dc.getImage();
}

// ── Freshness stamp ──────────────────────────────────────────
function freshness(w, generatedAt, extra) {
  w.addSpacer(7);
  const line = w.addStack();
  line.size = new Size(0, 1);
  line.backgroundColor = C.border;
  w.addSpacer(6);
  const t = generatedAt ? new Date(generatedAt) : new Date();
  const hh = String(t.getHours()).padStart(2, "0");
  const mm = String(t.getMinutes()).padStart(2, "0");
  const row = w.addStack();
  row.centerAlignContent();
  text(row, `↻ ${hh}:${mm}`, { size: 10.5, color: C.inkFaint, semibold: true });
  if (extra) {
    row.addSpacer();
    text(row, extra, { size: 10.5, color: C.inkFaint });
  }
}

// ── Divider ──────────────────────────────────────────────────
function divider(w, pad = 8) {
  w.addSpacer(pad);
  const line = w.addStack();
  line.size = new Size(0, 1);
  line.backgroundColor = C.border;
  w.addSpacer(pad);
}

// ── State cards ──────────────────────────────────────────────
function setupNeeded(w, titleText, accent) {
  header(w, titleText || "NJJ Widgets", accent);
  text(w, "Tap to set up", { size: 18, color: C.ink, rounded: true });
  w.addSpacer(4);
  text(w, "Open this widget in the Scriptable app and paste your token.", { size: 11, color: C.inkSoft, lines: 4, scale: 1 });
}
function errCard(w, titleText, msg, accent) {
  header(w, titleText || "NJJ Widgets", accent || C.coral);
  text(w, "Can't refresh", { size: 18, color: C.coral, rounded: true });
  w.addSpacer(4);
  text(w, String(msg || "Unknown error"), { size: 10, color: C.inkSoft, lines: 4, scale: 1 });
}

// ── Harness ──────────────────────────────────────────────────
function finish(w, fam) {
  if (typeof config !== "undefined" && config.runsInWidget) {
    Script.setWidget(w);
  } else if (fam === "small") w.presentSmall();
  else if (fam === "large") w.presentLarge();
  else w.presentMedium();
  Script.complete();
}
async function run(opts) {
  const fam = family();
  const theme = THEMES[opts.theme] || THEMES.overview;
  const w = new ListWidget();
  styleBg(w, theme);
  let cfg = getConfig();
  if (!cfg) {
    if (typeof config !== "undefined" && !config.runsInWidget) {
      const okk = await promptSetup();
      if (okk) cfg = getConfig();
    }
    if (!cfg) {
      setupNeeded(w, opts.title, theme.accent);
      return finish(w, fam);
    }
  }
  const { unit, period } = parseParams(opts.defaultUnit);
  try {
    const j = await api(cfg, opts.endpoint, unit, period);
    if (!j || j.ok === false) {
      errCard(w, opts.title, j && j.error ? j.error.message : "Request failed", theme.accent);
    } else {
      opts.render(w, j.data, j.meta, { fam, unit, period, appBase: cfg.appBase, theme, accent: theme.accent });
      if (j.data && j.data.deep_link) w.url = cfg.appBase + j.data.deep_link;
      freshness(w, j.meta && j.meta.generated_at, j.meta && j.meta.period_label);
    }
  } catch (e) {
    errCard(w, opts.title, e && e.message ? e.message : String(e), theme.accent);
  }
  w.refreshAfterDate = new Date(Date.now() + 20 * 60 * 1000);
  finish(w, fam);
}

module.exports = {
  C,
  THEMES,
  getConfig,
  setConfig,
  promptSetup,
  api,
  parseParams,
  family,
  run,
  // formatting
  val,
  fmtPHP,
  fmtPHPfull,
  fmtNum,
  pctText,
  trendColor,
  clampPct,
  // layout + charts
  text,
  styleBg,
  header,
  hero,
  deltaChip,
  kpi,
  progressBar,
  progressRow,
  ring,
  areaChart,
  barChart,
  divider,
  freshness,
  setupNeeded,
  errCard,
};
