// Pure fermentatielogica: geen DOM, geen opslag. Alles krijgt `now` (ms) mee zodat het
// testbaar is en de stemming van een karakter altijd een vertaling van data is.

export const HOUR = 3600e3;
export const DAY = 24 * HOUR;

export const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const ts = (v) => (typeof v === 'number' ? v : Date.parse(v));

// F10: warmer = sneller. Vuistregel: elke 10 °C verschil verdubbelt/halveert de duur.
export function tempFactor(tempC) {
  if (tempC === null || tempC === undefined || tempC === '' || Number.isNaN(Number(tempC))) return 1;
  return Math.pow(2, (20 - clamp(Number(tempC), 10, 32)) / 10);
}

// Startparameters van een nieuw potje, gekopieerd uit het template zodat eigen
// aanpassingen en eigen templates (F12) los van de bibliotheek blijven werken.
export function jarFromTemplate(tpl, fields = {}, now = Date.now()) {
  return {
    id: fields.id || `j${now.toString(36)}${Math.random().toString(36).slice(2, 6)}`,
    name: fields.name || tpl.name?.nl || 'Potje',
    templateId: tpl.id,
    species: tpl.species,
    startedAt: new Date(fields.startedAt ? ts(fields.startedAt) : now).toISOString(),
    volumeL: fields.volumeL ?? 1,
    photo: fields.photo || null,
    saltPct: tpl.salt ? fields.saltPct ?? tpl.salt.def : null,
    saltMin: tpl.salt ? tpl.salt.min : null,
    vegG: fields.vegG ?? null,
    waterG: fields.waterG ?? null,
    ambientTemp: fields.ambientTemp ?? 20,
    minH: fields.minH ?? tpl.minH,
    maxH: fields.maxH ?? tpl.maxH,
    action: tpl.action,
    burp: (tpl.burp || []).map((b) => ({ ...b })),
    tasteEveryH: tpl.tasteEveryH,
    fridgeDays: tpl.fridgeDays,
    pressure: !!tpl.pressure,
    veg: !!tpl.veg,
    long: !!tpl.long,
    continent: tpl.continent,
    avatar: tpl.avatar || null,
    tempFixed: !!tpl.tempFixed,
    // Starter (bijv. zuurdesem): geen einde, wel een plek (aanrecht of koelkast) met een eigen voedritme.
    starter: !!tpl.starter,
    location: tpl.starter ? 'counter' : undefined,
    feedCounterH: tpl.feedCounterH,
    starterUse: tpl.starterUse,
    peakH: tpl.peakH,
    feedFridgeH: tpl.feedFridgeH,
    recipe: tpl.recipe || null,
    nextPhase: tpl.nextPhase || null,
    // Sauzen: na het fermenteren eerst pureren, daarna bottelen (= oogsten).
    blend: !!tpl.blend,
    status: 'active',
    phase: 1,
    burps: [],
    log: [],
    history: [],
    createdAt: new Date(now).toISOString(),
  };
}

// F2: benodigd zout in gram op basis van gewicht groente + water.
export function saltGrams(vegG, waterG, pct) {
  const total = (Number(vegG) || 0) + (Number(waterG) || 0);
  if (!total || !pct) return 0;
  return Math.round(total * Number(pct)) / 100;
}

// V2: 'low' onder de veilige ondergrens, 'high' ruim boven het maximum (smaak, geen gevaar).
export function saltWarning(salt, pct) {
  if (!salt || pct === null || pct === undefined || pct === '') return null;
  const p = Number(pct);
  if (salt.min > 0 && p < salt.min) return 'low';
  if (p > salt.max * 1.5) return 'high';
  return null;
}

// F3: doelvenster en status.
export function progress(jar, now = Date.now()) {
  const start = ts(jar.startedAt);
  const elapsedH = Math.max(0, (now - start) / HOUR);
  // Vaste temperatuur (bijv. yoghurt op 43 °C): de duur schuift niet mee.
  const f = jar.tempFixed ? 1 : tempFactor(jar.ambientTemp);
  const minH = jar.minH * f;
  const maxH = jar.maxH * f;
  const harvestH = minH + (maxH - minH) / 2;
  let stage;
  if (jar.starter) stage = elapsedH < minH ? 'active' : 'established';
  else if (elapsedH < minH) stage = 'active';
  else if (elapsedH < harvestH) stage = 'tasteReady';
  else if (elapsedH <= maxH) stage = 'harvestReady';
  else stage = 'overdue';
  return {
    elapsedH, minH, maxH, harvestH, stage,
    pct: maxH ? clamp(elapsedH / maxH, 0, 1) : 1,
    minPct: maxH ? minH / maxH : 0,
    tasteAt: start + minH * HOUR,
    harvestAt: start + harvestH * HOUR,
    endAt: start + maxH * HOUR,
  };
}

