-- Alle planningsgegevens: één regel per document (flexdag, extra dag, teamlead-aanpassing, vrije dag).
CREATE TABLE IF NOT EXISTS docs (
  coll       TEXT NOT NULL,
  id         TEXT NOT NULL,
  data       TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  updated_by TEXT NOT NULL,
  PRIMARY KEY (coll, id)
);
-- Logboek: wie heeft wat wanneer aangepast.
CREATE TABLE IF NOT EXISTS log (
  n      INTEGER PRIMARY KEY AUTOINCREMENT,
  at     TEXT NOT NULL,
  who    TEXT NOT NULL,
  action TEXT NOT NULL,
  coll   TEXT NOT NULL,
  id     TEXT NOT NULL,
  data   TEXT
);
