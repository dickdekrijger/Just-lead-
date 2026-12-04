// Regels van de planning, met verzonnen weken (geen echte gegevens nodig).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { applyOp, emptyState, validateOp, CAP } from '../public/logic.js';

const WK = '2031-W10';
const flexOp = (pm, day, part = '') => ({ coll: 'flex', id: `${WK}_${pm}`, body: { week: WK, pm, day, part } });
const extraOp = (id, pm, day) => ({ coll: 'extra', id, body: { pm, week: WK, day, part: '', status: 'aangevraagd' } });

test('flexdag kiezen mag als er plek is', () => {
  assert.equal(validateOp(emptyState(), flexOp('Yannick', 'ma')), null);
});

test('onbekende persoon, dag of collectie wordt geweigerd', () => {
  assert.ok(validateOp(emptyState(), flexOp('Onbekend', 'ma')));
  assert.ok(validateOp(emptyState(), flexOp('Yannick', 'za')));
  assert.ok(validateOp(emptyState(), { coll: 'hack', id: 'x', body: {} }));
  assert.ok(validateOp(emptyState(), { ...flexOp('Yannick', 'ma'), id: `${WK}_Bart` }));
});

test('verwijderen mag altijd', () => {
  assert.equal(validateOp(emptyState(), { coll: 'flex', id: `${WK}_Yannick`, body: null }), null);
});

test('een volle dag kan niet gekozen worden, ook niet via een extra dag', () => {
  // Maandag zitten standaard 3 mensen (Niels, Michiel, Sietske, Jesse, Dick = 5). Vul aan tot 8.
  let st = emptyState();
  const pms = [['Yannick', 'ma'], ['Steven', 'ma'], ['Bart', 'ma']];
  for (const [pm, d] of pms) {
    const op = flexOp(pm, d);
    assert.equal(validateOp(st, op), null, pm);
    st = applyOp(st, op);
  }
  // Nu 8: Stijn kan maandag niet meer kiezen.
  assert.match(validateOp(st, flexOp('Stijn', 'ma')), /vol/);
  assert.match(validateOp(st, extraOp('r1', 'Sietske', 'di')) ?? 'ok', /ok/); // dinsdag is rustig
  // Een vrije dag van Niels maakt plek.
  st = applyOp(st, { coll: 'off', id: `${WK}_Niels_ma`, body: { week: WK, pm: 'Niels', day: 'ma', part: '' } });
  assert.equal(validateOp(st, flexOp('Stijn', 'ma')), null);
  assert.equal(CAP, 8);
});

test('teamlead mag geen dag toevoegen op een volle dag, wel weghalen', () => {
  let st = emptyState();
  for (const pm of ['Yannick', 'Steven', 'Bart']) st = applyOp(st, flexOp(pm, 'ma'));
  // Niels zit maandag al op de zaak: aanpassen naar een klant mag (hij was er al).
  assert.equal(validateOp(st, { coll: 'lead', id: `${WK}_Niels_ma`, body: { week: WK, pm: 'Niels', day: 'ma', val: 'Klop' } }), null);
  // Michiel is dinsdag standaard vrij; maandag 'Niet aanwezig' mag altijd.
  assert.equal(validateOp(st, { coll: 'lead', id: `${WK}_Michiel_ma`, body: { week: WK, pm: 'Michiel', day: 'ma', val: '' } }), null);
  // Klant van een ander team mag niet.
  assert.ok(validateOp(st, { coll: 'lead', id: `${WK}_Niels_ma`, body: { week: WK, pm: 'Niels', day: 'ma', val: 'Kwakernaak' } }));
});

test('extra dag op een dag waarop je al ingepland bent wordt geweigerd', () => {
  assert.match(validateOp(emptyState(), extraOp('r2', 'Sietske', 'ma')), /al ingepland/);
  // Status wijzigen van een bestaande aanvraag kan zonder nieuwe controle
  let st = applyOp(emptyState(), extraOp('r3', 'Sietske', 'di'));
  assert.equal(validateOp(st, { coll: 'extra', id: 'r3', body: { ...st.extra.r3, status: 'akkoord' } }), null);
});
