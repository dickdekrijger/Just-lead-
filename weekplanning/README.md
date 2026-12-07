# Weekplanning De Kapel

Wie zit wanneer in De Kapel: vaste dagen, flexdagen (ook als twee halve dagen),
extra dagen voor Heel Hardinxveld Werkt en vrije dagen.

Draait op **Cloudflare**:

| Onderdeel | Wat |
|---|---|
| Cloudflare Pages | de pagina (`public/index.html`) en de API (`functions/`, `src/`) |
| Cloudflare D1 | de database met alles wat er is ingevuld, plus een logboek (wie, wat, wanneer) |
| Cloudflare Access | inloggen met Google; alleen adressen op `@just-lead.nl` |

De API controleert de login zelf nog een keer: het Access-token moet geldig
zijn én het adres moet op `@just-lead.nl` eindigen. Zijn de Access-instellingen
niet ingevuld, dan weigert de API alles.

Kosten: binnen de gratis laag van Cloudflare (Pages, D1, en Zero Trust tot 50
gebruikers). Bij het aanmaken van Zero Trust kan Cloudflare om betaalgegevens
vragen, ook voor het gratis abonnement.

## Eenmalig installeren

Je hebt nodig: het Cloudflare-account van Just.Lead. (inloggen met justlead@gmail.com), Node.js 20+, en beheerrechten in Google
Workspace van just-lead.nl (voor de Google-login).

1. **Database en project aanmaken**
   ```bash
   cd weekplanning
   npm install
   npx wrangler login
   npx wrangler d1 create jl-weekplanning
   ```
   Zet het `database_id` uit de uitvoer in `wrangler.toml`. Daarna:
   ```bash
   npx wrangler pages project create jl-weekplanning --production-branch main
   ```

2. **Google-login in Cloudflare Zero Trust**
   - Cloudflare-dashboard → Zero Trust (kies een teamnaam, bijv. `justlead`).
   - Settings → Authentication → Login methods → **Add new → Google Workspace**.
     Volg de stappen; in Google Cloud maak je een OAuth-client met als
     redirect-URL `https://<teamnaam>.cloudflareaccess.com/cdn-cgi/access/callback`.

3. **De site afschermen**
   - Zero Trust → Access → Applications → **Add an application → Self-hosted**.
   - Domein: `jl-weekplanning.pages.dev`. Voeg ook `*.jl-weekplanning.pages.dev`
     toe (dat zijn de testversies).
   - Policy: **Allow**, Include → **Emails ending in** → `@just-lead.nl`.
   - Login methods: alleen Google Workspace.
   - Kopieer de **Application Audience (AUD) Tag**.

4. **Instellingen invullen** in `wrangler.toml`:
   - `ACCESS_TEAM_DOMAIN = "<teamnaam>.cloudflareaccess.com"`
   - `ACCESS_AUD = "<de AUD Tag>"`

   Dit zijn geen geheimen; ze mogen in de repo.

5. **Live zetten**
   ```bash
   npm run deploy
   ```
   Open `https://jl-weekplanning.pages.dev`: je moet eerst met Google inloggen.

Eigen adres, bijvoorbeeld `planning.just-lead.nl`? Voeg het toe onder Pages →
Custom domains, en ook als domein in dezelfde Access-applicatie.

## Gegevens uit de oude weekplanning overzetten

De eerdere versie (Worker `weekplanning`, inloggen met een teamcode) bewaarde
dezelfde soorten gegevens. Overzetten gaat eenmalig, na stap 1 hierboven:

```bash
OUD_URL=https://weekplanning.<subdomein>.workers.dev OUD_TEAMCODE=<teamcode> node scripts/importeer-oud.mjs            # proefrun: telt alleen
OUD_URL=https://weekplanning.<subdomein>.workers.dev OUD_TEAMCODE=<teamcode> node scripts/importeer-oud.mjs --remote   # echt overzetten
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
- `CLOUDFLARE_API_TOKEN`: token met de rechten *Cloudflare Pages: Edit* en *D1: Edit*;
- `CLOUDFLARE_ACCOUNT_ID`.

## Lokaal ontwikkelen en testen

```bash
cp .dev.vars.example .dev.vars     # DEV_EMAIL: werkt alleen op localhost
npm run dev                        # http://localhost:8788, met lokale database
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
