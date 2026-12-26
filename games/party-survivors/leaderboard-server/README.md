# Party Survivors — globální žebříček (Cloudflare Worker + D1)

Malé backendové API pro online TOP 10 časů. Běží zdarma na Cloudflare Workers,
data v Cloudflare D1 (SQLite). Frontend (hra na GitHub Pages) volá tři endpointy:

- `GET  /leaderboard` — vrátí TOP 10.
- `POST /start` — na začátku hry vydá podepsaný anti-cheat token.
- `POST /score` — odešle dosažený čas (`{ name, time, heroId, token }`).

## Nasazení (jednorázově)

V této složce (`leaderboard-server/`):

```bash
# 1) přihlášení k Cloudflare (otevře prohlížeč)
npx wrangler login

# 2) vytvoření databáze — z výstupu zkopíruj "database_id" do wrangler.toml
npx wrangler d1 create party-survivors-lb

# 3) vytvoření tabulek
npx wrangler d1 execute party-survivors-lb --remote --file schema.sql

# 4) nastavení tajného klíče (zadej dlouhý náhodný řetězec)
npx wrangler secret put LB_SECRET

# 5) nasazení — vypíše veřejnou adresu *.workers.dev
npx wrangler deploy
```

Adresu `*.workers.dev` z kroku 5 vlož do `js/leaderboard.js` (konstanta `PS.LB.API`).

## Provoz

- Živý od 9. 6. 2026 na free tieru Cloudflare: `https://party-survivors-lb.6a2.workers.dev`
  (= `PS.LB.API` v `js/leaderboard.js`). Klient je offline-safe — při výpadku hra běží dál bez žebříčku.
- Má vlastní `package.json` / `node_modules` (`npm install` v této složce). Příkazy:
  - `npm run deploy` — `wrangler deploy` (**nasadí rovnou ostrý backend**),
  - `npm run tail` — `wrangler tail` (živé logy).
- Účet, region D1 a další provozní údaje jsou v kořenovém `CLAUDE.local.md` (mimo git).

## Poznámky

- `LB_SECRET` se nastavuje jen přes `wrangler secret put`, **není v repozitáři**.
- Anti-cheat: HMAC podpis tokenu, kontrola reálně uplynulého času, jednorázové
  tokeny, rate limiting podle hashe IP, bílá listina hrdinů, strop času.
  Hra v prohlížeči nejde zabezpečit 100 % — tohle ztěžuje běžné podvody.
- Hash IP server po dni sám smaže (`scheduled` ve `src/worker.js`, spouští se každou hodinu podle
  `[triggers]` ve `wrangler.toml`). Slibuje to `soukromi.html`, lhůtu neprodlužovat.
- Mapa `HERO_NAMES` ve `src/worker.js` musí odpovídat `js/data.js` (`PS.HEROES`) — při přidání
  nebo přejmenování hrdiny upravit obojí, ověřit `node tools/check-heroes.js` (ze složky hry)
  a backend znovu nasadit.
