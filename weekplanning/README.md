# Weekplanning De Kapel

Wie zit wanneer in De Kapel: vaste dagen, flexdagen (ook als twee halve dagen),
extra dagen voor Heel Hardinxveld Werkt en vrije dagen.

Draait op **Cloudflare**, live op https://jl-weekplanning.justlead2025.workers.dev

| Onderdeel | Wat |
|---|---|
| Cloudflare Worker `jl-weekplanning` | de pagina (`public/index.html`, ingebouwd) en de API (`src/`) |
| Cloudflare D1 `jl-weekplanning` | alles wat er is ingevuld, plus een logboek (wie, wat, wanneer) |
| Cloudflare Access | inloggen met Google; alleen adressen op `@just-lead.nl` |

De Worker controleert bij **elk** verzoek, ook voor de pagina zelf, of het
Access-token geldig is en of het adres op `@just-lead.nl` eindigt. Zijn de
Access-instellingen (`ACCESS_TEAM_DOMAIN`, `ACCESS_AUD`) niet ingevuld, dan is
alles dicht: de pagina toont "Nog even geduld" en de API geeft 401.

Kosten: binnen de gratis laag van Cloudflare (Workers, D1, en Zero Trust tot 50
gebruikers). Bij het aanzetten van Zero Trust kan Cloudflare om betaalgegevens
vragen, ook voor het gratis abonnement.

## Wat al gedaan is

- D1-database `jl-weekplanning` aangemaakt en tabellen klaargezet.
- Worker `jl-weekplanning` live op `jl-weekplanning.justlead2025.workers.dev`
  (dicht tot Access is ingesteld). Preview-URL's staan uit.

## Login instellen (eenmalig, in het dashboard)

1. **Zero Trust aanzetten**: dash.cloudflare.com (account justlead) → Zero Trust.
   Kies een teamnaam (bijv. `justlead`) en het gratis abonnement.
2. **Google als inlogmethode**: Zero Trust → Settings → Authentication → Login
   methods → Add new → **Google Workspace** (of Google). In Google Cloud maak je
   een OAuth-client (type Web application) met redirect-URL
   `https://<teamnaam>.cloudflareaccess.com/cdn-cgi/access/callback`, en vult
   Client ID en Client secret in bij Cloudflare.
3. **Worker afschermen**: Workers & Pages → `jl-weekplanning` → Settings →
   Domains & Routes → bij `workers.dev` → **Enable Cloudflare Access**. Open
   daarna de Access-applicatie (Zero Trust → Access → Applications):
   - Policy: **Allow**, Include → **Emails ending in** → `@just-lead.nl`;
   - Login methods: alleen Google;
   - kopieer de **Application Audience (AUD) Tag**.
4. **Instellingen invullen** in `wrangler.toml` (geen geheimen):
   `ACCESS_TEAM_DOMAIN = "<teamnaam>.cloudflareaccess.com"` en
   `ACCESS_AUD = "<AUD Tag>"`. Daarna `npm run deploy`.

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
