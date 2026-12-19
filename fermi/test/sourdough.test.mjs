import test from 'node:test';
import assert from 'node:assert/strict';
import { feedAmounts, feedPhase, risePct, recipe, levainBuild, planBake, completeStep, extendStep, currentStep, foldState } from '../js/sourdough.js';
import { ratioPeakH, starterPeak, HOUR } from '../js/logic.js';

const t0 = Date.parse('2026-12-04T09:00:00');

test('voedcalculator', () => {
  assert.deepEqual(feedAmounts('1:2:2', 150), { starter: 30, flour: 60, water: 60 });
  assert.deepEqual(feedAmounts('1:1:1', 90), { starter: 30, flour: 30, water: 30 });
});

test('piek: verhouding en temperatuur', () => {
  assert.deepEqual(ratioPeakH('1:1:1', 24), [4, 6]);
  const [a] = ratioPeakH('1:5:5', 24);
  assert.ok(a > ratioPeakH('1:2:2', 24)[0]);
  assert.ok(ratioPeakH('1:2:2', 18)[0] > ratioPeakH('1:2:2', 24)[0], 'kouder is trager');
  assert.equal(feedPhase(t0, '1:1:1', 24, t0 + 2 * HOUR).phase, 'rising');
  assert.equal(feedPhase(t0, '1:1:1', 24, t0 + 5 * HOUR).phase, 'peak');
  assert.equal(feedPhase(t0, '1:1:1', 24, t0 + 8 * HOUR).phase, 'falling');
  const jar = { starter: true, location: 'counter', burps: [new Date(t0).toISOString()], feeds: [{ at: new Date(t0).toISOString(), ratio: '1:5:5', temp: 24 }] };
  assert.equal(starterPeak(jar, t0).from, t0 + 10 * HOUR);
});

test('rijzing uit foto', () => {
  assert.equal(risePct(0.9, 0.6, 0.3), 100);
  assert.equal(risePct(0.9, 0.6, 0.45), 50);
  assert.equal(risePct(0.5, 0.6, 0.3), null);
});

test('basisrecept desembrood', () => {
  const r = recipe(1, 75);
  assert.equal(r.total, 900);
  assert.ok(Math.abs(r.flour + r.water + r.levain + r.salt - 900) <= 2);
  assert.equal(r.salt, Math.round(r.flour * 0.02));
  assert.equal(levainBuild(r.levain, '1:2:2').keep, 20);
});

test('bakplanner: koude rijs, terugrekenen en volgorde', () => {
  const target = Date.parse('2026-12-06T10:00:00');
  const p = planBake({ targetAt: target, schedule: 'cold', temp: 24, now: t0 });
  assert.ok(p.ok);
  const keys = p.steps.map((s) => s.key);
  assert.deepEqual(keys.slice(0, 3), ['levain', 'autolyse', 'mix']);
  assert.ok(keys.includes('coldProof'));
  const bake = p.steps.find((s) => s.key === 'bake');
  assert.equal(bake.at, target - 45 * 60e3);
  const cold = p.steps.find((s) => s.key === 'coldProof');
  assert.equal(cold.durMin, 720);
  for (let i = 1; i < p.steps.length; i++) assert.ok(p.steps[i].at >= p.steps[i - 1].at);
  assert.equal(p.recipe.total, 900);
});

test('bakplanner: starter uit de koelkast, te vroeg doel en nachtrust', () => {
  const target = t0 + 6 * HOUR;
  const p = planBake({ targetAt: target, schedule: 'same', inFridge: true, temp: 22, now: t0 });
  assert.equal(p.steps[0].key, 'wake');
  assert.equal(p.ok, false);
  assert.ok(p.earliestTarget > target);
  const q = planBake({ targetAt: p.earliestTarget, schedule: 'same', inFridge: true, temp: 22, now: t0 });
  assert.equal(q.ok, true);
});

test('bakmodus: afronden schuift het schema, verlengen ook', () => {
  const p = planBake({ targetAt: Date.parse('2026-12-06T10:00:00'), schedule: 'cold', temp: 24, now: t0 });
  const lev = p.steps.findIndex((s) => s.key === 'levain');
  const late = p.steps[lev + 1].at + 30 * 60e3;
  const q = completeStep(p, lev, late);
  assert.equal(q.steps[lev].done, true);
  assert.equal(q.steps[lev + 1].at, p.steps[lev + 1].at + 30 * 60e3, 'volgende stap schuift op als je later klaar bent');
  const r = extendStep(q, lev + 1, 15);
  assert.equal(r.steps[lev + 2].at, q.steps[lev + 2].at + 15 * 60e3);
  assert.equal(currentStep(r, late).index, lev + 1);
  const bulk = { key: 'bulk', at: t0, folds: 4, foldEveryMin: 30 };
  assert.equal(foldState(bulk, t0 + 31 * 60e3).due, true);
  assert.equal(foldState({ ...bulk, foldsDone: 4 }, t0).nextAt, null);
});
