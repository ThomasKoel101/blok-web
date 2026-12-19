// Zuurdesem: voeden, piek, rijzing meten met foto's, het basisrecept en de bakplanner.
// Pure functies (geen DOM), zodat ze testbaar zijn. Tijden in ms, duur in minuten.
// Richtwaarden uit de bakpraktijk, niet per bron geverifieerd.
import { HOUR, isQuiet, ratioPeakH, RATIO_PEAK_H } from './logic.js';

const MIN = 60e3;
export const RATIOS = Object.keys(RATIO_PEAK_H);
const parts = (ratio) => ratio.split(':').map(Number);

// Z2: voedcalculator. "1:2:2" met 150 g totaal → 30 g starter, 60 g bloem, 60 g water.
export function feedAmounts(ratio, totalG) {
  const [s, f, w] = parts(ratio);
  const unit = (Number(totalG) || 0) / (s + f + w);
  return { starter: Math.round(unit * s), flour: Math.round(unit * f), water: Math.round(unit * w) };
}

// Z7: waar zit de starter na het voeden? rijzend → piek → zakkend.
export function feedPhase(feedAt, ratio, temp, now = Date.now()) {
  const [a, b] = ratioPeakH(ratio, temp);
  const from = feedAt + a * HOUR;
  const to = feedAt + b * HOUR;
  const end = feedAt + b * 1.6 * HOUR;
  const phase = now < from ? 'rising' : now <= to ? 'peak' : 'falling';
  return { from, to, end, phase, pct: Math.min(1, Math.max(0, (now - feedAt) / (end - feedAt))) };
}

// Z8: rijspercentage uit de foto. y-waarden zijn fracties van de fotohoogte (0 = boven).
export function risePct(bottom, start, top) {
  const base = bottom - start;
  if (!(base > 0)) return null;
  return Math.round(((bottom - top) / base - 1) * 100);
}

// Z21: basisrecept desembrood met bakkerspercentages (levain apart gerekend).
export const RECIPE = { loafG: 900, hydration: 75, levain: 20, salt: 2 };
export function recipe(loaves = 1, hydration = RECIPE.hydration) {
  const total = Math.max(1, loaves) * RECIPE.loafG;
  const flour = total / (1 + hydration / 100 + RECIPE.levain / 100 + RECIPE.salt / 100);
  const r = (x) => Math.round(x);
  return { flour: r(flour), water: r((flour * hydration) / 100), levain: r((flour * RECIPE.levain) / 100), salt: r((flour * RECIPE.salt) / 100), total: r(total) };
}

// Levain bouwen: genoeg voor het recept plus 20 g om door te kweken.
export function levainBuild(levainG, ratio) {
  return { ...feedAmounts(ratio, levainG + 20), ratio, keep: 20 };
}

// Stappen (Z19). wait = wachten (timer), action = jij doet iets, parallel = loopt naast andere stappen.
export const STEP_MIN = { autolyse: 45, mix: 15, preshape: 10, bench: 25, shape: 15, preheat: 50, bake: 45, cool: 60 };
const tempF = (t) => Math.pow(2, (24 - Math.min(32, Math.max(14, Number(t) || 24))) / 10);