export function burpEveryAt(schedule, elapsedH) {
  let every = 0;
  for (const s of schedule || []) if (elapsedH >= s.fromH) every = s.everyH;
  return every;
}

// F4: wanneer moet er weer geburpt (of geschud / gecheckt) worden?
export function burpState(jar, now = Date.now()) {
  if (jar.status !== 'active' || !jar.burp?.length || jar.action === 'none') return null;
  const start = ts(jar.startedAt);
  const last = jar.burps.length ? ts(jar.burps[jar.burps.length - 1]) : start;
  const every = jar.starter ? starterFeedH(jar) : burpEveryAt(jar.burp, Math.max(0, (last - start) / HOUR));
  if (!every) return null;
  let dueAt = last + every * HOUR;
  // Net uit de koelkast gehaald om te bakken: meteen voeden.
  if (jar.starter && jar.location !== 'fridge' && jar.movedAt && ts(jar.movedAt) > last) dueAt = Math.min(dueAt, ts(jar.movedAt));
  const lateH = (now - dueAt) / HOUR;
  return { dueAt, lateH, everyH: every, last, due: lateH >= 0, late: lateH > 12 };
}

export function lastTaste(jar) {
  for (let i = jar.log.length - 1; i >= 0; i--) if (jar.log[i].kind === 'taste') return ts(jar.log[i].at);
  return null;
}

export const starterFeedH = (jar) => (jar.location === 'fridge' ? jar.feedFridgeH || 7 * 24 : jar.feedCounterH || 24);

// Piek na het voeden (zuurdesem 4 tot 8 uur, ginger bug 2 tot 6 uur): het moment om te bakken of te brouwen.
// Zuurdesem: piekvenster per voedverhouding bij 24 °C (richtwaarden); kouder is trager.
export const RATIO_PEAK_H = { '1:1:1': [4, 6], '1:2:2': [6, 8], '1:5:5': [10, 12] };
export function ratioPeakH(ratio, tempC = 24) {
  const [a, b] = RATIO_PEAK_H[ratio] || RATIO_PEAK_H['1:2:2'];
  const t = Number(tempC);
  const f = Number.isFinite(t) && tempC !== '' && tempC !== null ? Math.pow(2, (24 - clamp(t, 12, 32)) / 10) : 1;
  return [a * f, b * f];
}

export function starterPeak(jar, now = Date.now()) {
  if (!jar.starter || jar.location === 'fridge' || !jar.burps.length) return null;
  const last = ts(jar.burps[jar.burps.length - 1]);
  if (jar.movedAt && ts(jar.movedAt) > last) return null;
  const feed = jar.feeds?.length ? jar.feeds[jar.feeds.length - 1] : null;
  const [a, b] = feed && ts(feed.at) === last ? ratioPeakH(feed.ratio, feed.temp) : jar.peakH || [4, 8];
  const from = last + a * HOUR;
  const to = last + b * HOUR;
  return { from, to, now: now >= from && now <= to, soon: now < from };
}

export function tasteState(jar, now = Date.now()) {
  // Sauzen die gepureerd worden proef je pas bij het pureren, niet tijdens het fermenteren.
  if (jar.status !== 'active' || jar.starter || jar.blend) return null;
  const p = progress(jar, now);
  const lt = lastTaste(jar);
  const dueAt = lt && lt >= p.tasteAt ? lt + jar.tasteEveryH * HOUR : p.tasteAt;
  return { dueAt, due: now >= dueAt && p.stage !== 'active' };
}

