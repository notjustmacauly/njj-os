// ============================================================
// NJJ Widget Core — shared library for the CEO Dashboard widgets
// ============================================================
// Import from each widget script with:  const Core = importModule("NJJ Widget Core")
//
// Responsibilities (kept here so all widgets stay consistent and the eventual
// SwiftUI port has one contract to mirror):
//   * Securely store + read the API base URL and widget token (iOS Keychain).
//   * Authenticated, read-only fetch of the widget endpoints.
//   * Brand-matched rendering helpers (colors from the web app).
//   * null-safe formatting — missing data renders "—", never a fake 0.
//   * Per-size layout harness, last-refresh stamp, and deep-link on tap.
//
// Config per placed widget: set the widget's Parameter to "unit[,period]",
//   e.g.  njj           → NotJustJuice, month-to-date
//          njf,last_month → NotJustFriends, last month
//          company        → whole business (default)
// ============================================================

const STORE_BASE = "njj_widget_base";
const STORE_TOKEN = "njj_widget_token";

const C = {
  ink: new Color("#1A1A2E"),
  inkSoft: new Color("#5C5C6E"),
  berry: new Color("#A62655"),
  coral: new Color("#E07856"),
  green: new Color("#2E7D32"),
  peri: new Color("#7B5BA8"),
  yellow: new Color("#E8B547"),
  cream: new Color("#FBF6EE"),
  creamDk: new Color("#F4ECDF"),
  border: new Color("#E8E0D6"),
  white: new Color("#FFFFFF"),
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
  a.addTextField("API base URL", (existing && existing.base) || "https://notjustos.netlify.app/api/widgets/v1");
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
  return "₱" + Math.round(Number(v)).toLocaleString("en-US");
}
function fmtNum(m) {
  const v = val(m);
  if (v == null || isNaN(v)) return "—";
  if (Math.abs(v) >= 1e4) return (v / 1e3).toFixed(1) + "k";
  return String(Math.round(Number(v)));
}
function fmtPct(v) {
  if (v == null || isNaN(v)) return "—";
  const a = v > 0 ? "▲" : v < 0 ? "▼" : "•";
  return `${a} ${Math.abs(v)}%`;
}
function trendColor(v) {
  if (v == null) return C.inkSoft;
  return v > 0 ? C.green : v < 0 ? C.coral : C.inkSoft;
}