// Z16–Z18: reken terug vanaf "brood uit de oven" (targetAt).
export function planBake({ targetAt, schedule = 'cold', loaves = 1, hydration = 75, temp = 22, inFridge = false, quietStart = '22:00', quietEnd = '07:00', now = Date.now() }) {
  const f = tempF(temp);
  const bakeStart = targetAt - STEP_MIN.bake * MIN;
  const proofMin = schedule === 'cold' ? 12 * 60 : Math.round(120 * f);
  const proofStart = bakeStart - proofMin * MIN;
  const shapeStart = proofStart - STEP_MIN.shape * MIN;
  const benchStart = shapeStart - STEP_MIN.bench * MIN;
  const preshapeStart = benchStart - STEP_MIN.preshape * MIN;
  const bulkMin = Math.round(300 * f);
  const bulkStart = preshapeStart - bulkMin * MIN;
  const mixStart = bulkStart - STEP_MIN.mix * MIN;
  const autolyseStart = mixStart - STEP_MIN.autolyse * MIN;
  const quiet = (at) => isQuiet(new Date(at), quietStart, quietEnd);
  // Levain: kies de verhouding waarvan het bouwmoment buiten je nachtrust valt.
  let ratio = '1:2:2';
  for (const r of ['1:2:2', '1:5:5', '1:1:1']) {
    const [a, b] = ratioPeakH(r, temp);
    if (!quiet(mixStart - ((a + b) / 2) * HOUR)) { ratio = r; break; }
  }
  const [la, lb] = ratioPeakH(ratio, temp);
  const levainAt = mixStart - ((la + lb) / 2) * HOUR;
  const rec = recipe(loaves, hydration);
  const lev = levainBuild(rec.levain, ratio);
  const steps = [];
  if (inFridge) {
    const [wa, wb] = ratioPeakH('1:1:1', temp);
    steps.push({ key: 'wake', at: levainAt - ((wa + wb) / 2) * HOUR, kind: 'action', amounts: { ...feedAmounts('1:1:1', 60), ratio: '1:1:1' } });
  }
  steps.push(
    { key: 'levain', at: levainAt, kind: 'action', amounts: lev },
    { key: 'autolyse', at: autolyseStart, durMin: STEP_MIN.autolyse, kind: 'action', amounts: { flour: rec.flour, water: rec.water - 25 } },
    { key: 'mix', at: mixStart, durMin: STEP_MIN.mix, kind: 'action', amounts: { levain: rec.levain, salt: rec.salt, water: 25 } },
    { key: 'bulk', at: bulkStart, durMin: bulkMin, kind: 'wait', folds: 4, foldEveryMin: 30 },
    { key: 'preshape', at: preshapeStart, durMin: STEP_MIN.preshape, kind: 'action' },
    { key: 'bench', at: benchStart, durMin: STEP_MIN.bench, kind: 'wait' },
    { key: 'shape', at: shapeStart, durMin: STEP_MIN.shape, kind: 'action' },
    { key: schedule === 'cold' ? 'coldProof' : 'proof', at: proofStart, durMin: proofMin, kind: 'wait' },
    { key: 'preheat', at: bakeStart - STEP_MIN.preheat * MIN, durMin: STEP_MIN.preheat, kind: 'action', parallel: true },
    { key: 'bake', at: bakeStart, durMin: STEP_MIN.bake, kind: 'action' },
    { key: 'cool', at: targetAt, durMin: STEP_MIN.cool, kind: 'wait' },
  );
  steps.sort((a, b) => a.at - b.at);
  for (const s of steps) s.night = s.kind === 'action' && quiet(s.at);
  const first = steps[0].at;
  const ok = first >= now - MIN;
  return {
    targetAt, schedule, loaves, hydration, temp, ratio, recipe: rec, levain: lev, steps, ok,
    earliestTarget: ok ? targetAt : targetAt + (now - first) + 10 * MIN,
    nights: steps.filter((s) => s.night).length,
  };
}

// Z25: stap afronden, overslaan of verlengen; volgende stappen schuiven mee.
// Parallelle stappen (oven voorverwarmen) houden hun afstand tot het bakken.
export function shiftFrom(steps, index, deltaMs) {
  return steps.map((s, i) => (i > index ? { ...s, at: s.at + deltaMs } : s));
}

export function completeStep(plan, index, now = Date.now()) {
  const steps = plan.steps.map((s, i) => (i === index ? { ...s, done: true, doneAt: now } : s));
  const next = steps.findIndex((s, i) => i > index && !s.done && !s.parallel);
  if (next === -1) return { ...plan, steps };
  // De volgende stap begint nu (bij een wacht-stap) of zo gepland (als die later is).
  const delta = steps[next].kind === 'wait' || steps[next].at < now ? now - steps[next].at : 0;
  return { ...plan, steps: delta ? shiftFrom(steps, index, delta) : steps };
}

export function extendStep(plan, index, minutes) {
  return { ...plan, steps: shiftFrom(plan.steps, index, minutes * MIN) };
}

export function currentStep(plan, now = Date.now()) {
  const i = plan.steps.findIndex((s) => !s.done);
  return i === -1 ? null : { index: i, step: plan.steps[i], next: plan.steps.slice(i + 1).find((s) => !s.done) || null, due: now >= plan.steps[i].at };
}

// Stretch & folds binnen de bulkrijs (Z23).
export function foldState(step, now = Date.now()) {
  if (!step?.folds) return null;
  const done = step.foldsDone || 0;
  const nextAt = (step.lastFoldAt || step.startedAt || step.at) + step.foldEveryMin * MIN;
  return { done, total: step.folds, nextAt: done < step.folds ? nextAt : null, due: done < step.folds && now >= nextAt };
}