// Tamagotchi-stemming: altijd afgeleid van de echte status (nooit willekeurig).
export function mood(jar, now = Date.now()) {
  if (jar.status !== 'active') return 'retired';
  const p = progress(jar, now);
  const b = burpState(jar, now);
  if (jar.starter) {
    if (jar.location === 'fridge') return b && b.late ? 'hungry' : 'chilling';
    if (b && b.due) return 'hungry';
    if (p.stage === 'established' && starterPeak(jar, now)?.now) return 'peak';
    return p.elapsedH < Math.min(48, p.minH * 0.3) ? 'sleepy' : 'happy';
  }
  if (b && jar.action === 'burp') {
    if (b.late) return 'stressed';
    if (b.due) return 'bloated';
  }
  if (p.stage === 'overdue') return 'tired';
  if (p.stage === 'harvestReady') return 'proud';
  if (p.stage === 'tasteReady' && !jar.blend) return 'curious';
  if (p.elapsedH < Math.min(48, p.minH * 0.3)) return 'sleepy';
  return 'happy';
}

// Hoe opgeblazen het karakter is: 0 (normaal) tot 1 (maximaal, 12 uur te laat).
export function bloat(jar, now = Date.now()) {
  const b = burpState(jar, now);
  if (!b || jar.action !== 'burp' || !b.due) return 0;
  return clamp(0.25 + b.lateH / 16, 0.25, 1);
}

// F5: taken met urgentie. Hoger = eerder in de lijst.
export function tasks(jar, now = Date.now()) {
  if (jar.status !== 'active') return [];
  const out = [];
  const p = progress(jar, now);
  const b = burpState(jar, now);
  if (b && b.due) {
    const pressure = jar.pressure && jar.action === 'burp' && b.lateH >= 2;
    out.push({
      type: jar.action, dueAt: b.dueAt, lateH: b.lateH, late: b.late, urgent: pressure || b.late,
      pressure, score: (pressure ? 200 : b.late ? 150 : 100) + Math.min(b.lateH, 48),
    });
  }
  if (jar.starter) return out;
  if (p.stage === 'overdue') out.push({ type: 'overdue', dueAt: p.endAt, score: 90 });
  else if (p.stage === 'harvestReady') out.push({ type: jar.blend ? 'blend' : 'harvest', dueAt: p.harvestAt, score: 70 });
  const t = tasteState(jar, now);
  if (t && t.due && p.stage !== 'overdue') out.push({ type: 'taste', dueAt: t.dueAt, score: 60 });
  return out;
}

// Wat komt er later vandaag nog (of morgen) aan?
export function upcoming(jar, now = Date.now(), horizonH = 24) {
  if (jar.status !== 'active') return [];
  const out = [];
  const until = now + horizonH * HOUR;
  const b = burpState(jar, now);
  if (b && !b.due && b.dueAt <= until) out.push({ type: jar.action, dueAt: b.dueAt });
  const t = tasteState(jar, now);
  if (t && !t.due && t.dueAt <= until) out.push({ type: 'taste', dueAt: t.dueAt });
  return out;
}

export function today(jars, now = Date.now()) {
  const urgent = [];
  const later = [];
  const calm = [];
  for (const jar of jars.filter((j) => j.status === 'active')) {
    const ts_ = tasks(jar, now);
    if (ts_.length) urgent.push({ jar, tasks: ts_, score: Math.max(...ts_.map((x) => x.score)) });
    else {
      const up = upcoming(jar, now);
      if (up.length) later.push({ jar, tasks: up, score: -Math.min(...up.map((x) => x.dueAt)) });
      else calm.push({ jar, tasks: [], score: 0 });
    }
  }
  urgent.sort((a, b) => b.score - a.score);
  later.sort((a, b) => b.score - a.score);
  return { urgent, later, calm };
}

// F6: stil-uur, bijv. 22:00 tot 08:00 (over middernacht heen).
export function isQuiet(date, start, end) {
  if (!start || !end || start === end) return false;
  const m = date.getHours() * 60 + date.getMinutes();
  const toM = (s) => { const [h, mm] = s.split(':').map(Number); return h * 60 + mm; };
  const s = toM(start);
  const e = toM(end);
  return s < e ? m >= s && m < e : m >= s || m < e;
}

// Lijst van meldingen die nu verstuurd zouden moeten worden. `key` maakt ze uniek,
// zodat dezelfde burp niet twee keer gemeld wordt.
export function dueNotifications(jars, now = Date.now(), settings = {}) {
  const quiet = isQuiet(new Date(now), settings.quietStart, settings.quietEnd);
  const out = [];
  for (const jar of jars) {
    for (const task of tasks(jar, now)) {
      if (task.type === 'overdue') continue;
      const urgent = !!task.pressure;
      if (quiet && !(urgent && settings.urgentInQuiet !== false)) continue;
      const stamp = Math.round(task.dueAt / 60000);
      out.push({ key: `${jar.id}:${task.type}:${stamp}${urgent ? ':u' : ''}`, jar, task, urgent });
    }
  }
  return out;
}

