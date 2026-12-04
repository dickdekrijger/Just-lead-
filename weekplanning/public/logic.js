// Gedeelde planningslogica: draait in de browser én in de Worker (server).
// De server gebruikt dezelfde regels om te controleren of een dag vol is,
// zodat twee mensen niet tegelijk de laatste plek kunnen pakken.

export const DAYS = ['ma', 'di', 'wo', 'do', 'vr'];
export const DL = ['Maandag', 'Dinsdag', 'Woensdag', 'Donderdag', 'Vrijdag'];
export const CAP = 8;

// [teamlead, [[naam, vast rooster ('' = afwezig, '*' = op de zaak), klant flexdag ('' = geen flexdag)], ...]]
export const TEAMS = [
  ['Niels', [['Niels', ['*', 'Klop', 'Buto', 'Klop', 'Tsjecho'], ''], ['Yannick', ['', 'Klop', '', '', ''], 'Klop'], ['Steven', ['', '', '', '', 'Tsjecho'], 'Buto']]],
  ['Michiel', [['Michiel', ['HHGorkum', '', 'Verschoor', 'HHGorkum', 'HHGorkum'], ''], ['Sietske', ['HHGorkum', '', 'Verschoor', '', 'Verschoor'], ''], ['Jesse', ['HHGorkum', '', '', '', ''], 'HHGorkum']]],
  ['Dick', [['Dick', ['Wouwse Hof', 'Kwakernaak', 'Wouwse Hof', '*', 'Kwakernaak'], ''], ['Bart', ['', '', '', '', 'Kwakernaak'], 'Kwakernaak'], ['Stijn', ['', '', 'Wouwse Hof', '', ''], 'Wouwse Hof']]],
];
// [weergavenaam, code, teamlead, waarde per maand]
export const KL = [
  ['Klop / Maxima', 'Klop', 'Niels', 10000], ['Tsjecho', 'Tsjecho', 'Niels', 5000], ['Buto', 'Buto', 'Niels', 5000],
  ['Houthandel Gorinchem', 'HHGorkum', 'Michiel', 15000], ['Verschoor', 'Verschoor', 'Michiel', 7500],
  ['Kwakernaak', 'Kwakernaak', 'Dick', 10000], ['Wouwse Hof', 'Wouwse Hof', 'Dick', 10000],
];
export const PM = {};
TEAMS.forEach(([tl, rows]) => rows.slice(1).forEach(([n, d, f]) => { PM[n] = { tl, vast: d, flex: f }; }));
// Wie een extra dag goedkeurt: teamlead voor powermarketeers, Dick voor Niels en Michiel, Niels voor Dick.
export const APPROVER = { Niels: 'Dick', Michiel: 'Dick', Dick: 'Niels' };
// Vaste vrije dagen, elke week, tenzij een teamlead zijn vakje die week aanpast.
export const STDVRIJ = { Michiel: ['di'] };
// Feestdagen: iedereen vrij.
export const HOL = { '2026-12-25': 'Eerste Kerstdag', '2027-01-01': 'Nieuwjaarsdag' };
// Bezetting per week volgens het tabblad Personeelsplanning (h/o/m/''). Leeg = vast rooster.
export const SHEETWK = {};
// Mensen uit de sheet die niet in de teams staan maar wel meetellen.
export const OVERIG = {};
export const PT = { '': 'hele dag', o: 'ochtend', m: 'middag' };
export const halves = (p) => (p === 'o' ? [0] : p === 'm' ? [1] : [0, 1]);

export const PEOPLE = [];
TEAMS.forEach(([tl, rows]) => rows.forEach(([n, d, f], ri) => PEOPLE.push({ n, d, f, ri, tl })));
export const person = (n) => PEOPLE.find((p) => p.n === n) || null;

export function wkDate(wk, i) {
  const [y, w] = wk.split('-W').map(Number);
  const j4 = new Date(y, 0, 4);
  return new Date(y, 0, 4 - ((j4.getDay() + 6) % 7) + (w - 1) * 7 + i);
}
export function holOf(i, wk) {
  const d = wkDate(wk, i);
  const k = d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  return HOL[k] || '';
}

