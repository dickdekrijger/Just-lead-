# CLAUDE.md – Just-lead-

## Afspraken (Just.Lead.)
- Zelfstandig uitvoeren: onderzoeken, bouwen, testen, committen, pushen en een
  pull request openen. Alleen vragen bij echte twijfel, allow-lists,
  budgetplafonds, MCC-instellingen, iets onomkeerbaars (verwijderen, live zetten
  bij een klant, iets naar klanten sturen) of kosten buiten bestaande budgetten.
- Altijd een eigen branch en pull request, nooit direct op `main`.
- Geheimen nooit in code, logs, commits of pull requests (`.env` blijft lokaal).
- Geen echte klantgegevens in tests; gebruik verzonnen voorbeelddata.
- Uitleg en pull requests in gewone Nederlandse taal.

## Wat staat hier
- `adagent/` – de advertentie-agent (Meta, Google Ads, LinkedIn) met dashboard.
  Draait standaard in sandbox-modus (geen echte uitgaven).
- `weekplanning/` – de weekplanning van De Kapel op Cloudflare (Worker + D1,
  login via Cloudflare Access met Google, alleen @just-lead.nl). Zie
  `weekplanning/README.md`.

## Testen
- Agent: `pip install -r requirements.txt` en daarna `pytest`.
- Demo: `python -m adagent demo`, dashboard: `python -m adagent serve`.
- Weekplanning: in `weekplanning/` eerst `npm install`, dan `npm test`
  (unittests) en `npm run test:e2e` (lokale server + twee browsers).
