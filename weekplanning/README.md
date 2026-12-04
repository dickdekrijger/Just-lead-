# Weekplanning De Kapel

Wie zit wanneer in De Kapel: vaste dagen, flexdagen, extra dagen (Heel Hardinxveld Werkt),
vrije dagen en vakanties, met maximaal 8 mensen tegelijk.

Live: https://weekplanning.justlead2025.workers.dev (teamcode nodig; deelbare link: `/?code=<teamcode>`).

## Hoe het werkt
- `public/index.html`: de pagina (zelfde schermen als het oorspronkelijke artifact).
- `public/logic.js`: de planningsregels. Wordt door de pagina én door de server gebruikt.
- `src/worker.js`: Cloudflare Worker (toegang met teamcode, API) en één Durable Object
  `Planning` met SQLite als centrale opslag.

Elke klik stuurt één kleine wijziging naar de server. De server verwerkt wijzigingen één
voor één en controleert eerst of de dag nog plek heeft. Zo kan niemand een ander overschrijven
en krijgt bij een gelijktijdige klik op de laatste plek precies één persoon die plek.
Andere apparaten zien wijzigingen binnen ~8 seconden (direct bij terugkeren naar het tabblad).
Zonder internet blijven wijzigingen in de browser bewaard en worden later alsnog verstuurd.

## Lokaal draaien en testen
```bash
npm install
echo 'TEAM_CODE=testcode' > .dev.vars
npm run dev                          # http://localhost:8787/?code=testcode
npm test                             # regels (vol, geldige invoer)
BASE=http://localhost:8787 CODE=testcode node test/twee-gebruikers.e2e.mjs   # twee apparaten tegelijk (Playwright)
```

## Live zetten
```bash
npx wrangler secret put TEAM_CODE    # eenmalig, of om de code te wijzigen
npm run deploy
```

## Aanpassen
Teams, klanten, feestdagen en vaste vrije dagen staan bovenaan `public/logic.js`.