/**
 * Rekenregels op basis van de gedeelde staat.
 * S = { flex: {id: {...}}, extra: [{id, ...}], off: {id: {...}}, lead: {id: {...}} }
 * S wordt bij elke aanroep opnieuw gelezen, dus de aanroeper mag de velden vervangen.
 */
export function makeLogic(S) {
  const swOf = (n, wk) => (SHEETWK[wk] && SHEETWK[wk][n]) || null;
  const flexOf = (n, wk) => {
    const s = swOf(n, wk);
    if (s) {
      const p = PM[n];
      if (!p || !p.flex) return '';
      const i = s.findIndex((x, k) => x && !p.vast[k]);
      return i < 0 ? '' : DAYS[i];
    }
    const r = S.flex[wk + '_' + n];
    return r ? r.day : '';
  };
  const extraOf = (n, wk) => S.extra.filter((r) => r.pm === n && r.week === wk && r.status !== 'afgewezen');
  const eff = (n, d, wk) => d.map((c, i) => { const r = S.lead[wk + '_' + n + '_' + DAYS[i]]; return r ? r.val : c; });
  const flexPartOf = (n, wk, fallback = '') => {
    const s = swOf(n, wk);
    if (s) { const d = flexOf(n, wk); const x = d ? s[DAYS.indexOf(d)] : ''; return x === 'h' ? '' : x; }
    const r = S.flex[wk + '_' + n];
    return r ? (r.part || '') : fallback;
  };
  // Is persoon n in dagdeel h (0 ochtend, 1 middag) van dag i in De Kapel?
  function hv(n, ri, d, i, wk, h) {
    if (holOf(i, wk)) return false;
    const o = S.off[wk + '_' + n + '_' + DAYS[i]];
    if (o && halves(o.part || '').includes(h)) return false;
    const s = swOf(n, wk);
    if (s) { const x = s[i]; return x === 'h' || (x === 'o' && h === 0) || (x === 'm' && h === 1); }
    if (eff(n, d, wk)[i] !== '') return true;
    if (ri > 0 && flexOf(n, wk) === DAYS[i] && halves(flexPartOf(n, wk)).includes(h)) return true;
    if (extraOf(n, wk).some((r) => r.day === DAYS[i] && halves(r.part || '').includes(h))) return true;
    return false;
  }
  // Aantal mensen in De Kapel op dag i (drukste dagdeel binnen `part`), zonder `skip`.
  function present(i, wk, skip, part = '') {
    let best = 0;
    halves(part).forEach((h) => {
      let c = 0;
      PEOPLE.forEach(({ n, d, ri }) => { if (n !== skip && hv(n, ri, d, i, wk, h)) c++; });
      const ov = OVERIG[wk];
      if (ov) Object.keys(ov).forEach((nm) => { const x = ov[nm][i]; if (x === 'h' || (x === 'o' && h === 0) || (x === 'm' && h === 1)) c++; });
      best = Math.max(best, c);
    });
    return best;
  }
  return { swOf, flexOf, extraOf, eff, flexPartOf, hv, present };
}

// ---------- Opslag: gedeelde staat en wijzigingen (ops) ----------

export const COLLS = ['flex', 'extra', 'off', 'lead'];
export const emptyState = () => ({ flex: {}, extra: {}, off: {}, lead: {} });

/** Past één wijziging toe op een staat (collecties als {id: body}). Geeft een nieuwe staat terug. */
export function applyOp(state, op) {
  const next = { ...state, [op.coll]: { ...state[op.coll] } };
  if (op.body === null) delete next[op.coll][op.id];
  else next[op.coll][op.id] = op.body;
  return next;
}

/** Zet opgeslagen staat (extra als map) om naar de vorm die makeLogic verwacht (extra als lijst). */
export function toLogicState(state) {
  return {
    flex: state.flex,
    off: state.off,
    lead: state.lead,
    extra: Object.entries(state.extra).map(([id, r]) => ({ id, ...r })),
  };
}