// Burps achteraf toevoegen, verplaatsen of verwijderen. De lijst blijft op tijd gesorteerd,
// want burpState rekent vanaf de laatste.
const sortBurps = (list) => [...new Set(list)].sort((a, b) => ts(a) - ts(b));
export function burpCheck(jar, at, now = Date.now()) {
  if (at > now + 60e3) return 'future';
  if (at < ts(jar.startedAt) - 60e3) return 'beforeStart';
  return null;
}
export const addBurp = (jar, at) => ({ ...jar, burps: sortBurps([...jar.burps, new Date(at).toISOString()]) });
export const moveBurp = (jar, oldIso, at) => ({ ...jar, burps: sortBurps([...jar.burps.filter((b) => b !== oldIso), new Date(at).toISOString()]) });
export const removeBurp = (jar, iso) => ({ ...jar, burps: jar.burps.filter((b) => b !== iso) });

// F8: oogsten.
export function harvest(jar, now = Date.now(), rating = null) {
  const at = new Date(now).toISOString();
  return {
    ...jar,
    status: 'fridge',
    harvestedAt: at,
    bestBefore: new Date(now + jar.fridgeDays * DAY).toISOString(),
    rating: rating ?? jar.rating ?? null,
    log: [...jar.log, { id: `e${now}`, at, kind: 'event', event: jar.blend ? 'bottle' : 'harvest' }],
  };
}

// F11: tweede fase (bijv. kombucha F1 naar F2). Zelfde karakter-ID, nieuwe klok.
export function startNextPhase(jar, nextTpl, now = Date.now()) {
  const at = new Date(now).toISOString();
  const base = jarFromTemplate(nextTpl, {}, now);
  return {
    ...jar,
    templateId: nextTpl.id,
    species: nextTpl.species,
    avatar: nextTpl.avatar || null,
    startedAt: at,
    minH: nextTpl.minH,
    maxH: nextTpl.maxH,
    action: base.action,
    burp: base.burp,
    tasteEveryH: base.tasteEveryH,
    fridgeDays: base.fridgeDays,
    pressure: base.pressure,
    nextPhase: null,
    phase: (jar.phase || 1) + 1,
    burps: [],
    history: [...(jar.history || []), { templateId: jar.templateId, startedAt: jar.startedAt, endedAt: at }],
    log: [...jar.log, { id: `e${now}`, at, kind: 'event', event: 'phase', to: nextTpl.id }],
  };
}

// F12: eigen template van een geslaagde batch, met de werkelijke duur als richtlijn.
export function templateFromJar(jar, baseTpl, name, now = Date.now()) {
  const end = ts(jar.harvestedAt || now);
  const actualH = Math.max(1, Math.round((end - ts(jar.startedAt)) / HOUR / tempFactor(jar.ambientTemp)));
  return {
    ...baseTpl,
    id: `custom-${now.toString(36)}`,
    custom: true,
    baseId: baseTpl.id,
    name: { nl: name, en: name },
    salt: baseTpl.salt ? { ...baseTpl.salt, def: jar.saltPct ?? baseTpl.salt.def } : null,
    minH: Math.max(1, Math.round(actualH * 0.85)),
    maxH: Math.round(actualH * 1.25),
    names: [jar.name, ...(baseTpl.names || [])],
    avatar: jar.avatar || baseTpl.avatar || null,
    recipe: jar.recipe || baseTpl.recipe || null,
  };
}

// ---- Verzameling, streaks en badges (T4, T5) ----

export function fermidex(jars) {
  const set = new Set();
  for (const j of jars) {
    if (j.harvestedAt) {
      set.add(j.templateId);
      for (const h of j.history || []) set.add(h.templateId);
    }
  }
  return set;
}

