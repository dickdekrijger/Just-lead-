# Weekplanning De Kapel

Wie zit wanneer in De Kapel: vaste dagen, flexdagen (ook als twee halve dagen),
extra dagen voor Heel Hardinxveld Werkt en vrije dagen.

Draait op **Cloudflare**, live op https://jl-weekplanning.justlead2025.workers.dev

| Onderdeel | Wat |
|---|---|
| Cloudflare Worker `jl-weekplanning` | de pagina (`public/index.html`, ingebouwd) en de API (`src/`) |
| Cloudflare D1 `jl-weekplanning` | alles wat er is ingevuld, plus een logboek (wie, wat, wanneer) |
| Inloggen met Google | in de Worker zelf (`src/auth.js`); alleen geverifieerde `@just-lead.nl`-adressen |

**Inloggen:** met de teamcode (Worker-geheim `TEAM_CODE`, krijg je van je
teamlead). Je blijft 30 dagen ingelogd (ondertekend cookie). Google-login kan
er later bij (zie hieronder); dan verschijnt ook de knop "Inloggen met Google".
De Worker controleert bij **elk** verzoek, ook voor de pagina zelf, of er een
geldige sessie is. Zonder `SESSION_SECRET` en een inlogmethode is alles dicht.

Teamcode wijzigen (iedereen moet daarna opnieuw inloggen met de nieuwe code als
je ook `SESSION_SECRET` vervangt):
```bash
npx wrangler secret put TEAM_CODE
```

Kosten: binnen de gratis laag van Cloudflare (Workers en D1).

## Wat al gedaan is

- D1-database `jl-weekplanning` aangemaakt en tabellen klaargezet.
- Worker `jl-weekplanning` live op `jl-weekplanning.justlead2025.workers.dev`
  (werkt met de teamcode). Preview-URL's staan uit.
- `SESSION_SECRET` en `TEAM_CODE` zijn als Worker-geheim gezet. Een nieuw
  `SESSION_SECRET` logt iedereen uit.
- Live getest: inloggen met de teamcode, flexdag opslaan, herladen, weghalen.

## Google-login erbij (optioneel, later)

Kan via `wrangler` (stappen hieronder) of zonder terminal via `/setup`: zet
eenmalig het geheim `SETUP_CODE`, dan kan iemand op `/setup` het Client ID en
Client secret invullen (en de oude planning overzetten).


1. Ga naar https://console.cloud.google.com en log in met een @just-lead.nl-account.
   Maak een project (bijv. `weekplanning`) of kies een bestaand project.
2. **Google Auth Platform → Branding / OAuth consent screen**: app-naam
   "Weekplanning De Kapel", **Audience: Internal**. Dan kunnen alleen accounts uit
   de Workspace van just-lead.nl inloggen.
3. **Clients → Create client → Web application**:
   - Authorized redirect URI: `https://jl-weekplanning.justlead2025.workers.dev/auth/callback`
4. Zet het **Client ID** in `wrangler.toml` bij `GOOGLE_CLIENT_ID` (geen geheim).
5. Zet het **Client secret** als geheim (komt niet in de repo):
   ```bash
   npx wrangler secret put GOOGLE_CLIENT_SECRET
   ```
6. `npm run deploy`. Daarna open je de site en klik je op "Inloggen met Google".

## Opnieuw live zetten na een wijziging

```bash
cd weekplanning
npm install
CLOUDFLARE_API_TOKEN=... CLOUDFLARE_ACCOUNT_ID=... npm run deploy
```
Het token heeft minimaal *Workers Scripts: Edit* en *D1: Edit* nodig.

## Gegevens uit de oude weekplanning overzetten

De eerdere versie (Worker `weekplanning`, inloggen met een teamcode) bewaarde
dezelfde soorten gegevens. Overzetten gaat eenmalig (met hetzelfde Cloudflare-token in de omgeving):

```bash
OUD_URL=https://weekplanning.justlead2025.workers.dev OUD_TEAMCODE=<teamcode> node scripts/importeer-oud.mjs            # proefrun: telt alleen
OUD_URL=https://weekplanning.justlead2025.workers.dev OUD_TEAMCODE=<teamcode> node scripts/importeer-oud.mjs --remote   # echt overzetten
```

- Oude flexdagen worden omgezet naar het nieuwe formaat (halve dagen).
- Wat al in de nieuwe database staat, wordt niet overschreven. Je kunt het
  script dus veilig nog een keer draaien vlak voordat de oude versie uit gaat.
- Alles komt in het logboek met als afzender `import-oude-weekplanning`.
- De teamcode typ je alleen in je eigen terminal; hij staat nergens in de code.

## Automatisch live zetten

De GitHub Action `.github/workflows/weekplanning.yml` draait de tests bij elke
wijziging. Op de standaardbranch zet hij de site ook live. Zet daarvoor in
GitHub → Settings → Secrets → Actions:
- `CLOUDFLARE_API_TOKEN`: token met de rechten *Workers Scripts: Edit* en *D1: Edit*;
- `CLOUDFLARE_ACCOUNT_ID`.

## Lokaal ontwikkelen en testen

```bash
cp .dev.vars.example .dev.vars     # DEV_EMAIL: werkt alleen op localhost
npm run dev                        # http://localhost:8787, met lokale database
npm test                           # unittests: login-controle en API
npm run test:e2e                   # twee browsers tegelijk, met Playwright
```

## Regels flexdag

Een powermarketeer heeft 1 vaste dag en 1 flexdag per week, samen 2 dagen. De
flexdag mag in twee halve dagen, op dezelfde of op verschillende dagen. Meer dan
2 dagen kan alleen via "+ extra dag": dat is een aanvraag en de teamlead zet een
vinkje.

## Back-up

```bash
npx wrangler d1 export jl-weekplanning --remote --output backup.sql
```