const WEEK_RE = /^\d{4}-W\d{2}$/;
const isWeek = (w) => typeof w === 'string' && WEEK_RE.test(w);
const isDay = (d) => DAYS.includes(d);
const isPart = (p) => p === '' || p === 'o' || p === 'm';

/**
 * Controleert een wijziging tegen de huidige staat. Geeft null bij akkoord,
 * of een Nederlandse foutmelding. Draait op de server vóór het opslaan.
 */
export function validateOp(state, op) {
  if (!op || typeof op !== 'object') return 'Ongeldige wijziging';
  const { coll, id, body } = op;
  if (!COLLS.includes(coll)) return 'Onbekend onderdeel';
  if (typeof id !== 'string' || !/^[\w\- ]{1,80}$/.test(id)) return 'Ongeldige sleutel';
  if (body === null) return null; // verwijderen mag altijd
  if (typeof body !== 'object' || Array.isArray(body)) return 'Ongeldige inhoud';
  if (JSON.stringify(body).length > 2000) return 'Te veel gegevens';

  const L = makeLogic(toLogicState(state));
  const p = person(body.pm);
  if (!p) return 'Onbekende persoon';
  if (!isWeek(body.week)) return 'Ongeldige week';
  if (!isDay(body.day)) return 'Ongeldige dag';
  const i = DAYS.indexOf(body.day);

  if (coll === 'flex') {
    if (id !== body.week + '_' + body.pm) return 'Sleutel past niet bij de inhoud';
    if (!PM[body.pm] || !PM[body.pm].flex) return 'Deze persoon heeft geen flexdag';
    if (!isPart(body.part || '')) return 'Ongeldig dagdeel';
    if (holOf(i, body.week)) return 'Dat is een feestdag';
    if (L.present(i, body.week, body.pm, body.part || '') >= CAP) return 'Die dag is vol, kies een andere dag';
    return null;
  }
  if (coll === 'lead') {
    if (id !== body.week + '_' + body.pm + '_' + body.day) return 'Sleutel past niet bij de inhoud';
    if (p.ri !== 0) return 'Alleen teamleads passen hun vaste dagen aan';
    const allowed = KL.filter((k) => k[2] === body.pm).map((k) => k[1]).concat(['*', '']);
    if (!allowed.includes(body.val)) return 'Ongeldige keuze';
    const here = L.eff(body.pm, p.d, body.week)[i] !== '';
    if (body.val !== '' && !here && L.present(i, body.week, body.pm) >= CAP) return 'De Kapel is die dag vol';
    return null;
  }
  if (coll === 'off') {
    if (id !== body.week + '_' + body.pm + '_' + body.day) return 'Sleutel past niet bij de inhoud';
    if (!isPart(body.part || '')) return 'Ongeldig dagdeel';
    if (body.kind !== undefined && body.kind !== 'vakantie') return 'Ongeldig soort vrij';
    return null;
  }
  if (coll === 'extra') {
    if (!['aangevraagd', 'akkoord', 'afgewezen'].includes(body.status)) return 'Ongeldige status';
    if (!isPart(body.part || '')) return 'Ongeldig dagdeel';
    const old = state.extra[id];
    const sameSlot = old && old.pm === body.pm && old.week === body.week && old.day === body.day && (old.part || '') === (body.part || '');
    if (!sameSlot) {
      // nieuwe aanvraag of verplaatst: dag moet vrij zijn en er moet plek zijn
      const busy = L.eff(body.pm, p.d, body.week)[i] !== '' || L.flexOf(body.pm, body.week) === body.day
        || L.extraOf(body.pm, body.week).some((r) => r.day === body.day && r.id !== id);
      if (busy) return 'Je bent die dag al ingepland';
      if (L.present(i, body.week, body.pm, body.part || '') >= CAP) return 'Die dag is vol, kies een andere dag';
    }
    return null;
  }
  return 'Onbekend onderdeel';
}
