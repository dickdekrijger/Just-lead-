# Just.Lead. repo: afspraken

## Werkwijze
Voer taken zelfstandig uit: onderzoeken, bouwen, testen, committen, pushen en
een pull request openen. Vraag alleen bij echte twijfel, bij allow-lists,
budgetplafonds of MCC-instellingen, bij iets onomkeerbaars (verwijderen, live
zetten bij een klant, iets naar klanten versturen) of als iets extra geld kost.
Kleine onduidelijkheid: kies het meest logische en meld de keuze achteraf.

## Altijd
- Eigen branch en pull request, nooit direct op main.
- Geheimen nooit in code, logs, commits of pull requests (gebruik `.env`, `.dev.vars` of Cloudflare secrets).
- Echte klantgegevens nooit in tests; gebruik verzonnen voorbeelddata.
- Uitleg en pull requests in gewone Nederlandse taal.

## Wat staat er in deze repo
- `adagent/`: de advertentie-agent (Python, FastAPI). Testen: `pip install -r requirements.txt && pytest`.
  Draait via Docker (zie `README.md`).
- `weekplanning/`: de weekplanning "Wie zit wanneer in De Kapel" voor het eigen team.
  Cloudflare Worker + Durable Object, live op https://weekplanning.justlead2025.workers.dev
  (achter een teamcode). Testen: `cd weekplanning && npm install && npm test`.
  Zie `weekplanning/README.md` voor lokaal draaien, de twee-apparaten-proef en deployen.
