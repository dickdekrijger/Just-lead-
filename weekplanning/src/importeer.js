// Zet de gegevens van de oude weekplanning (Worker met teamcode) om naar de
// nieuwe database. Formaat oud: {state: {flex:{id:body}, extra:{...}, off:{...}, lead:{...}}}.
import { COLLS } from './api.js';

const ID = /^[A-Za-z0-9_\-.:@+]{1,120}$/;
const DAYS = ['ma', 'di', 'wo', 'do', 'vr'];
const halves = (p) => (p === 'o' ? [0] : p === 'm' ? [1] : [0, 1]);

// Oude flexdag {day, part} wordt {slots: [{day, part}]}; nieuwe vorm blijft zoals hij is.
export function normFlex(body) {
  const src = Array.isArray(body.slots) ? body.slots : body.day ? [{ day: body.day, part: body.part || '' }] : [];
  const m = {};
  for (const x of src) {
    if (!x || !DAYS.includes(x.day)) continue;
    m[x.day] = [...new Set([...(m[x.day] || []), ...halves(x.part || '')])];
  }
  const slots = DAYS.filter((d) => m[d]).map((d) => ({ day: d, part: m[d].length >= 2 ? '' : m[d][0] === 0 ? 'o' : 'm' }));
  const { day, part, ...rest } = body;
  return { ...rest, slots };
}

export function convert(oud) {
  const state = (oud && oud.state) || oud || {};
  const rows = [];
  const skipped = [];
  for (const coll of COLLS) {
    for (const [id, body] of Object.entries(state[coll] || {})) {
      if (!ID.test(id) || !body || typeof body !== 'object' || Array.isArray(body)) { skipped.push(coll + '/' + id); continue; }
      const data = coll === 'flex' ? normFlex(body) : body;
      if (coll === 'flex' && !data.slots.length) { skipped.push(coll + '/' + id); continue; }
      rows.push({ coll, id, data });
    }
  }
  return { rows, skipped };
}

const q = (s) => "'" + String(s).replace(/'/g, "''") + "'";
// Bestaande documenten in de nieuwe database blijven staan (DO NOTHING).
export function toSql(rows, at = new Date().toISOString(), who = 'import-oude-weekplanning') {
  const out = [];
  for (const r of rows) {
    const d = JSON.stringify(r.data);
    out.push(`INSERT INTO docs (coll, id, data, updated_at, updated_by) VALUES (${q(r.coll)}, ${q(r.id)}, ${q(d)}, ${q(at)}, ${q(who)}) ON CONFLICT (coll, id) DO NOTHING;`);
    out.push(`INSERT INTO log (at, who, action, coll, id, data) VALUES (${q(at)}, ${q(who)}, 'import', ${q(r.coll)}, ${q(r.id)}, ${q(d)});`);
  }
  return out.join('\n') + '\n';
}
