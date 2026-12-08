# CEO Dashboard Widget Suite (iPhone / Scriptable)

Read-only Home Screen widgets for NJJ OS, starting with **NotJustJuice (NJJ)**
and **NotJustFriends (NJF)**. Built on the existing app's own financial logic —
no numbers are recomputed on the phone.

## How it works (architecture)

```
iPhone (Scriptable)                 Next.js app (Netlify)              Supabase (Postgres)
┌───────────────────┐  Bearer      ┌────────────────────────┐  mint   ┌──────────────────────┐
│ NJJ Widget *.js    │  widget tok  │ /api/widgets/v1/<name> │  user   │ existing finance RPCs │
│  token in Keychain │ ───────────▶ │  • verify token (hash) │  JWT    │  report_monthly_*()   │
│  unit+period param │              │  • mint 2-min user JWT │ ──────▶ │  billing_summary()    │
│  renders metrics   │ ◀─────────── │  • call existing RPCs  │         │  get_daily_briefing() │
└───────────────────┘   typed JSON  │  • shape typed JSON    │         │  + small ceo_* helpers│
                                     └────────────────────────┘         └──────────────────────┘
```

- The phone only ever holds an **opaque widget token** (Keychain). It never sees
  the Supabase anon key, service key, or JWT secret.
- The endpoint validates the token (only its SHA-256 hash is stored in the DB),
  then mints a **~2-minute user JWT** so the existing owner/partner-gated RPCs
  and RLS run exactly as they do for that user on the web. **No existing finance
  logic was changed.**
- The JSON contract (`src/lib/widgets/contract.ts`) is the boundary. Native
  **SwiftUI / WidgetKit** widgets later consume the same endpoints unchanged.

### Figures are typed and honest
Every value carries a `kind`: `actual`, `collected`, `outstanding`, `projected`
or `count`. Missing data is `null` → widgets render **“—”**, never a fake `0`.

Known limitations surfaced in each response's `meta.notes`:
- **Revenue** on the Overview = collected cash in (internal transfers excluded).
- **NJJ** revenue/gross profit = juice operating P&L (`report_monthly_profit`).
- **NJF** = collected, manually-logged revenue (`revenue_entries` categories
  `njf` + `event`). No COGS model → no gross profit. Online pass sales and event
  POS are **not** attributed to NJF yet.
- **Overdue payables** is not available — `payments` has no due date.
- **Market Operations** (CSM / Bay Markets) is deferred — no data model yet.

## Files

| File | What |
|---|---|
| `supabase/migrations/20261208120000_ceo_widgets.sql` | `widget_tokens`, `unit_targets`, token/target RPCs, additive read helpers |
| `src/lib/widgets/{jwt,auth,contract,respond}.ts` | token→JWT auth, JSON contract |
| `src/app/api/widgets/v1/{overview,cashflow,business-units,njj,alerts}/route.ts` | the 5 endpoints |
| `src/app/dashboard/settings/widgets/*` | owner/partner page: issue token + set targets |
| `scriptable/NJJ Widget Core.js` | shared library (import this) |
| `scriptable/NJJ *.js` | the 5 widget scripts |

---

## 1. Deploy the backend (one-time)

1. **Apply the migration** to the prod Supabase project (`hatqqguxdezdhlocffqc`).
   *(Do this via your usual review-first flow — see the chat summary.)*
2. **Add the JWT secret to Netlify** env (server-only — never `NEXT_PUBLIC`):
   - Supabase → **Settings → API → JWT Settings → JWT Secret** → copy.
   - Netlify → Site → **Environment variables** → add `SUPABASE_JWT_SECRET`.
   - Confirm `SUPABASE_SERVICE_ROLE_KEY` is also set (used to resolve the token).
3. **Deploy** (push to `main`).
4. **Smoke test** — generate a token (step 2) and open, in a browser:
   `https://njj-os.netlify.app/api/widgets/v1/overview?unit=company&token=PASTE`
   A `200` with `"ok": true` means the JWT mint works. A `401` from the DB layer
   means the project no longer accepts legacy HS256 JWTs — tell me and I'll
   switch the mint to the project's asymmetric signing key.

> The live app is **`njj-os.netlify.app`** (not `notjustos.netlify.app`, which
> is a stale legacy deploy). To change the stored base URL or token on the phone
> later, run this once in a scratch Scriptable script:
> `Keychain.set("njj_widget_base", "https://njj-os.netlify.app/api/widgets/v1")`
> (and `Keychain.set("njj_widget_token", "njw_…")` for the token).

## 2. Issue your widget token

In the OS: **Settings → iPhone widgets** (owner/partner only).
- Copy the **API base URL** shown (`…/api/widgets/v1`).
- Click **Generate** → copy the token **immediately** (shown once).
- Set your **monthly targets** (company / NJJ / NJF) so completion % and pace
  alerts work. Blank = no target.

## 3. Install on iPhone (Scriptable)

1. Install **Scriptable** (free, App Store).
2. Put all six `scriptable/*.js` files into the **Scriptable** folder in iCloud
   Drive (Files app → iCloud Drive → Scriptable), keeping the **exact names** —
   the widgets `importModule("NJJ Widget Core")` by name. (Or paste each into a
   new script in the app using the same name.)
3. Open **one** widget script in Scriptable and tap ▶. It will prompt for the
   **API base URL** and **token** — paste them. They're saved to the Keychain and
   shared by all the widgets (enter once).
4. Add to Home Screen: long-press → **＋** → **Scriptable** → pick a size →
   place it → long-press the widget → **Edit Widget**:
   - **Script**: choose the widget (e.g. *NJJ Exec Overview*).
   - **Parameter**: `unit[,period]` (see table). Blank = sensible default.
   - **When Interacting**: *Run Script* (so tapping deep-links into the app).

### Widget / size / parameter reference

| Widget script | Best sizes | Parameter examples |
|---|---|---|
| NJJ Exec Overview | S / M / L | `company` · `njj` · `company,last_month` |
| NJJ Cash Flow | S / M / L | *(blank)* · `company,last_month` |
| NJJ Business Units | M / L | *(blank — shows NJJ + NJF)* |
| NJJ NotJustJuice | S / M / L | `njj` · `njj,last_month` |
| NJJ Alerts | S / M / L | *(blank)* |

- `unit`: `company` \| `njj` \| `njf`  ·  `period`: `mtd` (default) \| `last_month`
- Widgets refresh roughly every 20 min (iOS decides final timing). The last
  successful refresh time shows at the bottom of each widget.
- Tap a widget to open the relevant page in the OS web app.

## Security notes
- Token is opaque, hashed in the DB, revocable anytime (Settings → iPhone widgets).
- Endpoints are read-only and gated to owner/partner.
- No service key / JWT secret ever leaves the server.
- Revoke a token if a phone is lost; generate a fresh one.

## Later: native SwiftUI / WidgetKit
Point a `WidgetKit` extension at the same `/api/widgets/v1/*` endpoints, decode
the same JSON contract, store the token in the iOS Keychain (App Group), and map
each `Metric.kind` to its label. No backend changes needed.