// ── Layout primitives ────────────────────────────────────────
function styleBg(w) {
  const g = new LinearGradient();
  g.colors = [C.white, C.cream];
  g.locations = [0, 1];
  w.backgroundGradient = g;
  w.setPadding(14, 15, 12, 15);
}
function text(stack, s, { size = 12, color = C.ink, bold = false, semibold = false, op = 1, lines = 1, scale = 0.6 } = {}) {
  const t = stack.addText(String(s));
  t.font = bold ? Font.boldSystemFont(size) : semibold ? Font.semiboldSystemFont(size) : Font.systemFont(size);
  t.textColor = color;
  t.textOpacity = op;
  t.lineLimit = lines;
  t.minimumScaleFactor = scale;
  return t;
}
function header(w, titleText, rightText) {
  const row = w.addStack();
  row.centerAlignContent();
  const dot = row.addStack();
  dot.size = new Size(8, 8);
  dot.backgroundColor = C.berry;
  dot.cornerRadius = 4;
  row.addSpacer(6);
  text(row, titleText, { size: 12, color: C.berry, semibold: true });
  row.addSpacer();
  if (rightText) text(row, rightText, { size: 10, color: C.inkSoft, op: 0.85 });
  w.addSpacer(8);
  return row;
}
function metricBlock(stack, label, value, color) {
  const s = stack.addStack();
  s.layoutVertically();
  text(s, label, { size: 10, color: C.inkSoft });
  s.addSpacer(2);
  text(s, value, { size: 24, color: color || C.ink, bold: true });
  return s;
}
function miniMetric(stack, label, value, color, sub) {
  const s = stack.addStack();
  s.layoutVertically();
  text(s, label, { size: 9, color: C.inkSoft });
  s.addSpacer(1);
  text(s, value, { size: 15, color: color || C.ink, semibold: true });
  if (sub) text(s, sub, { size: 9, color: trendColor(sub.v != null ? sub.v : null) });
  return s;
}
// A compact labelled value with an optional growth line (arrow + colour).
function kpi(stack, label, value, { color = C.ink, size = 16, growth = undefined } = {}) {
  const s = stack.addStack();
  s.layoutVertically();
  text(s, label, { size: 9, color: C.inkSoft });
  s.addSpacer(1);
  text(s, value, { size, color, semibold: true });
  if (growth !== undefined) {
    s.addSpacer(1);
    text(s, fmtPct(growth), { size: 9, color: trendColor(growth) });
  }
  return s;
}
function freshness(w, generatedAt, extra) {
  w.addSpacer(6);
  const t = generatedAt ? new Date(generatedAt) : new Date();
  const hh = String(t.getHours()).padStart(2, "0");
  const mm = String(t.getMinutes()).padStart(2, "0");
  const row = w.addStack();
  row.centerAlignContent();
  text(row, `updated ${hh}:${mm}`, { size: 9, color: C.inkSoft, op: 0.7 });
  if (extra) {
    row.addSpacer();
    text(row, extra, { size: 9, color: C.inkSoft, op: 0.7 });
  }
}
function sparkline(series, w, h, color) {
  const dc = new DrawContext();
  dc.size = new Size(w, h);
  dc.opaque = false;
  dc.respectScreenScale = true;
  const vals = (series || []).map((x) => Number(x) || 0);
  const n = vals.length;
  if (n === 0) return dc.getImage();
  const max = Math.max(1, ...vals.map((v) => Math.abs(v)));
  const gap = n > 8 ? 2 : 4;
  const bw = (w - gap * (n - 1)) / n;
  for (let i = 0; i < n; i++) {
    const bh = Math.max(2, (Math.abs(vals[i]) / max) * (h - 2));
    const x = i * (bw + gap);
    const y = h - bh;
    const p = new Path();
    p.addRoundedRect(new Rect(x, y, bw, bh), 2, 2);
    dc.addPath(p);
    dc.setFillColor(i === n - 1 ? (color || C.berry) : new Color((color || C.berry).hex, 0.45));
    dc.fillPath();
  }
  return dc.getImage();
}

// ── State cards ──────────────────────────────────────────────
function setupNeeded(w, titleText) {
  header(w, titleText || "NJJ Widgets");
  text(w, "Tap to set up", { size: 16, color: C.ink, bold: true });
  w.addSpacer(3);
  text(w, "Open this widget in the Scriptable app and enter your token.", {
    size: 11,
    color: C.inkSoft,
    lines: 4,
    scale: 1,
  });
}
function errCard(w, titleText, msg) {
  header(w, titleText || "NJJ Widgets");
  text(w, "Can't refresh", { size: 16, color: C.coral, bold: true });
  w.addSpacer(3);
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
  const fam = (typeof config !== "undefined" && config.widgetFamily) || "medium";
  const w = new ListWidget();
  styleBg(w);
  let cfg = getConfig();
  if (!cfg) {
    if (typeof config !== "undefined" && !config.runsInWidget) {
      const okk = await promptSetup();
      if (okk) {
        cfg = getConfig();
      }
    }
    if (!cfg) {
      setupNeeded(w, opts.title);
      return finish(w, fam);
    }
  }
  const { unit, period } = parseParams(opts.defaultUnit);
  try {
    const j = await api(cfg, opts.endpoint, unit, period);
    if (!j || j.ok === false) {
      errCard(w, opts.title, j && j.error ? j.error.message : "Request failed");
    } else {
      opts.render(w, j.data, j.meta, { fam, unit, period, appBase: cfg.appBase });
      if (j.data && j.data.deep_link) w.url = cfg.appBase + j.data.deep_link;
      freshness(w, j.meta && j.meta.generated_at, j.meta && j.meta.period_label);
    }
  } catch (e) {
    errCard(w, opts.title, e && e.message ? e.message : String(e));
  }
  w.refreshAfterDate = new Date(Date.now() + 20 * 60 * 1000);
  finish(w, fam);
}

module.exports = {
  C,
  getConfig,
  setConfig,
  promptSetup,
  api,
  parseParams,
  run,
  // formatting
  val,
  fmtPHP,
  fmtPHPfull,
  fmtNum,
  fmtPct,
  trendColor,
  // layout
  styleBg,
  text,
  header,
  metricBlock,
  miniMetric,
  kpi,
  freshness,
  sparkline,
  setupNeeded,
  errCard,
};