const dayKey = (t) => { const d = new Date(t); return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`; };

// Streak: aaneengesloten dagen (terug vanaf vandaag) waarop alle burps binnen 12 uur
// gedaan zijn. Dagen zonder burp-werk breken de streak niet, maar tellen ook niet mee.
export function burpStreak(jars, now = Date.now()) {
  const days = new Map();
  const mark = (t, ok) => {
    const k = dayKey(t);
    const d = days.get(k) || { ok: 0, late: 0 };
    ok ? d.ok++ : d.late++;
    days.set(k, d);
  };
  for (const jar of jars) {
    if (jar.action !== 'burp' || !jar.burp?.length) continue;
    const start = ts(jar.startedAt);
    let last = start;
    for (const b of jar.burps) {
      const t = ts(b);
      const every = burpEveryAt(jar.burp, (last - start) / HOUR);
      mark(t, t - (last + every * HOUR) <= 12 * HOUR);
      last = t;
    }
    const st = burpState(jar, now);
    if (st && st.late) mark(now, false);
  }
  let streak = 0;
  for (let i = 0; i < 400; i++) {
    const d = days.get(dayKey(now - i * DAY));
    if (!d) continue;
    if (d.late) break;
    streak++;
  }
  return streak;
}

// Elke badge heeft een doel (goal) en een huidige stand (value), zodat je de voortgang ziet.
export const WORLD = ['europe', 'asia', 'africa', 'americas'];
export const BADGES = [
  { id: 'firstJar', icon: '🫙', goal: 1, value: (s) => s.jars.length },
  { id: 'firstHarvest', icon: '🧺', goal: 1, value: (s) => s.harvested },
  { id: 'streak7', icon: '🔥', goal: 7, unit: 'days', value: (s) => s.streak },
  { id: 'burps50', icon: '💨', goal: 50, value: (s) => s.burps },
  { id: 'collector5', icon: '📚', goal: 5, value: (s) => s.dex.size },
  { id: 'secondPhase', icon: '🍾', goal: 1, value: (s) => s.jars.filter((j) => (j.history || []).length > 0).length },
  { id: 'patient', icon: '🧘', goal: 1, value: (s) => s.jars.filter((j) => j.long && j.harvestedAt).length },
  { id: 'world', icon: '🌍', goal: WORLD.length, value: (s) => WORLD.filter((c) => s.continents.has(c)).length, missing: (s) => WORLD.filter((c) => !s.continents.has(c)) },
];

export function badgeStats(jars, templates, now = Date.now()) {
  const dex = fermidex(jars);
  const byId = Object.fromEntries(templates.map((t) => [t.id, t]));
  const continents = new Set([...dex].map((id) => byId[id]?.continent).filter(Boolean));
  return {
    jars,
    dex,
    continents,
    harvested: jars.filter((j) => j.harvestedAt).length,
    burps: jars.reduce((n, j) => n + j.burps.length, 0),
    streak: burpStreak(jars, now),
  };
}

export function earnedBadges(jars, templates, now = Date.now()) {
  const s = badgeStats(jars, templates, now);
  return BADGES.map((b) => {
    const value = b.value(s);
    return { ...b, value: Math.min(value, b.goal), earned: value >= b.goal, pct: Math.min(1, value / b.goal), missing: b.missing ? b.missing(s) : null };
  });
}

// ---- N5: CSV-export ----

const csvCell = (v) => {
  if (v === null || v === undefined) return '';
  const s = String(v);
  return /[",\n;]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

export function toCSV(jars) {
  const head = ['jar_id', 'jar_name', 'type', 'started_at', 'status', 'salt_pct', 'temp_c',
    'harvested_at', 'rating', 'entry_at', 'entry_kind', 'taste', 'text', 'observations'];
  const rows = [head];
  for (const j of jars) {
    const base = [j.id, j.name, j.templateId, j.startedAt, j.status, j.saltPct, j.ambientTemp, j.harvestedAt, j.rating];
    const entries = [
      ...j.burps.map((b) => ({ at: b, kind: j.action })),
      ...j.log,
    ].sort((a, b) => ts(a.at) - ts(b.at));
    if (!entries.length) rows.push([...base, '', '', '', '', '']);
    for (const e of entries) {
      const obs = e.obs ? Object.entries(e.obs).filter(([, v]) => v).map(([k]) => k).join('|') : '';
      rows.push([...base, e.at, e.kind === 'event' ? `event:${e.event}` : e.kind, e.taste ?? '', e.text ?? '', obs]);
    }
  }
  return rows.map((r) => r.map(csvCell).join(',')).join('\n');
}
