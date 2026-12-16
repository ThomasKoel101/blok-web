import { TEMPLATES, CONTINENTS, KINDS, SPEEDS, speedOf, suggestName } from './templates.js';
import {
  HOUR, DAY, starterPeak, starterFeedH, ratioPeakH, jarFromTemplate, saltGrams, saltWarning, progress, burpState, mood, bloat, tasks, today,
  tempFactor, harvest, startNextPhase, templateFromJar, fermidex, earnedBadges, burpStreak, toCSV,
  addBurp, moveBurp, removeBurp, burpCheck } from './logic.js';
import { character } from './characters.js';
import { t, tl, setLang, getLang, LANGS, fmtDuration, fmtRange, fmtDate, fmtWhen, fmtShortDate, fmtLongDate, fmtTime, monthName } from './i18n.js';
import {
  CATEGORIES, SPICES, searchIngredients, makeItem, customItem, mainItem, deriveRecipe, recipeSalt, recipeWarnings,
  inSeason, seasonRange, makeAvatar, suggestCustomName, recipeTemplate, templateFromRecipeJar, INGREDIENTS,
} from './ingredients.js';
import { load, save, normalize } from './store.js';
import * as notify from './notify.js';
import { calMoments, googleCalUrl, icsFile } from './calendar.js';
import { RATIOS, feedAmounts, feedPhase, risePct, planBake, completeStep, extendStep, currentStep, foldState } from './sourdough.js';

let state = load();
// Sauzen die al fermenteerden vóór de pureerstap bestond, krijgen die stap alsnog.
function migrateBlend(s) {
  const tpls = [...TEMPLATES, ...(s.customTemplates || [])];
  s.jars = s.jars.map((j) => (j.status === 'active' && j.blend === undefined && tpls.find((x) => x.id === j.templateId)?.blend ? { ...j, blend: true } : j));
  return s;
}
migrateBlend(state);

// Donkere modus: 'auto' volgt de telefoon, 'dark' of 'light' is een eigen keuze.
const darkQuery = window.matchMedia?.('(prefers-color-scheme: dark)');
const isDark = () => (state.settings.theme === 'dark' || (state.settings.theme !== 'light' && !!darkQuery?.matches));
function applyTheme() {
  const th = state.settings.theme;
  const root = document.documentElement;
  if (th === 'dark' || th === 'light') root.dataset.theme = th; else delete root.dataset.theme;
  document.querySelectorAll('meta[name=theme-color]').forEach((m) => {
    m.content = th === 'dark' || th === 'light' ? (th === 'dark' ? '#121211' : '#F5F4F0') : (m.media.includes('dark') ? '#121211' : '#F5F4F0');
  });
}
applyTheme();
darkQuery?.addEventListener?.('change', () => { if (!state.settings.theme || state.settings.theme === 'auto') render(); });
setLang(state.settings.lang);
// Demo-potjes die vóór het demo-label geladen zijn herkennen: ze zijn allemaal op hetzelfde
// moment aangemaakt en dragen de vaste demonamen. Zo kun je ze later weer verwijderen.
const DEMO_NAMES = new Set(['Klaas Kool', 'Kim Chi', 'Plop', 'Scoby Doo', 'Sensei Soja', 'Pepe Pikant', 'Zonnetje', 'Don Curtido', 'Baron Rode', 'Kapitein Kraut', 'Gochu Guus']);
{
  const groups = new Map();
  for (const j of state.jars) if (j.demo === undefined && DEMO_NAMES.has(j.name)) groups.set(j.createdAt, [...(groups.get(j.createdAt) || []), j]);
  for (const g of groups.values()) if (g.length >= 7) g.forEach((j) => { j.demo = true; });
}
// Bestaande zuurdesemstarters overzetten naar het starter-ritme (aanrecht/koelkast, geen oogst).
for (const j of state.jars) {
  const tpl = TEMPLATES.find((x) => x.id === j.templateId);
  if (!tpl?.starter) continue;
  if (j.starter === undefined) Object.assign(j, { starter: true, location: 'counter', feedCounterH: tpl.feedCounterH, feedFridgeH: tpl.feedFridgeH });
  if (!j.starterUse) Object.assign(j, { starterUse: tpl.starterUse, peakH: tpl.peakH });
}
// Teksten voor starters: zuurdesem bak je mee, een ginger bug gebruik je om te brouwen.
const brew = (jar) => jar.starterUse === 'brew';
const sk = (jar, key) => (brew(jar) ? `${key}Brew` : key);
const moodText = (jar, m) => t(m === 'peak' && brew(jar) ? 'mood_peakBrew' : m === 'proud' && jar.blend && jar.status === 'active' ? 'mood_proudBlend' : `mood_${m}`);

const main = document.getElementById('main');
const modal = document.getElementById('modal');
const toastEl = document.getElementById('toast');

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
// Eigen F2-smaken (state.flavors) gedragen zich als template, afgeleid van de vrije F2.
function flavorTemplate(f) {
  const base = TEMPLATES.find((x) => x.id === 'secondferment');
  return {
    ...base, id: f.id, custom: true, f2: true, baseId: base.id, ownFlavor: true,
    name: { nl: `Kombucha F2: ${f.name}`, en: `Kombucha F2: ${f.name}` },
    origin: { nl: 'Eigen smaak', en: 'Your own flavour' },
    info: { nl: f.recipe || '', en: f.recipe || '' },
    minH: f.minD * 24, maxH: f.maxD * 24, burp: [{ fromH: 0, everyH: f.burpH }], tasteEveryH: 24,
  };
}
const allTemplates = () => [...TEMPLATES, ...state.customTemplates, ...(state.flavors || []).map(flavorTemplate)];
const tplById = (id) => allTemplates().find((x) => x.id === id);
const jarById = (id) => state.jars.find((j) => j.id === id);
// Eigen ferment-potjes hebben geen bibliotheek-template; die leiden we af uit het recept.
const jarTpl = (jar) => tplById(jar.templateId) || (jar.recipe ? templateFromRecipeJar(jar) : TEMPLATES[0]);
const repeatHref = (jar) => (tplById(jar.templateId) ? `#/new/${jar.templateId}?from=${jar.id}` : `#/custom?from=${jar.id}`);
const nowISO = () => new Date().toISOString();
const uid = (p) => `${p}${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`;
const verb = (action) => t({ burp: 'doBurp', shake: 'doShake', check: 'doCheck', feed: 'doFeed', stir: 'doStir' }[action] || 'doBurp');
const CARE = ['burp', 'shake', 'check', 'feed', 'stir'];
const careIcon = (action) => ({ burp: '💨', shake: '🫨', check: '👀', feed: '🥣', stir: '🥄' }[action] || '💨');
const taskLabel = (type, jar = null) => t(type === 'overdue' && jar?.blend ? 'task_overdueBlend' : `task_${type}`);

function persist() {
  if (!save(state)) toast(getLang() === 'nl' ? 'Opslag is vol: verwijder foto\'s of maak een back-up.' : 'Storage is full: remove photos or make a backup.');
}

function commit(fn, { rerender = true } = {}) {
  fn(state);
  persist();
  notify.scheduleAhead(state);
  if (rerender) render();
}

function updateJar(id, fn, opts) {
  commit((s) => {
    s.jars = s.jars.map((j) => (j.id === id ? fn(j) : j));
  }, opts);
}

// ---------- Router ----------

function route() {
  const [path, query] = (location.hash.slice(1) || '/today').split('?');
  return { parts: path.split('/').filter(Boolean), q: new URLSearchParams(query || '') };
}

const isFormView = () => (route().parts[0] === 'new' && route().parts[1]) || ['custom', 'measure'].includes(route().parts[0]) || (route().parts[0] === 'bake' && route().parts[1] !== 'run');

function render() {
  const { parts, q } = route();
  const now = Date.now();
  const views = {
    today: () => viewToday(now),
    shelf: () => viewShelf(now),
    new: () => (parts[1] ? viewNewDetails(parts[1], q, now) : viewNewPick(q)),
    custom: () => viewCustom(q, now),
    jar: () => viewJar(parts[1], now),
    template: () => viewTemplate(parts[1]),
    dex: () => viewDex(now),
    archive: () => viewArchive(),
    safety: () => viewSafety(q),
    more: () => viewMore(),
    measure: () => viewMeasure(parts[1]),
    bake: () => (parts[1] === 'run' ? viewBakeRun(now) : viewBakePlan(now)),
  };
  // Deeplink (ook bruikbaar voor een QR-sticker op het potje): #/jar/<id>?do=burp
  if (parts[0] === 'jar' && q.get('do') === 'burp' && jarById(parts[1])) {
    history.replaceState(null, '', `#/jar/${parts[1]}`);
    doBurp(parts[1]);
    return;
  }
  main.innerHTML = (views[parts[0]] || views.today)();
  stripEmoji(main);
  document.querySelectorAll('.tabbar a').forEach((a) => {
    const active = a.dataset.tab === (['jar', 'measure', 'bake'].includes(parts[0]) ? 'shelf' : parts[0] === 'custom' ? 'new' : parts[0] || 'today');
    a.classList.toggle('active', active);
    a.setAttribute('aria-current', active ? 'page' : 'false');
  });
  document.querySelectorAll('[data-i18n]').forEach((el) => { el.textContent = t(el.dataset.i18n); });
  if (parts[0] === 'new' && parts[1]) bindNewForm();
  if (parts[0] === 'new' && !parts[1]) bindPick();
  if (parts[0] === 'custom') bindCustom();
  if (parts[0] === 'measure') bindMeasure();
  if (parts[0] === 'bake' && parts[1] !== 'run') bindBakePlan();
  if (parts[0] !== 'measure') stopCamera();
  if (parts[0] === 'dex' && pendingUnlock) runPendingUnlock();
}

// ---------- Kleine bouwstenen ----------

function jarChar(jar, now, size = 96) {
  const m = mood(jar, now);
  // Kleur betekent aandacht: zonder taak staat het karakter in grijstinten.
  const calm = jar.status !== 'active' || (!tasks(jar, now).length && m !== 'peak');
  const svg = character(jar.species, m, { bloat: bloat(jar, now), lid: jar.action === 'burp', size, label: `${jar.name}: ${moodText(jar, m)}`, avatar: jar.avatar });
  return calm ? svg.replace('class="char ', 'class="char calm ') : svg;
}

function stageText(jar, now) {
  if (jar.status === 'fridge') return t('status_fridge');
  if (jar.status === 'done') return t('status_done');
  if (jar.starter) return progress(jar, now).stage === 'active' ? t('starterEstablishing') : t(jar.location === 'fridge' ? 'loc_fridge' : 'loc_counter');
  return t(stageKey(jar, progress(jar, now).stage));
}
const stageKey = (jar, stage) => (jar.blend && stage === 'harvestReady' ? 'stage_blendReady' : jar.blend && stage === 'tasteReady' ? 'stage_blendSoon' : `stage_${stage}`);

function taskLine(jar, task, now) {
  let when = '';
  if (task.lateH !== undefined && task.lateH > 0.25) when = t('lateBy', { t: fmtDuration(task.lateH) });
  else if (task.dueAt > now) when = t('dueAt', { t: fmtWhen(task.dueAt, now) });
  return `<span class="task task-${task.type}${task.urgent ? ' urgent' : ''}">${taskLabel(task.type, jar)}${when ? ` · <small>${esc(when)}</small>` : ''}</span>`;
}

function taskButton(jar, task) {
  if (CARE.includes(task.type)) return `<button class="btn primary" data-action="burp" data-id="${jar.id}">${verb(task.type)} ✓</button>`;
  if (task.type === 'taste') return `<button class="btn" data-action="taste" data-id="${jar.id}">${t('doTaste')} 🥄</button>`;
  return `<button class="btn" data-action="harvest" data-id="${jar.id}">${t('doHarvest')} 🧺</button>`;
}

const stars = (n) => (n ? '★'.repeat(n) + '☆'.repeat(5 - n) : '');

// Redactionele kop: klein label, grote titel (met punt als die nog geen leesteken heeft) en een inleiding.
const withStop = (title) => (/[.!?…]$/.test(title) ? title : `${title}.`);
const header = (title, back, { eyebrow = '', lead = '' } = {}) => `<header class="view-head">
  ${back ? `<a class="back" href="${back}">${t('back')}</a>` : ''}
  ${eyebrow ? `<p class="eyebrow">${eyebrow}</p>` : ''}
  <h1>${esc(withStop(title))}</h1>
  ${lead ? `<p class="lead">${lead}</p>` : ''}
</header>`;

// Emoji horen niet bij de nieuwe stijl: weghalen uit koppen, knoppen en tekst (niet uit karakters, badges of sterren).
const EMOJI = /(\p{Extended_Pictographic}(\uFE0F|\u200D\p{Extended_Pictographic})*)\s?/gu;
function stripEmoji(root) {
  if (!root) return;
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  const nodes = [];
  while (walker.nextNode()) nodes.push(walker.currentNode);
  for (const n of nodes) {
    if (!EMOJI.test(n.nodeValue)) continue;
    EMOJI.lastIndex = 0;
    if (n.parentElement?.closest('svg, .badge-tile, .stars, .stars-inline, textarea, .keep-emoji')) continue;
    n.nodeValue = n.nodeValue.replace(EMOJI, '');
  }
}

// ---------- Vandaag (F5) ----------

// Getallen als woord in koppen ("Drie potjes vragen aandacht.").
const numWord = (n) => (n <= 10 ? t('numWords').split(',')[n] : String(n));
const cap = (x) => x.charAt(0).toUpperCase() + x.slice(1);

// Taak in gewone taal: "Burpen · 16 uur te laat", "Proeven", "Oogstklaar".
function taskText(task, now, jar = null) {
  const label = taskLabel(task.type, jar);
  if (task.lateH !== undefined && task.lateH > 0.25) return `${label} · ${t('lateBy', { t: fmtDuration(task.lateH) })}`;
  if (task.dueAt > now) return `${label} · ${fmtWhen(task.dueAt, now)}`;
  return label;
}

function viewToday(now) {
  const active = state.jars.filter((j) => j.status === 'active');
  const streak = burpStreak(state.jars, now);
  const eyebrow = `${t('todayTitle')} · ${fmtLongDate(now)}`;
  if (!active.length) {
    return `${header(t('todayEmptyHead'), null, { eyebrow, lead: t('todayEmpty') })}
      <section class="panel empty">
        <div class="empty-chars">${character('sauerkraut', 'sleepy', { size: 96 })}${character('kimchi', 'curious', { size: 96 })}${character('pickle', 'happy', { size: 96 })}</div>
        <a class="btn primary big" href="#/new">${t('startFirst')}</a>
      </section>`;
  }
  const { urgent, later, calm } = today(state.jars, now);
  const head = urgent.length === 0 ? t('todayHeadNone') : urgent.length === 1 ? t('todayHeadOne') : t('todayHeadMany', { n: cap(numWord(urgent.length)) });
  const first = urgent[0];
  // Taken staan al in de lijst en op de knop: alleen een zin als er niets te doen is.
  const lead = first ? '' : t('todayLeadNone');
  const row = ({ jar, tasks: ts }, i) => {
    const tpl = jarTpl(jar);
    const main = ts[0];
    const urgentRow = ts.some((x) => x.urgent || x.late || x.type === 'overdue');
    return `<a class="task-card task-top" href="#/jar/${jar.id}">
      ${jarChar(jar, now, 72)}
      <span class="task-who">
        <span class="num">${i === null ? esc(tl(tpl.name)) : `${String(i + 1).padStart(2, '0')} / ${esc(tl(tpl.name))}`}</span>
        <span class="task-name">${esc(jar.name)}</span>
        <span class="task-status${urgentRow ? ' urgent' : ''}">${main ? taskText(main, now, jar) : stageText(jar, now)}</span>
      </span>
      <span class="chev" aria-hidden="true">›</span>
    </a>`;
  };
  // Eén hoofdknop: de dringendste taak.
  let cta = '';
  if (first) {
    const task = first.tasks[0];
    const type = CARE.includes(task.type) ? task.type : ['taste', 'blend'].includes(task.type) ? task.type : 'harvest';
    const action = CARE.includes(type) ? (isSD(first.jar) ? 'sd-feed' : 'burp') : type === 'blend' ? 'harvest' : type;
    const verbWord = type === 'taste' ? t('doTaste') : type === 'blend' ? t('doBlend') : type === 'harvest' ? (first.jar.blend ? t('doBlend') : t('doHarvest')) : type === 'check' ? t('ctaCheck') : taskLabel(type);
    cta = `<button class="btn primary big today-cta" data-action="${action}" data-id="${first.jar.id}">${t('todayCta', { name: esc(first.jar.name), task: verbWord.toLowerCase() })}</button>`;
  }
  const bj = state.jars.find((j) => j.bake);
  const cur = bj && currentStep(bj.bake, now);
  return `${header(head, null, { eyebrow, lead })}
    ${bj ? `<a class="bake-banner" href="#/bake/run"><span class="list-main"><span class="num">${t('b_section')}</span><span class="list-title">${cur ? t(`step_${cur.step.key}`) : t('bm_finished')}</span><span class="list-sub">${cur ? fmtWhen(cur.step.at, now) : ''}</span></span><span class="chev" aria-hidden="true">›</span></a>` : ''}
    ${urgent.some((u) => u.tasks.some((x) => x.pressure)) ? `<p class="note warn" role="alert">${t('pressureWarn')}</p>` : ''}
    <div class="row-head"><a href="#/shelf"><b>${t('allOnShelf')} →</b></a><span>${t('jarsCount', { n: active.length })}</span></div>
    ${urgent.length ? `<div class="card-stack">${urgent.map((x, i) => row(x, i)).join('')}</div>${cta}` : ''}
    ${later.length ? `<h2>${t('todayLater')}</h2><div class="card-stack">${later.map((x) => row(x, null)).join('')}</div>` : ''}
    ${calm.length ? `<h2>${t('todayCalm')}</h2><div class="card-stack">${calm.map((x) => row(x, null)).join('')}</div>` : ''}
    ${streak >= 2 ? `<p class="note">${t('streak', { n: streak })}</p>` : ''}`;
}

// ---------- Plank (T3) ----------

function viewShelf(now) {
  const active = state.jars.filter((j) => j.status === 'active');
  const fridge = state.jars.filter((j) => j.status === 'fridge');
  const perPlank = 3;
  const planks = [];
  for (let i = 0; i < Math.max(1, Math.ceil(active.length / perPlank)); i++) planks.push(active.slice(i * perPlank, i * perPlank + perPlank));
  const spot = (jar) => {
    const task = tasks(jar, now)[0];
    return `<a class="spot" href="#/jar/${jar.id}">
      ${jarChar(jar, now, 92)}
      <span class="spot-name">${esc(jar.name)}</span>
      <span class="spot-status${task ? ' needs' : ''}">${task ? (task.type === 'overdue' ? t('stage_overdue') : taskLabel(task.type, jar)) : stageText(jar, now)}</span>
    </a>`;
  };
  return `${header(t('shelfTitle'), null, { eyebrow: `${t('jarsCount', { n: active.length })}${fridge.length ? ` · ${fridge.length} ${t('shelfFridge').toLowerCase()}` : ''}` })}
    <div class="shelf">
      ${active.length ? planks.map((r) => `<div class="plank"><div class="plank-items">${r.map(spot).join('')}</div><div class="plank-wood"></div></div>`).join('')
        : `<div class="plank"><div class="plank-items empty-plank"><p>${t('shelfEmpty')}</p><a class="btn primary" href="#/new">${t('startFirst')}</a></div><div class="plank-wood"></div></div>`}
    </div>
    ${fridge.length ? `<h2>❄️ ${t('shelfFridge')}</h2><nav class="panel list">${fridge.map((jar) => `<a class="list-row" href="#/jar/${jar.id}">
        ${jarChar(jar, now, 44)}
        <span class="list-main"><span class="list-title">${esc(jar.name)}</span><span class="list-sub">${t('bestBefore', { d: fmtShortDate(Date.parse(jar.bestBefore), now) })}</span></span>
        ${jar.rating ? `<span class="stars-inline small" aria-label="${jar.rating}/5">${stars(jar.rating)}</span>` : ''}<span class="chev" aria-hidden="true">›</span>
      </a>`).join('')}</nav>` : ''}`;
}

// ---------- Nieuw potje: stap 1, template kiezen (K1) ----------

const normText = (x) => String(x || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
const tplSearchText = (tpl) => normText([tpl.name?.nl, tpl.name?.en, tpl.origin?.nl, tpl.origin?.en, tpl.character?.nl, tpl.character?.en, tpl.info?.nl, tpl.info?.en, tpl.kind && t(`kind_${tpl.kind}`)].join(' '));

function tplCard(tpl, i = null) {
  return `<article class="tpl-card" data-search="${esc(tplSearchText(tpl))}">
      <a class="tpl-main" href="#/new/${tpl.id}">
        ${character(tpl.species, 'happy', { size: 64, lid: tpl.action === 'burp', avatar: tpl.avatar })}
        <span class="num">${Number.isInteger(i) ? `${String(i + 1).padStart(2, '0')} / ` : ''}${esc(tl(tpl.origin))}</span>
        <span class="tpl-name">${esc(tl(tpl.name))}</span>
        <span class="tpl-meta"><span>${fmtRange(tpl.minH, tpl.maxH)}</span><span aria-label="${t(`difficulty_${tpl.difficulty}`)}">${'●'.repeat(tpl.difficulty)}${'○'.repeat(3 - tpl.difficulty)}</span></span>
      </a>
      ${tpl.custom ? '' : `<a class="tpl-info" href="#/template/${tpl.id}" aria-label="${t('info')}: ${esc(tl(tpl.name))}">i</a>`}
    </article>`;
}

let pickQuery = '';

function viewNewPick(q) {
  const k = q.get('k') || '';
  const sp = q.get('s') || '';
  const d = q.get('d') || '';
  const link = (key, val) => {
    const p = new URLSearchParams(q);
    if (val && p.get(key) !== val) p.set(key, val); else p.delete(key);
    return `#/new?${p}`;
  };
  const chip = (key, val, label) => `<a class="chip${q.get(key) === val ? ' on' : ''}" aria-pressed="${q.get(key) === val}" href="${link(key, val)}">${label}</a>`;
  const list = TEMPLATES.filter((x) => (!k || x.kind === k) && (!sp || speedOf(x) === sp) && (!d || String(x.difficulty) === d));
  const groups = KINDS.map((kind) => [kind, list.filter((x) => x.kind === kind)]).filter(([, l]) => l.length);
  return `${header(t('newHead'), null, { eyebrow: t('newTitle'), lead: t('newLead', { n: TEMPLATES.length }) })}
    <a class="card custom-card" href="#/custom">
      ${character('custom', 'happy', { size: 72, avatar: makeAvatar([makeItem('carrot', 300), makeItem('redcabbage', 500)], [SPICES[0], SPICES[6]], 7) })}
      <span><b>✨ ${t('customTitle')}</b><br><span class="muted small">${t('customCardSub')}</span></span>
    </a>
    ${state.customTemplates.length ? `<h2>${t('myTemplates')}</h2><div class="tpl-grid">${state.customTemplates.map((x) => tplCard(x)).join('')}</div>` : ''}
    <label class="sr" for="tpl-search">${t('searchTemplates')}</label>
    <input id="tpl-search" type="search" autocomplete="off" placeholder="${t('searchTemplates')}">
    <div class="filters" role="group" aria-label="${t('filterKind')}">${KINDS.map((x) => chip('k', x, t(`kind_${x}`))).join('')}</div>
    <div class="filters" role="group" aria-label="${t('filterSpeed')}">${SPEEDS.map((x) => chip('s', x, t(`speed_${x}`))).join('')}${[1, 2, 3].map((x) => chip('d', String(x), t(`difficulty_${x}`))).join('')}</div>
    <div id="tpl-groups">${groups.map(([kind, l]) => `<section class="tpl-group">
      <h2>${t(`kind_${kind}`)} <span class="count-muted">${l.length}</span></h2>
      <div class="tpl-grid">${l.map((x, i) => tplCard(x, i)).join('')}</div>
    </section>`).join('')}</div>
    <p id="tpl-empty" class="muted"${groups.length ? ' hidden' : ''}>${t('noResults')} <a href="#/custom">✨ ${t('customTitle')}</a></p>
    <p class="muted small">${t('templateDisclaimer')}</p>`;
}

// Zoeken filtert live zonder het scherm opnieuw te tekenen (focus blijft in het veld).
function applyPickSearch() {
  const query = normText(pickQuery.trim());
  let any = false;
  document.querySelectorAll('#tpl-groups .tpl-group').forEach((sec) => {
    let visible = 0;
    sec.querySelectorAll('.tpl-card').forEach((card) => {
      const show = !query || query.split(/\s+/).every((w) => card.dataset.search.includes(w));
      card.hidden = !show;
      if (show) visible++;
    });
    sec.hidden = !visible;
    sec.querySelector('.count-muted').textContent = visible;
    if (visible) any = true;
  });
  const empty = document.getElementById('tpl-empty');
  if (empty) empty.hidden = any;
}

function bindPick() {
  const input = document.getElementById('tpl-search');
  if (!input) return;
  input.value = pickQuery;
  input.addEventListener('input', () => { pickQuery = input.value; applyPickSearch(); });
  applyPickSearch();
}

// ---------- Nieuw potje: stap 2, details (F1, F2, F3, F10) ----------

function rhythmText(tplOrJar) {
  if (!tplOrJar.burp?.length || tplOrJar.action === 'none') return t('burpNone');
  return tplOrJar.burp.map((b) => t('burpEvery', { verb: taskLabel(tplOrJar.action), t: fmtDuration(b.everyH) }) + (b.fromH ? ` (${getLang() === 'nl' ? 'vanaf dag' : 'from day'} ${Math.round(b.fromH / 24) + 1})` : '')).join(', ');
}

const toLocalInput = (ms) => {
  const d = new Date(ms);
  d.setMinutes(d.getMinutes() - d.getTimezoneOffset());
  return d.toISOString().slice(0, 16);
};

// Ritme in gewone taal: "Burpen elke dag", "Voeden elke dag", "Niet burpen".
function everyText(h) {
  if (h >= 24 * 28) return t('everyMonth');
  if (h % 24 === 0) return h === 24 ? t('everyDay') : t('everyNDays', { n: h / 24 });
  return t('everyNHours', { n: h });
}
function rhythmShort(x) {
  if (x.starter && x.location) return `${taskLabel('feed')} ${everyText(starterFeedH(x))}`;
  if (!x.burp?.length || x.action === 'none') return t('rhythmNone');
  return `${taskLabel(x.action)} ${everyText(x.burp[0].everyH)}`;
}

const field = (label, input, unit = '', hint = '') => `<label class="field"><span class="field-label">${label}</span>
  <span class="input-wrap${unit ? ' has-unit' : ''}">${input}${unit ? `<span class="unit">${unit}</span>` : ''}</span>${hint ? `<span class="field-hint">${hint}</span>` : ''}</label>`;

function viewNewDetails(tplId, q, now) {
  const tpl = tplById(tplId);
  if (!tpl) return viewNewPick(new URLSearchParams());
  if (tplId === 'sourdough' && activeStarter() && !q.get('force')) return viewHaveStarter(activeStarter());
  const src = q.get('from') ? jarById(q.get('from')) : null;
  const taken = state.jars.map((j) => j.name);
  const short = tpl.maxH < 48;
  const unit = short ? 1 : 24;
  const v = {
    name: src ? `${src.name} II` : suggestName(tpl, taken),
    volumeL: src?.volumeL ?? 1,
    saltPct: src?.saltPct ?? tpl.salt?.def ?? '',
    vegG: src?.vegG ?? '',
    waterG: src?.waterG ?? '',
    temp: src?.ambientTemp ?? 20,
    min: Math.round((src?.minH ?? tpl.minH) / unit),
    max: Math.round((src?.maxH ?? tpl.maxH) / unit),
  };
  const unitWord = short ? t('hours') : t('days');
  return `${header(t('newTitle'), '#/new')}
    <form id="new-form" class="form create" data-tpl="${tpl.id}" data-unit="${unit}">
      <section class="create-hero">
        ${character(tpl.species, 'sleepy', { size: 132, lid: tpl.action === 'burp', avatar: tpl.avatar })}
        <p class="eyebrow">${esc(tl(tpl.name))} · ${esc(tl(tpl.origin))}</p>
        <div class="name-field">
          <input name="name" required maxlength="40" value="${esc(v.name)}" aria-label="${t('fName')}">
          <button type="button" class="btn icon" data-action="shuffle-name" aria-label="${t('fNameShuffle')}" title="${t('fNameShuffle')}">↻</button>
        </div>
        <p class="field-hint center">${t('tapToRename')}</p>
      </section>

      ${tpl.salt ? `<section class="panel">
        <h2 class="panel-title">🧂 ${t('salt')}</h2>
        <div class="salt-result" id="salt-out" aria-live="polite"></div>
        <div class="field-grid">
          ${field(t('fVeg').replace(/ \(.*\)/, ''), `<input type="number" name="vegG" min="0" step="10" value="${esc(v.vegG)}" inputmode="numeric" placeholder="1000">`, 'g')}
          ${tpl.salt.brine ? field(t('fWater').replace(/ \(.*\)/, ''), `<input type="number" name="waterG" min="0" step="10" value="${esc(v.waterG)}" inputmode="numeric" placeholder="800">`, 'g') : `<input type="hidden" name="waterG" value="">`}
          ${field(t('fSalt'), `<input type="number" name="saltPct" min="0" max="30" step="0.1" value="${esc(v.saltPct)}" inputmode="decimal">`, '%', t('saltAdvice', { def: String(tpl.salt.def).replace('.', getLang() === 'nl' ? ',' : '.'), min: String(tpl.salt.min).replace('.', getLang() === 'nl' ? ',' : '.') }))}
        </div>
        <div id="salt-warn"></div>
      </section>` : ''}

      <section class="panel">
        <h2 class="panel-title">🗓️ ${t('planTitle')}</h2>
        <div class="stat-row">
          <div class="stat"><span class="stat-label">${t('planReady')}</span><span class="stat-value" id="temp-out"></span></div>
          <div class="stat"><span class="stat-label">${t('planRhythm')}</span><span class="stat-value">${esc(rhythmShort(tpl))}</span></div>
          <div class="stat"><span class="stat-label">${t('planTemp')}</span><span class="stat-value" id="temp-val">${tpl.tempFixed ? tpl.keepTemp : esc(v.temp)} °C</span></div>
        </div>
        ${tpl.tempFixed ? `<p class="note">🌡️ ${t('keepTemp', { t: tpl.keepTemp })}</p>` : ''}
        <details class="disclosure">
          <summary>${t('adjust')}</summary>
          <div class="field-grid">
            ${field(t('fStart'), `<input type="datetime-local" name="startedAt" value="${toLocalInput(now)}" required>`)}
            ${tpl.tempFixed ? `<input type="hidden" name="ambientTemp" value="${tpl.keepTemp}">` : field(t('planTemp'), `<input type="number" name="ambientTemp" min="5" max="40" step="0.5" value="${esc(v.temp)}" inputmode="decimal">`, '°C')}
            ${field(t(short ? 'fMinHours' : 'fMinDays'), `<input type="number" name="min" min="1" value="${v.min}" required inputmode="numeric">`, unitWord)}
            ${field(t(short ? 'fMaxHours' : 'fMaxDays'), `<input type="number" name="max" min="1" value="${v.max}" required inputmode="numeric">`, unitWord)}
          </div>
        </details>
      </section>

      <details class="panel disclosure-panel">
        <summary>${t('moreOptions')}</summary>
        <div class="field-grid">
          ${field(t('volume'), `<input type="number" name="volumeL" min="0.05" step="0.05" value="${esc(v.volumeL)}" inputmode="decimal">`, 'L')}
        </div>
        <label class="photo-drop"><input type="file" name="photo" accept="image/*" capture="environment"><span>📷 ${t('fPhoto')}</span></label>
      </details>

      ${tpl.pressure ? `<p class="note warn">⚠️ ${esc(tl(tpl.mistakes))}</p>` : ''}
      ${tpl.veg ? `<p class="note">🪨 ${t('vegTipShort')}</p>` : ''}
      ${tpl.starter ? `<p class="note">🍞 ${t('starterCreateNote')}</p>` : ''}

      <div class="sticky-cta"><button class="btn primary big" type="submit">${t('create')}</button></div>
    </form>`;
}

function bindNewForm() {
  const form = document.getElementById('new-form');
  if (!form) return;
  const tpl = tplById(form.dataset.tpl);
  const unit = Number(form.dataset.unit);
  const num = (x) => (x === '' || x === undefined ? null : Number(x));
  const update = () => {
    const f = form.elements;
    if (tpl.salt) {
      const g = saltGrams(f.vegG.value, f.waterG.value, f.saltPct.value);
      const loc = (n) => Number(n).toLocaleString(getLang());
      document.getElementById('salt-out').innerHTML = g
        ? `<span class="salt-big">${t('saltBig', { g: loc(g) })}</span><span class="salt-sub">${t('saltFor', { veg: loc(f.vegG.value || 0), water: Number(f.waterG.value) ? t('saltWaterPart', { w: loc(f.waterG.value) }) : '', p: loc(f.saltPct.value) })}</span>`
        : `<span class="salt-sub">${t('saltEnterWeight')}</span>`;
      const w = saltWarning(tpl.salt, f.saltPct.value);
      document.getElementById('salt-warn').innerHTML = w ? `<p class="note warn" role="alert">⚠️ ${t(w === 'low' ? 'saltLow' : 'saltHigh', { p: loc(f.saltPct.value), min: loc(tpl.salt.min) })}</p>` : '';
    }
    const temp = f.ambientTemp.value || 20;
    const fac = tpl.tempFixed ? 1 : tempFactor(temp);
    document.getElementById('temp-out').textContent = fmtRange(f.min.value * unit * fac, Math.max(f.min.value, f.max.value) * unit * fac);
    document.getElementById('temp-val').textContent = `${temp} °C`;
  };
  form.addEventListener('input', update);
  update();
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const f = form.elements;
    const min = Number(f.min.value) * unit;
    const max = Math.max(min, Number(f.max.value) * unit);
    const photo = f.photo.files[0] ? await readPhoto(f.photo.files[0]) : null;
    const jar = jarFromTemplate(tpl, {
      name: f.name.value.trim() || suggestName(tpl, []),
      startedAt: new Date(f.startedAt.value).getTime(),
      volumeL: num(f.volumeL.value),
      saltPct: tpl.salt ? num(f.saltPct.value) : null,
      vegG: tpl.salt ? num(f.vegG.value) : null,
      waterG: tpl.salt ? num(f.waterG.value) : null,
      ambientTemp: num(f.ambientTemp.value),
      minH: min,
      maxH: max,
      photo,
    });
    jar.log.push({ id: uid('e'), at: jar.startedAt, kind: 'event', event: 'created' });
    commit((s) => {
      // Z40: een nieuwe zuurdesemstarter vervangt de oude (die gaat naar het archief).
      if (isSD(jar)) s.jars = s.jars.map((j) => (j.status === 'active' && isSD(j) ? { ...j, status: 'done', harvestedAt: nowISO(), bake: null } : j));
      s.jars.push(jar);
    }, { rerender: false });
    location.hash = `#/jar/${jar.id}`;
  });
}

// ---------- Template-info (K2) ----------

function viewTemplate(id) {
  const tpl = tplById(id);
  if (!tpl) return viewNewPick(new URLSearchParams());
  return `${header(tl(tpl.name), '#/new')}
    <section class="create-hero">
      ${character(tpl.species, 'happy', { size: 150, lid: tpl.action === 'burp', avatar: tpl.avatar })}
      <p class="eyebrow">${esc(tl(tpl.character))} · ${esc(tl(tpl.origin))}</p>
      <div class="chip-row"><span class="pill soft">${t(`kind_${tpl.kind}`)}</span><span class="pill soft">${t(`difficulty_${tpl.difficulty}`)}</span></div>
    </section>
    <div class="stat-row">
      <div class="stat"><span class="stat-label">${t('salt')}</span><span class="stat-value">${tpl.salt ? `${tpl.salt.def}%` : '—'}</span></div>
      <div class="stat"><span class="stat-label">${t('duration')}</span><span class="stat-value">${fmtRange(tpl.minH, tpl.maxH)}</span></div>
      <div class="stat"><span class="stat-label">${t('planRhythm')}</span><span class="stat-value">${esc(rhythmShort(tpl))}</span></div>
    </div>
    <section class="panel"><h2 class="panel-title">📖 ${t('tplWhat')}</h2><p>${esc(tl(tpl.info))}</p></section>
    <section class="panel"><h2 class="panel-title">✅ ${t('tplGood')}</h2><p>${esc(tl(tpl.good))}</p></section>
    <section class="panel"><h2 class="panel-title">⚠️ ${t('tplMistakes')}</h2><p>${esc(tl(tpl.mistakes))}</p></section>
    ${tpl.veg ? `<p class="note">🪨 ${t('vegTipShort')}</p>` : ''}
    <p class="field-hint">${t('templateDisclaimer')}</p>
    <div class="sticky-cta"><a class="btn primary big" href="#/new/${tpl.id}">${t('create')}</a></div>
    <div class="cta-space"></div>`;
}

// ---------- Potje-detail (F3, F4, F7, F8, F11, F12) ----------

function logEntries(jar) {
  const burps = jar.burps.map((b) => ({ at: b, kind: 'burp' }));
  return [...jar.log, ...burps].sort((a, b) => Date.parse(b.at) - Date.parse(a.at));
}

function entryHtml(jar, e) {
  const when = fmtWhen(Date.parse(e.at));
  let icon = '📝';
  let title = '';
  let extra = '';
  if (e.kind === 'burp') { icon = careIcon(jar.action); title = verb(jar.action); }
  else if (e.kind === 'event') { icon = '⭐'; title = `${t(`ev_${e.event}`)}${e.to ? `: ${esc(tl(tplById(e.to)?.name))}` : ''}`; extra = e.text ? `<p class="entry-text">${esc(e.text)}</p>` : ''; }
  else {
    icon = e.kind === 'taste' ? '🥄' : e.kind === 'obs' ? '👀' : '📝';
    title = e.kind === 'taste' ? `<span aria-label="${e.taste}/5" class="stars-inline">${stars(e.taste)}</span>` : e.kind === 'obs' ? t('addObs') : t('addNote');
    const obs = e.obs ? Object.entries(e.obs).filter(([, v]) => v).map(([k]) => `<span class="tag${['mold', 'offSmell'].includes(k) ? ' danger' : ''}">${t(`obs_${k}`)}</span>`).join('') : '';
    extra = `${e.text ? `<p class="entry-text">${esc(e.text)}</p>` : ''}${obs ? `<div class="entry-tags">${obs}</div>` : ''}`;
  }
  const editable = e.kind === 'burp' && jar.status === 'active' && !isSD(jar);
  return `<li class="entry entry-${e.kind}"><span class="entry-dot" aria-hidden="true">${icon}</span>
    <div class="entry-body"><div class="entry-head"><span class="entry-title">${title}</span><span class="entry-when"><time>${when}</time>${editable ? `<button class="link-btn" data-action="burp-edit" data-id="${jar.id}" data-at="${e.at}">${t('editTime')}</button>` : ''}</span></div>${extra}${e.photo ? `<img class="log-photo" src="${e.photo}" alt="">` : ''}</div></li>`;
}

// ---------- Agenda (één tik) ----------

const calTitleKey = { taste: 'calEvTaste', harvest: 'calEvHarvest', blend: 'calEvBlend' };
const calLabelKey = { taste: 'calTaste', harvest: 'calHarvest', blend: 'calBlend' };
function calEvent(jar, m, now = Date.now()) {
  const p = progress(jar, now);
  const url = `${location.origin}${location.pathname}#/jar/${jar.id}`;
  return {
    uid: `${jar.id}-${m.kind}@fermi`, at: m.at, title: t(calTitleKey[m.kind], { name: jar.name }),
    details: t('calDetails', { tpl: tl(jarTpl(jar).name), from: fmtShortDate(p.tasteAt), to: fmtShortDate(p.endAt), url }),
  };
}

function calendarPanel(jar, now) {
  const ms = calMoments(jar, now);
  if (!ms.length) return '';
  const done = jar.cal || {};
  const rowHtml = (m) => {
    const saved = done[m.kind];
    const shifted = saved && saved !== m.at;
    return `<div class="list-row static cal-row">
      <span class="list-main"><span class="list-title">${t(calLabelKey[m.kind])}</span>
        <span class="list-sub">${fmtShortDate(m.at)} · ${fmtTime(m.at)}${shifted ? ` · <b class="cal-shift">${t('calShifted')}</b>` : ''}</span></span>
      ${saved && !shifted
        ? `<span class="cal-done">${t('calAdded')}</span>`
        : `<button class="btn small${shifted ? ' primary' : ''}" data-action="cal-add" data-kind="${m.kind}" data-id="${jar.id}">${t(shifted ? 'calAgain' : 'calAdd')}</button>`}
    </div>`;
  };
  return `<section class="panel cal-panel">
    <h2 class="panel-title">${t('calTitle')}</h2>
    <p class="field-hint">${t(jar.blend ? 'calLeadBlend' : 'calLead')}</p>
    <div class="list">${ms.map(rowHtml).join('')}</div>
    <button class="btn ghost small cal-ics" data-action="cal-ics" data-id="${jar.id}">${t('calIcs')}</button>
  </section>`;
}

function progressPanel(jar, now) {
  const p = progress(jar, now);
  const short = p.maxH < 48;
  const div = short ? 1 : 24;
  const d = short ? Math.floor(p.elapsedH) : Math.floor(p.elapsedH / 24) + 1;
  const of = t('progressOf', { min: Math.round(p.minH / div), max: Math.round(p.maxH / div), unit: short ? t('hours') : t('days') });
  const label = `${t(short ? 'progressHour' : 'progressDay', { d })} ${of}`;
  const start = Date.parse(jar.startedAt);
  return `<section class="panel">
    <div class="progress-head">
      <p><span class="big-num">${t(short ? 'progressHour' : 'progressDay', { d })}</span> <span class="muted">${of}</span></p>
      <span class="pill stage-${p.stage}">${jar.starter ? t('starterEstablishing') : t(stageKey(jar, p.stage))}</span>
    </div>
    <div class="bar stage-${p.stage}" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${Math.round(p.pct * 100)}" aria-label="${esc(label)}">
      <div class="bar-zone" style="left:${p.minPct * 100}%"></div>
      <div class="bar-fill" style="width:${p.pct * 100}%"></div>
    </div>
    ${jar.starter ? `<div class="milestones two">
      <span><b>${t('msStart')}</b>${fmtShortDate(start, now)}</span>
      <span><b>${t('msActive')}</b>${fmtShortDate(p.tasteAt, now)}–${fmtShortDate(p.endAt, now)}</span>
    </div>` : `<div class="milestones">
      <span><b>${t('msStart')}</b>${short ? fmtWhen(start, now) : fmtShortDate(start, now)}</span>
      <span><b>${t(jar.blend ? 'msBlendFrom' : 'msTaste')}</b>${short ? fmtWhen(p.tasteAt, now) : fmtShortDate(p.tasteAt, now)}</span>
      <span><b>${t(jar.blend ? 'doBlend' : 'msHarvest')}</b>${short ? fmtWhen(p.harvestAt, now) : fmtShortDate(p.harvestAt, now)}</span>
    </div>`}
    ${jar.starter ? `<p class="field-hint">${t(sk(jar, 'starterEstablishHint'))}</p>` : ''}
  </section>`;
}

// Starter: plek (aanrecht/koelkast), piekmoment en bakken.
function starterControls(jar, now) {
  const fridge = jar.location === 'fridge';
  const peak = starterPeak(jar, now);
  const every = (h) => (h % 24 === 0 ? (h === 24 ? t('everyDay') : t('everyNDays', { n: h / 24 })) : t('everyNHours', { n: h }));
  return `<section class="panel">
    <h2 class="panel-title">📍 ${t('whereTitle')}</h2>
    <div class="segmented" role="group" aria-label="${t('whereTitle')}">
      <button type="button" class="${fridge ? '' : 'on'}" aria-pressed="${!fridge}" data-action="set-location" data-loc="counter" data-id="${jar.id}">🏠 ${t('loc_counter')}</button>
      <button type="button" class="${fridge ? 'on' : ''}" aria-pressed="${fridge}" data-action="set-location" data-loc="fridge" data-id="${jar.id}">❄️ ${t('loc_fridge')}</button>
    </div>
    <p class="field-hint">${fridge ? t(sk(jar, 'starterFridgeText'), { every: every(jar.feedFridgeH || 168) }) : t('starterCounterText', { every: every(jar.feedCounterH || 24) })}</p>
    ${!isSD(jar) && peak && (peak.now || peak.soon) ? `<p class="note">${brew(jar) ? '🫧' : '🍞'} ${t(sk(jar, 'peakAt'), { from: fmtTime(peak.from), to: fmtTime(peak.to) })}</p>` : ''}
  </section>
  <div class="action-pair">
    ${fridge
      ? `<button class="btn primary big wide" data-action="set-location" data-loc="counter" data-id="${jar.id}">🌡️ ${t(sk(jar, 'fromFridge'))}</button>`
      : `<button class="btn big${isSD(jar) ? ' wide' : ''}" data-action="set-location" data-loc="fridge" data-id="${jar.id}">❄️ ${t('toFridge')}</button>
         ${isSD(jar) ? '' : `<button class="btn big${peak?.now ? ' primary' : ''}" data-action="baked" data-id="${jar.id}">${brew(jar) ? '🍾' : '🍞'} ${t(sk(jar, 'baked'))}</button>`}`}
  </div>`;
}

const row = (label, value) => `<div class="row-item"><dt>${label}</dt><dd>${value}</dd></div>`;

function viewJar(id, now) {
  const jar = jarById(id);
  if (!jar) return `${header('?', '#/shelf')}<p>${getLang() === 'nl' ? 'Dit potje bestaat niet (meer).' : 'This jar does not exist (anymore).'}</p>`;
  const tpl = jarTpl(jar);
  const m = mood(jar, now);
  const active = jar.status === 'active';
  const b = burpState(jar, now);
  const ts = tasks(jar, now);
  const p = progress(jar, now);
  const flagged = jar.log.slice(-5).some((e) => e.obs && (e.obs.mold || e.obs.offSmell));
  const nextTpl = jar.nextPhase ? tplById(jar.nextPhase) : null;
  const lastCare = jar.burps.length ? Date.parse(jar.burps[jar.burps.length - 1]) : null;
  const saltLow = saltWarning({ min: jar.saltMin ?? 0, max: 100 }, jar.saltPct) === 'low';
  return `${header(jar.name, active ? '#/shelf' : '#/archive', {
      eyebrow: `${esc(tl(tpl.name))}${tpl.origin ? ` · ${esc(tl(tpl.origin))}` : ''}${jar.phase > 1 && !/F\d/.test(tl(tpl.name)) ? ` · F${jar.phase}` : ''}`,
      lead: `${moodText(jar, m)}${active ? '' : ` · ${stageText(jar, now)}`}`,
    })}
    <section class="jar-hero">
      ${jar.photo ? `<img class="jar-photo" src="${jar.photo}" alt="">` : ''}
      ${jarChar(jar, now, 168)}
    </section>
    ${flagged ? `<div class="safety-banner" role="alert"><strong>${t('moldAlert')}</strong><a href="#/safety">${t('openChecker')} →</a></div>` : ''}
    ${active ? `
      ${jar.starter && p.stage !== 'active' ? '' : progressPanel(jar, now)}
      ${jar.action !== 'none' && b ? `<section class="panel care${b.due ? ' due' : ''}${ts.some((x) => x.urgent) ? ' urgent' : ''}">
        <button class="btn huge${jar.starter && !b.due ? '' : ' primary'}" data-action="${isSD(jar) ? 'sd-feed' : 'burp'}" data-id="${jar.id}">${careIcon(jar.action)} ${verb(jar.action)}</button>
        <div class="stat-row two">
          <div class="stat"><span class="stat-label">${t('lastLabel')}</span><span class="stat-value">${lastCare ? fmtWhen(lastCare, now) : t('notYet')}</span></div>
          ${b.due
            ? `<div class="stat late"><span class="stat-label">${t('lateLabel')}</span><span class="stat-value">${fmtDuration(Math.max(b.lateH, 0.02))}</span></div>`
            : `<div class="stat"><span class="stat-label">${t('nextLabel')}</span><span class="stat-value">${fmtWhen(b.dueAt, now)}</span></div>`}
        </div>
        ${isSD(jar) ? '' : `<p class="care-past">${t('carePast')} <button class="link-btn" data-action="burp-past" data-id="${jar.id}">${t('carePastBtn')}</button></p>`}
        ${ts.some((x) => x.pressure) ? `<p class="note warn" role="alert">⚠️ ${t('pressureWarn')}</p>` : ''}
      </section>` : ''}
      ${isSD(jar) ? sourdoughPanels(jar, now) : jar.starter ? starterControls(jar, now) : `<div class="action-pair">
        ${jar.blend ? '' : `<button class="btn big${p.stage !== 'active' ? ' primary' : ''}" data-action="taste" data-id="${jar.id}">🥄 ${t('doTaste')}</button>`}
        <button class="btn big${jar.blend ? ' wide' : ''}${['harvestReady', 'overdue'].includes(p.stage) ? ' primary' : ''}" data-action="harvest" data-id="${jar.id}">${jar.blend ? t('doBlend') : `🧺 ${t('doHarvest')}`}</button>
      </div>`}
      ${nextTpl && p.stage !== 'active' ? (phaseOptions(jar).length > 1
        ? `<section class="panel"><p>${t('nextPhaseFlavorText')}</p><button class="btn primary" data-action="phase-choose" data-id="${jar.id}">${t('chooseFlavor')}</button></section>`
        : `<section class="panel"><p>${t('nextPhaseText')}</p><button class="btn" data-action="phase" data-id="${jar.id}">🍾 ${t('nextPhase', { name: esc(tl(nextTpl.name)) })}</button></section>`) : ''}
      ${calendarPanel(jar, now)}
      ${jar.veg ? `<p class="note">🪨 ${t('vegTipShort')}</p>` : ''}
    ` : `
      <section class="panel">
        <dl class="rows">
          ${row(t(jar.blend ? 'bottled' : 'harvested'), fmtDate(Date.parse(jar.harvestedAt)))}
          ${row(t('duration'), fmtDuration((Date.parse(jar.harvestedAt) - Date.parse(jar.startedAt)) / HOUR))}
          ${jar.status === 'fridge' ? row('❄️', t('bestBefore', { d: fmtDate(Date.parse(jar.bestBefore)) })) : ''}
          ${jar.rating ? row('★', `<span aria-label="${jar.rating}/5" class="stars-inline">${stars(jar.rating)}</span>`) : ''}
        </dl>
        <div class="actions stack">
          <a class="btn primary big" href="${repeatHref(jar)}">🔁 ${t('repeat')}</a>
          <button class="btn" data-action="save-template" data-id="${jar.id}">💾 ${t('saveTemplate')}</button>
          ${jar.status === 'fridge' ? `<button class="btn" data-action="finish" data-id="${jar.id}">✔️ ${t('finish')}</button>` : ''}
        </div>
      </section>`}
    <section class="panel">
      <div class="panel-head"><h2 class="panel-title">${t('detailsTitle')}</h2>${active ? `<button class="btn small ghost" data-action="edit" data-id="${jar.id}">✏️ ${t('edit')}</button>` : ''}</div>
      <dl class="rows">
        ${row(t('started'), fmtDate(Date.parse(jar.startedAt), true))}
        ${jar.saltPct !== null && jar.saltPct !== undefined ? row(t('salt'), `${Number(jar.saltPct).toLocaleString(getLang())}%${jar.vegG || jar.waterG ? ` · ${saltGrams(jar.vegG, jar.waterG, jar.saltPct)} g` : ''}${saltLow ? ` <span class="tag danger">⚠️ &lt; ${jar.saltMin}%</span>` : ''}`) : ''}
        ${row(t('temp'), `${jar.ambientTemp ?? 20} °C`)}
        ${jar.volumeL ? row(t('volume'), `${jar.volumeL} L`) : ''}
        ${row(t('burpPlan'), esc(rhythmShort(jar)))}
      </dl>
    </section>
    ${jar.recipe ? recipeCard(jar) : ''}
    <section class="panel">
      <div class="panel-head"><h2 class="panel-title">${t('logTitle')}</h2>
        <div class="head-actions">
          <button class="btn small ghost" data-action="note" data-id="${jar.id}">📝 ${t('addNote')}</button>
          <button class="btn small ghost" data-action="obs" data-id="${jar.id}">👀 ${t('addObs')}</button>
        </div>
      </div>
      <ul class="timeline">${logEntries(jar).map((e) => entryHtml(jar, e)).join('')}</ul>
    </section>
    <p class="center"><button class="btn danger small" data-action="delete" data-id="${jar.id}">${t('deleteJar')}</button></p>`;
}

// ---------- Fermidex, badges (T4, T5) ----------

function viewDex(now) {
  const dex = fermidex(state.jars);
  const badges = earnedBadges(state.jars, allTemplates(), now);
  const streak = burpStreak(state.jars, now);
  // Een Fermi die nu wordt vrijgespeeld blijft dicht tot de animatie hem onthult.
  const has = (id) => dex.has(id) && !(pendingUnlock?.isNew && pendingUnlock.key === `tpl:${id}`);
  const got = TEMPLATES.filter((x) => has(x.id)).length;
  return `${header(t('dexTitle'))}
    <section class="panel">
      <div class="progress-head"><p><span class="big-num">${got}</span> <span class="muted">/ ${TEMPLATES.length}</span></p><span class="pill soft">${badges.filter((b) => b.earned).length} 🏅</span></div>
      <div class="bar"><div class="bar-fill" style="width:${(got / TEMPLATES.length) * 100}%"></div></div>
      <p class="field-hint">${t('dexIntroWorld')}</p>
    </section>
    ${got ? `<p class="field-hint dex-hint">${getLang() === 'nl' ? 'Tik op een Fermi om de onthulling opnieuw te zien.' : 'Tap a Fermi to replay its reveal.'}</p>` : ''}
    ${CONTINENTS.map((c) => {
      const list = TEMPLATES.filter((x) => x.continent === c);
      return `<h2>${t(`continent_${c}`)} <span class="count-muted">${list.filter((x) => has(x.id)).length}/${list.length}</span></h2>
      <div class="dex">${list.map((tpl) => (has(tpl.id)
        ? `<button type="button" class="dex-item" data-dex="tpl:${tpl.id}" data-action="replay" data-key="tpl:${tpl.id}">
          ${character(tpl.species, 'proud', { size: 64, avatar: tpl.avatar, label: tl(tpl.name) })}
          <small class="dex-no">${String(TEMPLATES.indexOf(tpl) + 1).padStart(3, '0')}</small><span>${esc(tl(tpl.name))}</span></button>`
        : `<div class="dex-item locked" data-dex="tpl:${tpl.id}" role="img" aria-label="${t('dexLocked')}">
          ${character(tpl.species, 'happy', { size: 64, avatar: tpl.avatar, label: t('dexLocked') })}</div>`)).join('')}</div>`;
    }).join('')}
    ${state.jars.some((j) => j.recipe) ? `<h2>${t('dexOwn')}</h2><div class="dex">${state.jars.filter((j) => j.recipe).sort((a, b) => !!b.harvestedAt - !!a.harvestedAt).map((j) => (j.harvestedAt && !(pendingUnlock?.isNew && pendingUnlock.key === `own:${j.id}`)
      ? `<button type="button" class="dex-item" data-dex="own:${j.id}" data-action="replay" data-key="own:${j.id}">
          ${character('custom', 'proud', { size: 64, avatar: j.avatar, label: j.name })}
          <small class="dex-no">${esc(j.recipe.items.map((i) => tl(i.name)).join(' + '))}</small><span>${esc(j.name)}</span></button>`
      : `<div class="dex-item locked" data-dex="own:${j.id}" role="img" aria-label="${t('dexLocked')}">
          ${character('custom', 'happy', { size: 64, avatar: j.avatar, label: t('dexLocked') })}</div>`)).join('')}</div>` : ''}
    <h2>${t('badgesTitle')}</h2>
    ${streak ? `<p class="note">🔥 ${t('streak', { n: streak })}</p>` : ''}
    <p class="field-hint">${t('badgesEarned', { n: badges.filter((b) => b.earned).length, total: badges.length })}</p>
    <ul class="panel list badge-list">${badgeOrder(badges).map(badgeRow).join('')}</ul>
    <nav class="panel list"><a class="list-row" href="#/archive"><span class="list-icon" aria-hidden="true">📦</span><span class="list-main"><span class="list-title">${t('archiveTitle')}</span></span><span class="chev" aria-hidden="true">›</span></a></nav>`;
}

// Badges: eerst die je bijna hebt, dan de rest, behaalde onderaan.
const badgeOrder = (list) => [...list].sort((a, b) => (a.earned - b.earned) || (b.pct - a.pct));

function badgeRow(bd) {
  const left = bd.goal - bd.value;
  const hint = bd.earned ? t('badgeDone')
    : bd.goal === 1 ? ''
    : bd.missing ? t('badgeLeftWorld', { list: bd.missing.map((c) => t(`continent_${c}`)).join(', ') })
    : bd.unit === 'days' ? t('badgeLeftDays', { n: left })
    : t('badgeLeft', { n: left });
  return `<li class="list-row static badge-row${bd.earned ? ' earned' : ''}">
    <span class="list-icon badge-tile" aria-hidden="true">${bd.icon}</span>
    <span class="list-main">
      <span class="badge-head"><span class="list-title">${t(`badge_${bd.id}`)}</span><span class="badge-count">${bd.earned ? '✓' : `${bd.value} / ${bd.goal}`}</span></span>
      <span class="list-sub">${t(`badge_${bd.id}_d`)}</span>
      <span class="badge-bar" role="progressbar" aria-valuemin="0" aria-valuemax="${bd.goal}" aria-valuenow="${bd.value}" aria-label="${t(`badge_${bd.id}`)}"><span style="width:${bd.pct * 100}%"></span></span>
      ${hint ? `<span class="badge-hint">${!bd.earned && bd.pct >= 0.75 ? `${t('badgeAlmost')} ` : ''}${hint}</span>` : ''}
    </span>
  </li>`;
}

// ---------- Archief (F9, scenario 6) ----------

function viewArchive() {
  const now = Date.now();
  const done = state.jars.filter((j) => j.status !== 'active').sort((a, b) => Date.parse(b.harvestedAt) - Date.parse(a.harvestedAt));
  const best = done.filter((j) => j.rating).sort((a, b) => b.rating - a.rating).slice(0, 3);
  const item = (jar) => {
    const tpl = jarTpl(jar);
    const lastTaste = [...jar.log].reverse().find((e) => e.kind === 'taste' && e.text);
    const facts = [tl(tpl?.name), fmtDuration((Date.parse(jar.harvestedAt) - Date.parse(jar.startedAt)) / HOUR), `${jar.ambientTemp ?? 20} °C`, jar.saltPct ? `${Number(jar.saltPct).toLocaleString(getLang())}%` : ''].filter(Boolean).join(' · ');
    return `<div class="list-row archive-row">
      <a class="archive-link" href="#/jar/${jar.id}">
        ${jarChar(jar, now, 48)}
        <span class="list-main">
          <span class="list-title">${esc(jar.name)} ${jar.rating ? `<span class="stars-inline small" aria-label="${jar.rating}/5">${stars(jar.rating)}</span>` : ''}</span>
          <span class="list-sub">${esc(facts)}</span>
          ${lastTaste ? `<span class="list-quote">“${esc(lastTaste.text)}”</span>` : ''}
        </span>
      </a>
      <a class="icon-btn" href="${repeatHref(jar)}" aria-label="${t('repeat')}: ${esc(jar.name)}" title="${t('repeat')}">🔁</a>
    </div>`;
  };
  return `${header(t('archiveTitle'), '#/dex')}
    ${done.length ? `${best.length ? `<h2>🏆 ${t('bestBatches')}</h2><section class="panel list">${best.map(item).join('')}</section>` : ''}
      <h2>${t('archiveTitle')} <span class="count-muted">${done.length}</span></h2><section class="panel list">${done.map(item).join('')}</section>`
      : `<section class="panel empty">${character('sauerkraut', 'retired', { size: 90 })}<p>${t('archiveEmpty')}</p></section>`}`;
}

// ---------- Kahm of schimmel (V1). Geen karakter: hier spreekt de app gewoon helder. ----------

const KAHM_SVG = `<svg viewBox="0 0 160 110" role="img" aria-label="Kahm"><rect x="20" y="20" width="120" height="86" rx="10" fill="#e9dfb8"/><rect x="20" y="20" width="120" height="18" rx="6" fill="#f6f2e4"/><path d="M24 30 q10 -6 20 0 t20 0 t20 0 t20 0 t20 0 t12 0" fill="none" stroke="#d8cfae" stroke-width="2"/><path d="M28 34 q8 -4 16 0 t16 0 t16 0 t16 0 t16 0 t16 0" fill="none" stroke="#e2d9bb" stroke-width="1.5"/><g fill="#b9c98a"><circle cx="50" cy="70" r="8"/><circle cx="90" cy="80" r="9"/><circle cx="115" cy="62" r="7"/></g></svg>`;
const MOLD_SVG = `<svg viewBox="0 0 160 110" role="img" aria-label="Schimmel / mould"><rect x="20" y="20" width="120" height="86" rx="10" fill="#e9dfb8"/><g fill="#5b8f4a"><circle cx="54" cy="30" r="12"/><circle cx="62" cy="24" r="8"/></g><g fill="#3c6aa8"><circle cx="104" cy="30" r="10"/></g><g fill="#2d2d2d"><circle cx="86" cy="26" r="5"/></g><g stroke="#f4f4f4" stroke-width="1.4" stroke-linecap="round"><path d="M48 22 l-3 -6 M54 18 l0 -6 M62 16 l3 -6 M68 22 l5 -4 M100 22 l-2 -6 M108 20 l3 -5 M112 28 l6 -2 M44 30 l-6 -1"/></g><g fill="#e98bb0"><circle cx="124" cy="36" r="4"/></g></svg>`;

function viewSafety(q) {
  const a = q.get('a') || '';
  let verdict = null;
  if (a[0] === 'y' || a[1] === 'y') verdict = 'mold';
  else if (a.includes('u')) verdict = 'unsure';
  else if (a[2] === 'y') verdict = 'kahm';
  else if (a[2] === 'n') verdict = 'unsure';
  const step = verdict ? null : a.length;
  const qBtn = (val, label) => `<a class="btn" href="#/safety?a=${a}${val}">${label}</a>`;
  return `${header(t('safetyTitle'), '#/more')}
    <p class="safety-intro"><strong>${t('safetyIntro')}</strong></p>
    <div class="compare">
      <figure class="card">${KAHM_SVG}<figcaption><h3>${t('kahmTitle')} — OK</h3><p>${t('kahmDesc')}</p></figcaption></figure>
      <figure class="card danger-card">${MOLD_SVG}<figcaption><h3>${t('moldTitle')} — ${getLang() === 'nl' ? 'weggooien' : 'throw out'}</h3><p>${t('moldDesc')}</p></figcaption></figure>
    </div>
    <section class="card checker" aria-live="polite">
      ${verdict ? `<p class="verdict verdict-${verdict}"><strong>${t(verdict === 'mold' ? 'verdictMold' : verdict === 'kahm' ? 'verdictKahm' : 'verdictUnsure')}</strong></p><a class="btn" href="#/safety">↺</a>`
        : `<p><strong>${t(`q${step + 1}`)}</strong></p><div class="actions">${qBtn('y', t('yes'))}${qBtn('n', t('no'))}${qBtn('u', t('unsure'))}</div>`}
    </section>
    <p class="disclaimer">${t('disclaimer')}</p>`;
}

// ---------- Meer / instellingen (F6, N4, N5) ----------

function viewMore() {
  const perm = notify.permission();
  const s = state.settings;
  const linkRow = (href, icon, label) => `<a class="list-row" href="${href}"><span class="list-icon" aria-hidden="true">${icon}</span><span class="list-main"><span class="list-title">${label}</span></span><span class="chev" aria-hidden="true">›</span></a>`;
  const btnRow = (action, icon, label) => `<button class="list-row" type="button" data-action="${action}"><span class="list-icon" aria-hidden="true">${icon}</span><span class="list-main"><span class="list-title">${label}</span></span><span class="chev" aria-hidden="true">›</span></button>`;
  return `${header(t('moreTitle'))}
    <nav class="panel list">
      ${linkRow('#/archive', '📦', t('archiveTitle'))}
      ${linkRow('#/safety', '🔍', t('safetyTitle'))}
    </nav>
    ${swReady || isStandalone() ? `<section class="panel">
      <h2 class="panel-title">📲 ${t('installTitle')}</h2>
      ${isStandalone() ? `<p>✅ ${t('installed')}</p>`
        : installPrompt ? `<button class="btn primary big" data-action="install">${t('installApp')}</button>`
        : `<p class="note">${/iphone|ipad|ipod/i.test(navigator.userAgent) ? t('installIos') : t('installOther')}</p>`}
    </section>` : ''}
    <h2>${t('settingsTitle')}</h2>
    <section class="panel list">
      <label class="list-row"><span class="list-icon" aria-hidden="true">🌐</span><span class="list-main"><span class="list-title">${t('language')}</span></span>
        <select class="inline-select" data-setting="lang">${LANGS.map((l) => `<option value="${l}"${l === s.lang ? ' selected' : ''}>${l === 'nl' ? 'Nederlands' : 'English'}</option>`).join('')}</select></label>
      <div class="list-row static"><span class="list-icon" aria-hidden="true">🔔</span>
        <span class="list-main"><span class="list-title">${t('notifications')}</span><span class="list-sub">${perm === 'granted' ? t('notifOn') : perm === 'denied' ? t('notifDenied') : perm === 'unsupported' ? t('notifUnsupported') : t('notifHow')}</span></span>
        ${perm === 'granted' ? `<button class="btn small ghost" data-action="notif-test">${t('notifTest')}</button>` : perm === 'default' ? `<button class="btn small primary" data-action="notif-enable">${t('turnOn')}</button>` : ''}
      </div>
      <div class="list-row static column"><span class="list-row-head"><span class="list-icon" aria-hidden="true">🌙</span><span class="list-title">${t('quietHours')}</span></span>
        <div class="field-grid">
          ${field(t('quietFrom'), `<input type="time" data-setting="quietStart" value="${s.quietStart}">`)}
          ${field(t('quietTo'), `<input type="time" data-setting="quietEnd" value="${s.quietEnd}">`)}
        </div>
      </div>
      <label class="list-row"><span class="list-icon" aria-hidden="true">◐</span><span class="list-main"><span class="list-title">${t('darkMode')}</span><span class="list-sub">${s.theme === 'dark' || s.theme === 'light' ? t('darkModeOwn') : t('darkModeAuto')}</span></span>
        <span class="switch"><input type="checkbox" role="switch" data-action="theme-toggle"${isDark() ? ' checked' : ''}><span aria-hidden="true"></span></span></label>
      ${s.theme === 'dark' || s.theme === 'light' ? `<div class="list-row static"><span class="list-icon" aria-hidden="true"></span><span class="list-main"><span class="list-sub">${t('darkModeFollowHint')}</span></span><button class="btn small ghost" data-action="theme-auto">${t('darkModeFollow')}</button></div>` : ''}
      <label class="list-row"><span class="list-icon" aria-hidden="true">⚠️</span><span class="list-main"><span class="list-title">${t('urgentInQuiet')}</span></span>
        <span class="switch"><input type="checkbox" role="switch" data-setting="urgentInQuiet"${s.urgentInQuiet ? ' checked' : ''}><span aria-hidden="true"></span></span></label>
    </section>
    <p class="field-hint">${t('notifHow')}</p>
    <h2>${t('data')}</h2>
    <section class="panel list">
      ${btnRow('export-csv', '📄', t('exportCsv'))}
      ${btnRow('export-json', '💾', t('exportJson'))}
      <label class="list-row"><span class="list-icon" aria-hidden="true">📥</span><span class="list-main"><span class="list-title">${t('importJson')}</span></span><span class="chev" aria-hidden="true">›</span><input type="file" accept="application/json,.json" data-action="import" class="sr"></label>
      ${state.jars.some((j) => j.demo)
        ? `<button class="list-row" type="button" data-action="demo-remove"><span class="list-icon" aria-hidden="true">🧹</span><span class="list-main"><span class="list-title danger-text">${t('removeDemo')}</span><span class="list-sub">${t('removeDemoSub', { n: state.jars.filter((j) => j.demo).length })}</span></span><span class="chev" aria-hidden="true">›</span></button>`
        : btnRow('demo', '🧪', t('loadDemo'))}
    </section>
    <h2>${t('about')}</h2>
    <section class="panel">
      <p>${t('welcomeText')}</p>
      <p class="note warn">${t('disclaimer')}</p>
      <p class="field-hint">${t('templateDisclaimer')}</p>
    </section>`;
}


// ---------- Eigen ferment (E1–E10) ----------

let draft = null;

function newDraft(from) {
  const d = { fromId: from?.id || null, items: [], spices: [], overrides: {}, seed: Math.floor(Math.random() * 1e6), name: '', nameTouched: false, color: null, query: '', temp: 20, volumeL: 1 };
  if (from?.recipe) {
    d.items = from.recipe.items.map((i) => ({ ...i }));
    d.spices = from.recipe.spices.map((x) => ({ ...x }));
    d.overrides = { method: from.recipe.method, saltPct: from.saltPct, waterG: from.recipe.waterG, minD: Math.round(from.minH / 24), maxD: Math.round(from.maxH / 24), burpEveryH: from.burp?.[0]?.everyH ?? 0 };
    if (from.avatar) { d.seed = from.avatar.seed; d.color = from.avatar.color; }
    d.name = `${from.name} II`;
    d.nameTouched = true;
    d.temp = from.ambientTemp ?? 20;
    d.volumeL = from.volumeL ?? 1;
  }
  return d;
}

const numOr = (v, fb) => (v === '' || v === undefined || v === null || Number.isNaN(Number(v)) ? fb : Number(v));

function effectivePlan() {
  const d = deriveRecipe(draft.items);
  if (!d) return null;
  const o = draft.overrides;
  const method = o.method || d.method;
  const brineWater = d.waterG || Math.round((d.totalG * 0.8) / 10) * 10;
  return {
    derived: d,
    method,
    saltPct: numOr(o.saltPct, method === d.method ? d.saltPct : method === 'dry' ? 2 : 2.5),
    waterG: method === 'brine' ? numOr(o.waterG, brineWater) : 0,
    minD: Math.max(1, numOr(o.minD, d.minD)),
    maxD: Math.max(1, numOr(o.maxD, d.maxD)),
    burpEveryH: Math.max(0, numOr(o.burpEveryH, d.burpEveryH)),
  };
}

function draftAvatar() {
  const av = makeAvatar(draft.items, draft.spices, draft.seed);
  if (draft.color) av.color = draft.color;
  return av;
}

const draftName = () => (draft.nameTouched ? draft.name : suggestCustomName(draft.items, getLang(), draft.seed));

function seasonLabel(item) {
  if (!item.season) return t('seasonUnknown');
  if (item.season.length === 12) return t('seasonAll');
  const r = seasonRange(item);
  return inSeason(item) ? `🌱 ${t('seasonNow')}` : t('seasonOut', { range: `${monthName(r[0])}–${monthName(r[1])}` });
}

const itemMeta = (i) => `${t(`cat_${i.category}`)} · ${t(`hard_${i.hardness}`)} · ${t(`sugar_${i.sugar}`)}`;

function viewCustom(q, now) {
  if (!draft || (q.get('from') && draft.fromId !== q.get('from'))) draft = newDraft(q.get('from') ? jarById(q.get('from')) : null);
  return `${header(t('customTitle'), '#/new', { lead: t('customCardSub') })}
    <form id="custom-form" class="form create" novalidate>
      <section class="panel">
        <h2 class="panel-title">🥕 ${t('cVeg')}</h2>
        <label class="sr" for="ing-search">${t('cVegSearch')}</label>
        <input id="ing-search" type="search" autocomplete="off" value="${esc(draft.query)}" placeholder="${getLang() === 'nl' ? 'Zoek, bijv. rode kool, wortel, appel' : 'Search, e.g. red cabbage, carrot, apple'}">
        <div id="ing-suggest" class="suggest"></div>
        <ul id="ing-list" class="ing-rows"></ul>
        <p class="field-hint">${t('cVegHint')}</p>
      </section>
      <section class="panel">
        <h2 class="panel-title">🌿 ${t('cSpices')}</h2>
        <div id="spice-chips" class="filters wrap"></div>
        <div class="add-row"><input id="spice-free" placeholder="${t('cSpiceFree')}" aria-label="${t('cSpiceFree')}"><button type="button" class="btn" data-action="spice-free">${t('cAdd')}</button></div>
        <ul id="spice-list" class="ing-rows"></ul>
      </section>
      <section class="panel" id="plan-box"></section>
      <section class="panel" id="avatar-box"></section>
      <section class="panel">
        <h2 class="panel-title">🗓️ ${t('cStart')}</h2>
        <div class="field-grid">
          ${field(t('fStart'), `<input type="datetime-local" id="c-start" value="${toLocalInput(now)}">`)}
          ${field(t('planTemp'), `<input type="number" id="c-temp" min="5" max="40" step="0.5" value="${esc(draft.temp)}" inputmode="decimal">`, '°C')}
          ${field(t('volume'), `<input type="number" id="c-volume" min="0.05" step="0.05" value="${esc(draft.volumeL)}" inputmode="decimal">`, 'L')}
        </div>
        <p class="note">🪨 ${t('vegTipShort')}</p>
      </section>
      <div id="custom-error"></div>
      <p class="center"><button type="button" class="btn danger small" data-action="custom-restart">${t('cRestart')}</button></p>
      <div class="sticky-cta"><button class="btn primary big" type="submit">${t('create')}</button></div>
    </form>`;
}

function renderSuggest() {
  const box = document.getElementById('ing-suggest');
  if (!box) return;
  const q = draft.query.trim();
  if (!q) { box.innerHTML = ''; return; }
  const hits = searchIngredients(q);
  box.innerHTML = `${hits.map((i) => `<button type="button" class="suggest-item" data-action="ing-add" data-ing="${i.id}">
      <span class="swatch" style="background:${i.color}"></span><span><b>${esc(tl(i.name))}</b><small>${itemMeta(i)} · ${seasonLabel(i)}</small></span><span class="plus" aria-hidden="true">＋</span></button>`).join('')}
    <div class="free-add"><span class="field-hint">${hits.length ? t('cNoMatch') : t('cAddFree', { name: esc(q) })}</span>
      <div class="filters wrap">${CATEGORIES.map((c) => `<button type="button" class="chip" data-action="ing-free" data-cat="${c}">${t(`cat_${c}`)}</button>`).join('')}</div></div>`;
}

function renderIngredients() {
  const list = document.getElementById('ing-list');
  if (!list) return;
  const main = mainItem(draft.items);
  list.innerHTML = draft.items.map((i, idx) => `<li class="ing-row">
      <span class="swatch big" style="background:${i.color}"></span>
      <div class="ing-info"><span class="ing-name">${esc(tl(i.name))}${i === main ? ` <span class="pill">${t('cMain')}</span>` : ''}</span><span class="list-sub">${t(`cat_${i.category}`)} · ${seasonLabel(i)}</span></div>
      <span class="input-wrap has-unit ing-weight"><input type="number" min="0" step="10" inputmode="numeric" data-ing-weight="${idx}" value="${i.weightG || ''}" aria-label="${t('cWeight')} ${esc(tl(i.name))}"><span class="unit">g</span></span>
      <button type="button" class="icon-btn" data-action="ing-remove" data-idx="${idx}" aria-label="${t('cRemove')} ${esc(tl(i.name))}">✕</button>
    </li>`).join('');
}

function renderSpices() {
  const chips = document.getElementById('spice-chips');
  if (!chips) return;
  const chosen = new Set(draft.spices.map((x) => x.id));
  chips.innerHTML = SPICES.map((x) => `<button type="button" class="chip${chosen.has(x.id) ? ' on' : ''}" aria-pressed="${chosen.has(x.id)}" data-action="spice-toggle" data-spice="${x.id}">${esc(tl(x.name))}</button>`).join('');
  document.getElementById('spice-list').innerHTML = draft.spices.map((x, idx) => `<li class="ing-row">
      <span class="swatch big" style="background:${x.color}"></span>
      <div class="ing-info"><span class="ing-name">${esc(tl(x.name))}</span>${x.hint ? `<span class="list-sub">💡 ${esc(tl(x.hint))}</span>` : ''}</div>
      <input class="amount" data-spice-amount="${idx}" value="${esc(x.amount || '')}" placeholder="${getLang() === 'nl' ? 'bijv. 1 tl' : 'e.g. 1 tsp'}" aria-label="${t('cAmount')}">
      <button type="button" class="icon-btn" data-action="spice-remove" data-idx="${idx}" aria-label="${t('cRemove')} ${esc(tl(x.name))}">✕</button>
    </li>`).join('');
}

function renderPlan() {
  const box = document.getElementById('plan-box');
  if (!box) return;
  const p = effectivePlan();
  if (!p) { box.innerHTML = `<h2 class="panel-title">🧂 ${t('cPlan')}</h2><p class="field-hint">${t('cNeedVeg')}</p>`; return; }
  box.innerHTML = `<div class="panel-head"><h2 class="panel-title">🧂 ${t('cPlan')}</h2><span id="plan-reset-slot"></span></div>
    <div class="segmented" role="radiogroup" aria-label="${t('cMethod')}">
      ${['dry', 'brine'].map((m) => `<label class="${p.method === m ? 'on' : ''}"><input type="radio" name="c-method" value="${m}" data-plan="method"${p.method === m ? ' checked' : ''}>${t(`method_${m}`)}</label>`).join('')}
    </div>
    <p class="field-hint">${t(`methodWhy_${p.method}`)}</p>
    <div class="salt-result" id="plan-salt"></div>
    <div class="field-grid">
      ${field(t('fSalt'), `<input type="number" min="0" max="15" step="0.1" data-plan="saltPct" value="${p.saltPct}" inputmode="decimal">`, '%')}
      ${p.method === 'brine' ? field(t('fWater').replace(/ \(.*\)/, ''), `<input type="number" min="0" step="10" data-plan="waterG" value="${p.waterG}" inputmode="numeric">`, 'g') : ''}
      ${field(t('fMinDays'), `<input type="number" min="1" data-plan="minD" value="${p.minD}" inputmode="numeric">`, t('days'))}
      ${field(t('fMaxDays'), `<input type="number" min="1" data-plan="maxD" value="${p.maxD}" inputmode="numeric">`, t('days'))}
      ${field(t('cBurpEvery'), `<input type="number" min="0" step="1" data-plan="burpEveryH" value="${p.burpEveryH}" inputmode="numeric">`, t('hours'), t('cBurpNone'))}
    </div>
    <div id="plan-out"></div>`;
  renderPlanOut();
}

function renderPlanOut() {
  const out = document.getElementById('plan-out');
  const p = effectivePlan();
  if (!out || !p) return;
  const temp = Number(document.getElementById('c-temp')?.value || draft.temp);
  const fac = tempFactor(temp);
  const loc = (n) => Number(n).toLocaleString(getLang());
  const warns = recipeWarnings(draft.items, p).map((w) => {
    if (w.code === 'saltLow') return t('warnSaltLow');
    if (w.code === 'fruit') return t('warnFruit', { p: w.share });
    return t('warnStarch', { names: w.names.map((i) => tl(i.name)).join(', ') });
  });
  document.getElementById('plan-salt').innerHTML = `<span class="salt-big">${t('saltBig', { g: loc(recipeSalt(draft.items, p)) })}</span>
    <span class="salt-sub">${t('saltFor', { veg: loc(p.derived.totalG), water: p.method === 'brine' && p.waterG ? t('saltWaterPart', { w: loc(p.waterG) }) : '', p: loc(p.saltPct) })} · ${t('planReady').toLowerCase()} ${fmtRange(p.minD * 24 * fac, Math.max(p.minD, p.maxD) * 24 * fac)}</span>`;
  out.innerHTML = warns.map((w) => `<p class="note warn" role="alert">⚠️ ${esc(w)}</p>`).join('');
  const slot = document.getElementById('plan-reset-slot');
  if (slot) slot.innerHTML = Object.keys(draft.overrides).length ? `<button type="button" class="btn small ghost" data-action="plan-reset">↺ ${t('cReset')}</button>` : '';
}

function renderAvatar() {
  const box = document.getElementById('avatar-box');
  if (!box) return;
  const av = draftAvatar();
  const p = effectivePlan();
  box.innerHTML = `<h2 class="panel-title">✨ ${t('cAvatar')}</h2>
    <div class="create-hero">
      <div id="avatar-preview" class="avatar-preview">${draft.items.length ? character('custom', 'happy', { size: 140, avatar: av, lid: !!p?.burpEveryH, label: draftName() }) : character('custom', 'sleepy', { size: 140, avatar: { shape: 'round', color: '#e6dac6', dots: [] } })}</div>
      <div class="name-field">
        <input id="c-name" maxlength="40" value="${esc(draftName())}" aria-label="${t('fName')}">
        <button type="button" class="btn icon" data-action="custom-name" aria-label="${t('fNameShuffle')}" title="${t('fNameShuffle')}">↻</button>
      </div>
      <div class="avatar-tools">
        <label class="color-chip"><input type="color" id="c-color" value="${av.color}" aria-label="${t('cColor')}"><span>${t('cColor')}</span></label>
        <button type="button" class="btn" data-action="avatar-regen">🔄 ${t('cRegen')}</button>
      </div>
    </div>
    <p class="field-hint center">${t('cAvatarHint')}</p>`;
}

function updatePreview() {
  const el = document.getElementById('avatar-preview');
  if (el && draft.items.length) el.innerHTML = character('custom', 'happy', { size: 130, avatar: draftAvatar(), lid: !!effectivePlan()?.burpEveryH, label: draftName() });
}

function renderCustomAll() {
  renderSuggest(); renderIngredients(); renderSpices(); renderPlan(); renderAvatar();
  stripEmoji(document.getElementById('custom-form'));
}

function bindCustom() {
  const form = document.getElementById('custom-form');
  renderCustomAll();
  form.addEventListener('input', (e) => {
    const el = e.target;
    if (el.id === 'ing-search') { draft.query = el.value; renderSuggest(); return; }
    if (el.dataset.ingWeight !== undefined) {
      draft.items[Number(el.dataset.ingWeight)].weightG = Number(el.value) || 0;
      if (!draft.overrides.waterG) renderPlan(); else renderPlanOut();
      renderAvatar();
      return;
    }
    if (el.dataset.spiceAmount !== undefined) { draft.spices[Number(el.dataset.spiceAmount)].amount = el.value; return; }
    if (el.dataset.plan) {
      draft.overrides[el.dataset.plan] = el.value;
      if (el.dataset.plan === 'method') { delete draft.overrides.saltPct; renderPlan(); } else renderPlanOut();
      if (el.dataset.plan === 'burpEveryH') updatePreview();
      return;
    }
    if (el.id === 'c-name') { draft.name = el.value; draft.nameTouched = true; return; }
    if (el.id === 'c-color') { draft.color = el.value; updatePreview(); return; }
    if (el.id === 'c-temp') { draft.temp = el.value; renderPlanOut(); return; }
    if (el.id === 'c-volume') draft.volumeL = el.value;
  });
  // Gewicht bepaalt de hoofdgroente; na het intypen de lijst opnieuw tekenen.
  form.addEventListener('change', (e) => { if (e.target.dataset.ingWeight !== undefined) renderIngredients(); });
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const p = effectivePlan();
    const err = document.getElementById('custom-error');
    if (!p) { err.innerHTML = `<p class="alert" role="alert">${t('cNeedVeg')}</p>`; document.getElementById('ing-search').focus(); return; }
    const avatar = draftAvatar();
    const name = draftName().trim() || 'Fermi';
    p.maxD = Math.max(p.minD, p.maxD);
    const tpl = recipeTemplate({ items: draft.items, spices: draft.spices, plan: p, avatar, name });
    const startVal = document.getElementById('c-start').value;
    const jar = jarFromTemplate(tpl, {
      name,
      startedAt: startVal ? new Date(startVal).getTime() : Date.now(),
      volumeL: numOr(draft.volumeL, 1),
      saltPct: p.saltPct,
      vegG: p.derived.totalG,
      waterG: p.method === 'brine' ? p.waterG : 0,
      ambientTemp: numOr(draft.temp, 20),
    });
    jar.log.push({ id: uid('e'), at: jar.startedAt, kind: 'event', event: 'created' });
    commit((s) => { s.jars.push(jar); }, { rerender: false });
    draft = null;
    location.hash = `#/jar/${jar.id}`;
  });
}

function customAction(action, el) {
  switch (action) {
    case 'ing-add': {
      const exists = draft.items.some((i) => i.id === el.dataset.ing);
      if (!exists) draft.items.push(makeItem(el.dataset.ing, draft.items.length ? 100 : 1000));
      break;
    }
    case 'ing-free': {
      const name = draft.query.trim();
      if (name) draft.items.push(customItem(name.charAt(0).toUpperCase() + name.slice(1), el.dataset.cat, draft.items.length ? 100 : 1000));
      break;
    }
    case 'ing-remove': draft.items.splice(Number(el.dataset.idx), 1); break;
    case 'spice-toggle': {
      const i = draft.spices.findIndex((x) => x.id === el.dataset.spice);
      if (i >= 0) draft.spices.splice(i, 1); else draft.spices.push({ ...SPICES.find((x) => x.id === el.dataset.spice) });
      break;
    }
    case 'spice-free': {
      const input = document.getElementById('spice-free');
      const name = input.value.trim();
      if (!name) return true;
      const known = SPICES.find((x) => [x.name.nl, x.name.en].some((n) => n.toLowerCase() === name.toLowerCase()));
      if (known && !draft.spices.some((x) => x.id === known.id)) draft.spices.push({ ...known });
      else if (!known) draft.spices.push({ id: `free-${Date.now()}`, name: { nl: name, en: name }, color: '#7a5a3a' });
      input.value = '';
      break;
    }
    case 'spice-remove': draft.spices.splice(Number(el.dataset.idx), 1); break;
    case 'plan-reset': draft.overrides = {}; break;
    case 'avatar-regen': draft.seed = Math.floor(Math.random() * 1e6); draft.color = null; break;
    case 'custom-name': draft.nameTouched = false; draft.seed += 1; break;
    case 'custom-restart': draft = newDraft(null); render(); return true;
    default: return false;
  }
  if (['ing-add', 'ing-free'].includes(action)) { draft.query = ''; document.getElementById('ing-search').value = ''; }
  renderCustomAll();
  return true;
}

// Recept op de detailpagina (met smaakhints, E8).
function recipeCard(jar) {
  const r = jar.recipe;
  const main = mainItem(r.items);
  return `<section class="card">
    <h2>${t('recipeTitle')}</h2>
    <p class="small"><b>${t('cMethod')}:</b> ${t(`method_${r.method}`)}${r.waterG ? ` · ${t('fWater')}: ${r.waterG} g` : ''}</p>
    <ul class="ing-list">${r.items.map((i) => `<li><span class="swatch" style="background:${i.color}"></span><div class="grow"><b>${esc(tl(i.name))}</b>${i === main ? ` <span class="pill">${t('cMain')}</span>` : ''}<small class="block muted">${seasonLabel(i)}</small></div><span class="tabnum">${i.weightG} g</span></li>`).join('')}</ul>
    ${r.spices.length ? `<ul class="ing-list">${r.spices.map((x) => `<li><span class="swatch" style="background:${x.color}"></span><div class="grow"><b>${esc(tl(x.name))}</b>${x.amount ? ` · ${esc(x.amount)}` : ''}${x.hint ? `<small class="block muted">💡 ${esc(tl(x.hint))}</small>` : ''}</div></li>`).join('')}</ul>` : ''}
  </section>`;
}

// ---------- Zuurdesem: voeden, piek, foto meten, bakplanner en bakmodus (Z1–Z40) ----------

const isSD = (jar) => !!jar?.starter && jar.starterUse === 'bake';
const activeStarter = () => state.jars.find((j) => j.status === 'active' && isSD(j));
const lastFeed = (jar) => {
  const f = jar.feeds?.length ? jar.feeds[jar.feeds.length - 1] : null;
  const lastBurp = jar.burps.length ? jar.burps[jar.burps.length - 1] : null;
  return f && f.at === lastBurp ? f : null;
};
const ratioKey = (r) => r.replaceAll(':', '');
const pad = (n) => String(n).padStart(2, '0');
function fmtCountdown(ms) {
  const s = Math.max(0, Math.round(ms / 1000));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  return h ? `${h}:${pad(m)}:${pad(s % 60)}` : `${pad(m)}:${pad(s % 60)}`;
}
const countdown = (at) => `<span class="countdown" data-countdown="${at}">${fmtCountdown(at - Date.now())}</span>`;

// Status na de laatste voeding (Z7) + rijzing (Z8) + bakken (Z16).
function sourdoughPanels(jar, now) {
  const feed = lastFeed(jar);
  const fridge = jar.location === 'fridge';
  const rise = jar.rise && feed && jar.rise.feedAt === feed.at ? jar.rise : null;
  const lastPct = rise?.points?.length ? rise.points[rise.points.length - 1].pct : null;
  let status = `<p class="field-hint">${t('sd_noFeed')}</p>`;
  if (feed && !fridge) {
    const ph = feedPhase(Date.parse(feed.at), feed.ratio, feed.temp, now);
    const fromP = ((ph.from - Date.parse(feed.at)) / (ph.end - Date.parse(feed.at))) * 100;
    const toP = ((ph.to - Date.parse(feed.at)) / (ph.end - Date.parse(feed.at))) * 100;
    const msg = ph.phase === 'rising' ? t('sd_peakIn', { t: fmtDuration((ph.from - now) / HOUR) }) : ph.phase === 'peak' ? t('sd_peakNow') : t('sd_peakPast', { t: fmtTime(ph.to) });
    status = `<div class="progress-head"><p><span class="big-num small">${t(`phase_${ph.phase}`)}</span></p><span class="pill soft">${feed.ratio} · ${feed.temp} °C</span></div>
      <div class="sd-timeline" role="img" aria-label="${esc(msg)}">
        <div class="sd-zone rising" style="width:${fromP}%"></div><div class="sd-zone peak" style="left:${fromP}%;width:${toP - fromP}%"></div><div class="sd-zone falling" style="left:${toP}%"></div>
        <div class="sd-now" style="left:${ph.pct * 100}%"></div>
      </div>
      <div class="milestones">
        <span><b>${t('sd_fed')}</b>${fmtTime(Date.parse(feed.at))}</span>
        <span><b>${t('phase_peak')}</b>${fmtTime(ph.from)}–${fmtTime(ph.to)}</span>
        <span><b>${t('phase_falling')}</b>${fmtWhen(ph.to, now)}</span>
      </div>
      <p class="note${ph.phase === 'peak' ? ' good' : ''}">${ph.phase === 'peak' ? '🍞' : ph.phase === 'rising' ? '⏳' : '📉'} ${msg}</p>`;
  }
  const measure = feed && !fridge ? `<div class="sd-rise">
      ${rise?.photo ? `<img class="sd-thumb" src="${rise.peakPhoto || rise.photo}" alt="">` : ''}
      <div class="sd-rise-main">
        <span class="stat-label">${t('sd_riseLabel')}</span>
        <span class="big-num small">${lastPct === null ? '—' : t('sd_risen', { p: lastPct })}</span>
        ${lastPct !== null && lastPct >= 100 ? `<span class="pill stage-established">${t('sd_doubled')}</span>` : ''}
      </div>
      <a class="btn" href="#/measure/${jar.id}">📷 ${t(rise ? 'sd_measurePoint' : 'sd_measureStart')}</a>
    </div>
    ${rise ? '' : `<p class="field-hint">${t('sd_measureHint')}</p>`}` : '';
  const bake = jar.bake ? (() => {
    const cur = currentStep(jar.bake, now);
    return `<p class="note good">⏱️ ${cur ? t('b_running', { step: t(`step_${cur.step.key}`), t: fmtWhen(cur.step.at, now) }) : t('bm_finished')}</p>
      <a class="btn primary big" href="#/bake/run">${t('b_open')}</a>`;
  })() : `<p class="field-hint">${t('b_sectionText')}</p><a class="btn primary big" href="#/bake">🍞 ${t('b_planBtn')}</a>`;
  return `<section class="panel"><h2 class="panel-title">🫧 ${t('sd_statusTitle')}</h2>${status}${measure}</section>
    ${starterControls(jar, now)}
    <section class="panel"><h2 class="panel-title">🍞 ${t('b_section')}</h2>${bake}</section>`;
}

// Z1/Z2/Z6: voeden met verhouding, calculator en voorspelde piek.
function dialogFeed(jar) {
  const prev = jar.feeds?.length ? jar.feeds[jar.feeds.length - 1] : null;
  const ratio0 = prev?.ratio || '1:2:2';
  const total0 = prev?.total || 150;
  const temp0 = prev?.temp ?? jar.ambientTemp ?? 22;
  openModal(`${modalHead('🥣', t('sd_feedTitle'), esc(jar.name))}
    <div class="segmented three" role="radiogroup" aria-label="${t('sd_ratio')}">${RATIOS.map((r) => `<label class="${r === ratio0 ? 'on' : ''}"><input type="radio" name="ratio" value="${r}"${r === ratio0 ? ' checked' : ''}>${r}</label>`).join('')}</div>
    <p class="field-hint" id="fd-hint"></p>
    <div class="field-grid">
      ${field(t('sd_total'), `<input type="number" name="total" min="20" step="10" value="${total0}" inputmode="numeric">`, 'g')}
      ${field(t('sd_kitchenTemp'), `<input type="number" name="temp" min="12" max="32" step="0.5" value="${temp0}" inputmode="decimal">`, '°C')}
    </div>
    <div class="salt-result"><span class="salt-sub" id="fd-amounts"></span><span class="salt-big small" id="fd-peak"></span></div>
    <div class="modal-actions"><button class="btn primary big" value="ok">🥣 ${t('sd_fed')}</button></div>`,
  (form) => {
    const f = form.elements;
    const at = nowISO();
    const feed = { at, ratio: f.ratio.value, total: Number(f.total.value) || 150, temp: Number(f.temp.value) || 22 };
    updateJar(jar.id, (j) => ({ ...j, burps: [...j.burps, at], feeds: [...(j.feeds || []).slice(-60), feed], ambientTemp: feed.temp, rise: null, riseHistory: archiveRise(j) }));
    toast(`🥣 ${jar.name}: ${t('sd_fed')}`);
  });
  const form = modal.querySelector('form');
  const update = () => {
    const f = form.elements;
    form.querySelectorAll('.segmented label').forEach((l) => l.classList.toggle('on', l.querySelector('input').checked));
    const a = feedAmounts(f.ratio.value, f.total.value);
    document.getElementById('fd-amounts').textContent = t('sd_amounts', { s: a.starter, f: a.flour, w: a.water });
    const [pa, pb] = ratioPeakH(f.ratio.value, f.temp.value);
    const n = Date.now();
    document.getElementById('fd-peak').textContent = `${t('sd_peakPredict')}: ${fmtTime(n + pa * HOUR)}–${fmtTime(n + pb * HOUR)}`;
    document.getElementById('fd-hint').textContent = t(`sd_ratioHint_${ratioKey(f.ratio.value)}`);
  };
  form.addEventListener('input', update);
  update();
}

// Z8h: alleen de start- en piekfoto van de laatste paar voedingen bewaren.
function archiveRise(j) {
  const hist = [...(j.riseHistory || [])];
  if (j.rise?.points?.length) {
    const peak = j.rise.points.reduce((a, b) => (b.pct > a.pct ? b : a));
    hist.push({ feedAt: j.rise.feedAt, maxPct: peak.pct, peakAt: peak.at, photo: j.rise.photo, peakPhoto: j.rise.peakPhoto });
  }
  return hist.slice(-20).map((h, i, arr) => (i < arr.length - 3 ? { ...h, photo: undefined, peakPhoto: undefined } : h));
}

// ---- Rijzing meten met foto (Z8a–c) ----
let camStream = null;
function stopCamera() { camStream?.getTracks().forEach((tr) => tr.stop()); camStream = null; }

function viewMeasure(id) {
  const jar = jarById(id);
  const feed = jar && lastFeed(jar);
  if (!jar || !feed) return `${header(t('m_title'), jar ? `#/jar/${jar.id}` : '#/shelf')}<p class="note">${t('m_startFirst')}</p>`;
  const rise = jar.rise && jar.rise.feedAt === feed.at ? jar.rise : null;
  return `${header(t('m_title'), `#/jar/${jar.id}`)}
    <p class="eyebrow">${esc(jar.name)} · ${t(rise ? 'sd_measurePoint' : 'sd_measureStart')}</p>
    <section class="panel" id="measure" data-id="${jar.id}" data-mode="${rise ? 'point' : 'start'}">
      <div class="cam-frame" id="cam-frame">
        <video id="cam-video" playsinline muted hidden></video>
        ${rise?.photo ? `<img id="cam-ghost" class="cam-ghost" src="${rise.photo}" alt="" hidden>` : ''}
        <div class="cam-empty" id="cam-empty">📷</div>
      </div>
      <p class="field-hint" id="cam-hint">${rise ? t('m_ghost') : t('m_tipBand')}</p>
      <div class="action-pair">
        <button type="button" class="btn primary big" data-action="cam-open" id="cam-btn">${t('m_camera')}</button>
        <label class="btn big">${t('m_upload')}<input type="file" accept="image/*" id="cam-file" class="sr"></label>
      </div>
    </section>`;
}

// Foto bijsnijden naar 3:4 (zelfde kader als het spookbeeld), max 480 px breed.
function cropToFrame(source, sw, sh) {
  const ratio = 3 / 4;
  let w = sw;
  let h = sw / ratio;
  if (h > sh) { h = sh; w = sh * ratio; }
  const c = document.createElement('canvas');
  c.width = 480;
  c.height = 640;
  c.getContext('2d').drawImage(source, (sw - w) / 2, (sh - h) / 2, w, h, 0, 0, 480, 640);
  return c.toDataURL('image/jpeg', 0.65);
}

function bindMeasure() {
  const box = document.getElementById('measure');
  if (!box) return;
  const file = document.getElementById('cam-file');
  file.addEventListener('change', () => {
    const f = file.files[0];
    if (!f) return;
    const img = new Image();
    const url = URL.createObjectURL(f);
    img.onload = () => { URL.revokeObjectURL(url); markPhoto(cropToFrame(img, img.naturalWidth, img.naturalHeight)); };
    img.src = url;
  });
}

async function openCamera() {
  const video = document.getElementById('cam-video');
  try {
    camStream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' }, audio: false });
    video.srcObject = camStream;
    video.hidden = false;
    await video.play();
    document.getElementById('cam-empty').hidden = true;
    const ghost = document.getElementById('cam-ghost');
    if (ghost) ghost.hidden = false;
    const btn = document.getElementById('cam-btn');
    btn.textContent = t('m_capture');
    btn.dataset.action = 'cam-capture';
  } catch {
    document.getElementById('cam-hint').textContent = t('m_noCamera');
  }
}

function capturePhoto() {
  const video = document.getElementById('cam-video');
  const data = cropToFrame(video, video.videoWidth, video.videoHeight);
  stopCamera();
  markPhoto(data);
}

// Lijnen slepen: bodem (alleen bij de startfoto) en oppervlak.
function markPhoto(data) {
  const box = document.getElementById('measure');
  const jar = jarById(box.dataset.id);
  const mode = box.dataset.mode;
  const rise = jar.rise;
  const lines = { bottom: mode === 'start' ? 0.85 : rise.bottom, top: mode === 'start' ? 0.55 : Math.max(0.05, rise.start - 0.15) };
  box.innerHTML = `<div class="mark-frame" id="mark-frame">
      <img src="${data}" alt="" draggable="false">
      <div class="mark-line bottom${mode === 'point' ? ' locked' : ''}" data-line="bottom"><span>${t('m_bottom')}</span></div>
      ${mode === 'point' ? `<div class="mark-line start" style="top:${rise.start * 100}%"></div>` : ''}
      <div class="mark-line top" data-line="top"><span>${t('m_surface')}</span></div>
    </div>
    <p class="field-hint">${t(mode === 'start' ? 'm_markStart' : 'm_markPoint')}</p>
    ${mode === 'point' ? `<div class="salt-result center"><span class="salt-big" id="mark-pct"></span><span class="salt-sub">${t('sd_riseLabel')}</span></div>` : ''}
    <div class="action-pair">
      <a class="btn big" href="#/measure/${jar.id}">${t('m_retake')}</a>
      <button type="button" class="btn primary big" id="mark-save">${t('m_save')}</button>
    </div>`;
  const frame = document.getElementById('mark-frame');
  const place = () => {
    frame.querySelector('[data-line=bottom]').style.top = `${lines.bottom * 100}%`;
    frame.querySelector('[data-line=top]').style.top = `${lines.top * 100}%`;
    const pctEl = document.getElementById('mark-pct');
    if (pctEl) pctEl.textContent = t('sd_risen', { p: risePct(rise.bottom, rise.start, lines.top) ?? 0 });
  };
  let dragging = null;
  const yOf = (e) => Math.min(0.98, Math.max(0.02, (e.clientY - frame.getBoundingClientRect().top) / frame.getBoundingClientRect().height));
  frame.addEventListener('pointerdown', (e) => {
    const y = yOf(e);
    dragging = mode === 'point' || Math.abs(y - lines.top) < Math.abs(y - lines.bottom) ? 'top' : 'bottom';
    lines[dragging] = y;
    frame.setPointerCapture(e.pointerId);
    place();
  });
  frame.addEventListener('pointermove', (e) => { if (dragging) { lines[dragging] = yOf(e); place(); } });
  frame.addEventListener('pointerup', () => { dragging = null; });
  frame.addEventListener('pointercancel', () => { dragging = null; });
  frame.addEventListener('dragstart', (e) => e.preventDefault());
  place();
  document.getElementById('mark-save').addEventListener('click', () => {
    const at = nowISO();
    if (mode === 'start') {
      if (lines.bottom <= lines.top) return toast(t('m_markStart'));
      updateJar(jar.id, (j) => ({ ...j, rise: { feedAt: lastFeed(j).at, photo: data, bottom: lines.bottom, start: lines.top, points: [] } }), { rerender: false });
    } else {
      const pct = risePct(rise.bottom, rise.start, lines.top) ?? 0;
      updateJar(jar.id, (j) => {
        const best = j.rise.peakPct ?? -Infinity;
        return { ...j, rise: { ...j.rise, points: [...j.rise.points, { at, top: lines.top, pct }], ...(pct > best ? { peakPct: pct, peakPhoto: data } : {}) } };
      }, { rerender: false });
      toast(`📏 ${t('sd_risen', { p: pct })}`);
    }
    location.hash = `#/jar/${jar.id}`;
  });
}

// ---- Bakplanner (Z16–Z21) ----
const bakeDraft = { targetAt: null, schedule: 'cold', loaves: 1, hydration: 75 };

function defaultTarget(now) {
  const d = new Date(now + 2 * 864e5);
  d.setHours(10, 0, 0, 0);
  return d.getTime();
}

function viewBakePlan(now) {
  const jar = activeStarter();
  if (!jar) return `${header(t('b_title'), '#/new')}<p class="note">${t('sd_noFeed')}</p><a class="btn primary big" href="#/new/sourdough">${t('create')}</a>`;
  if (jar.bake) { setTimeout(() => { location.hash = '#/bake/run'; }); return ''; }
  if (!bakeDraft.targetAt || bakeDraft.targetAt < now) bakeDraft.targetAt = defaultTarget(now);
  bakeDraft.temp = bakeDraft.temp ?? jar.ambientTemp ?? 22;
  return `${header(t('b_title'), `#/jar/${jar.id}`)}
    <form id="bake-form" class="form create">
      <section class="panel">
        ${field(t('b_target'), `<input type="datetime-local" name="target" value="${toLocalInput(bakeDraft.targetAt)}" required>`)}
        <div class="segmented" role="radiogroup" aria-label="${t('b_schedule')}">
          ${['cold', 'same'].map((s) => `<label class="${bakeDraft.schedule === s ? 'on' : ''}"><input type="radio" name="schedule" value="${s}"${bakeDraft.schedule === s ? ' checked' : ''}>${t(s === 'cold' ? 'b_cold' : 'b_same')}</label>`).join('')}
        </div>
        <p class="field-hint" id="bk-schedule-hint"></p>
        <div class="field-grid">
          ${field(t('b_loaves'), `<input type="number" name="loaves" min="1" max="6" value="${bakeDraft.loaves}" inputmode="numeric">`)}
          ${field(t('b_hydration'), `<input type="number" name="hydration" min="60" max="90" step="1" value="${bakeDraft.hydration}" inputmode="numeric">`, '%')}
          ${field(t('sd_kitchenTemp'), `<input type="number" name="temp" min="14" max="32" step="0.5" value="${bakeDraft.temp}" inputmode="decimal">`, '°C')}
        </div>
        ${jar.location === 'fridge' ? `<p class="note">❄️ ${t('b_fromFridge')}</p>` : ''}
      </section>
      <div id="bake-preview"></div>
      <div class="sticky-cta"><button class="btn primary big" type="submit">${t('b_start')}</button></div>
    </form>`;
}

function stepAmounts(step) {
  const a = step.amounts || {};
  return t(`step_${step.key}_do`, { s: a.starter, f: a.flour, w: a.water, l: a.levain, salt: a.salt, ratio: a.ratio, keep: a.keep });
}

function planFromForm(form, jar, now) {
  const f = form.elements;
  bakeDraft.targetAt = f.target.value ? new Date(f.target.value).getTime() : bakeDraft.targetAt;
  bakeDraft.schedule = f.schedule.value;
  bakeDraft.loaves = Math.max(1, Math.min(6, Number(f.loaves.value) || 1));
  bakeDraft.hydration = Math.max(60, Math.min(90, Number(f.hydration.value) || 75));
  bakeDraft.temp = Number(f.temp.value) || 22;
  return planBake({ ...bakeDraft, inFridge: jar.location === 'fridge', quietStart: state.settings.quietStart, quietEnd: state.settings.quietEnd, now });
}

function bindBakePlan() {
  const form = document.getElementById('bake-form');
  if (!form) return;
  const jar = activeStarter();
  const update = () => {
    const now = Date.now();
    const p = planFromForm(form, jar, now);
    form.querySelectorAll('.segmented label').forEach((l) => l.classList.toggle('on', l.querySelector('input').checked));
    document.getElementById('bk-schedule-hint').textContent = t(p.schedule === 'cold' ? 'b_coldHint' : 'b_sameHint');
    const r = p.recipe;
    document.getElementById('bake-preview').innerHTML = `
      ${p.ok ? '' : `<p class="note warn">⚠️ ${t('b_tooEarly', { t: fmtWhen(p.earliestTarget, now) })} <button type="button" class="btn small" data-action="bake-earliest" data-at="${p.earliestTarget}">${t('b_useEarliest', { t: fmtWhen(p.earliestTarget, now) })}</button></p>`}
      ${p.nights ? `<p class="note">🌙 ${t('b_nights', { n: p.nights })}</p>` : ''}
      <section class="panel">
        <div class="panel-head"><h2 class="panel-title">🍞 ${t('b_recipe')}</h2><span class="field-hint">${t('b_perLoaf', { g: 900 })}</span></div>
        <div class="stat-row four">
          <div class="stat"><span class="stat-label">${t('b_flour')}</span><span class="stat-value">${r.flour} g</span></div>
          <div class="stat"><span class="stat-label">${t('b_water')}</span><span class="stat-value">${r.water} g</span></div>
          <div class="stat"><span class="stat-label">${t('b_levain')}</span><span class="stat-value">${r.levain} g</span></div>
          <div class="stat"><span class="stat-label">${t('b_salt')}</span><span class="stat-value">${r.salt} g</span></div>
        </div>
        <p class="field-hint">${t('b_levainBuild')} (${p.levain.ratio}): ${t('sd_amounts', { s: p.levain.starter, f: p.levain.flour, w: p.levain.water })}</p>
      </section>
      <h2>${t('b_steps')}</h2>
      <ol class="panel list step-list">${p.steps.map((s) => `<li class="list-row static${s.parallel ? ' parallel' : ''}">
        <span class="step-time"><b>${fmtTime(s.at)}</b><small>${fmtShortDate(s.at, now)}</small></span>
        <span class="list-main"><span class="list-title">${s.night ? `<span class="pill night-pill">${t('night')}</span> ` : ''}${t(`step_${s.key}`)}</span><span class="list-sub">${s.durMin ? fmtDuration(s.durMin / 60) : ''}${s.folds ? ` · ${s.folds}× stretch & fold` : ''}</span></span>
      </li>`).join('')}</ol>
      <div class="cta-space"></div>`;
    stripEmoji(document.getElementById('bake-preview'));
    form.querySelector('[type=submit]').disabled = !p.ok;
  };
  form.addEventListener('input', update);
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const p = planFromForm(form, jar, Date.now());
    if (!p.ok) return;
    updateJar(jar.id, (j) => ({ ...j, bake: { ...p, startedAt: nowISO() } }), { rerender: false });
    location.hash = '#/bake/run';
  });
  update();
}

// ---- Bakmodus (Z22–Z25) ----
function viewBakeRun(now) {
  const jar = state.jars.find((j) => j.bake);
  if (!jar) { setTimeout(() => { location.hash = '#/bake'; }); return ''; }
  const plan = jar.bake;
  const cur = currentStep(plan, now);
  if (!cur) {
    return `${header(t('b_section'), `#/jar/${jar.id}`)}
      <section class="panel bake-now center">${character('bread', 'proud', { size: 120, avatar: jar.avatar })}
        <h2 class="panel-title">🍞 ${t('bm_finished')}</h2><p>${t('bm_finishedText')}</p>
        <button class="btn primary big" data-action="bm-close" data-id="${jar.id}">${t('bm_close')}</button></section>`;
  }
  const s = cur.step;
  const endAt = s.at + (s.durMin || 0) * 60e3;
  const fold = s.key === 'bulk' && cur.due ? foldState(s, now) : null;
  const clock = !cur.due
    ? `<span class="stat-label">${t('bm_startsIn')}</span>${countdown(s.at)}`
    : s.durMin ? `<span class="stat-label">${t('bm_running')}</span>${countdown(endAt)}` : `<span class="stat-label">${t('bm_now')}</span><span class="countdown">✋</span>`;
  const rest = plan.steps.filter((x, i) => !x.done && i !== cur.index);
  return `${header(t('b_section'), `#/jar/${jar.id}`)}
    <section class="panel bake-now${cur.due ? ' due' : ''}">
      <p class="eyebrow">${cur.due ? t('bm_now') : `${t('bm_next')} · ${fmtWhen(s.at, now)}`}</p>
      <h2 class="bake-title">${s.night ? `<span class="pill night-pill">${t('night')}</span> ` : ''}${t(`step_${s.key}`)}</h2>
      <div class="bake-clock">${clock}</div>
      <p class="bake-do">${stepAmounts(s)}</p>
      ${fold ? `<div class="fold-box">
        <div class="fold-dots" aria-label="${t('bm_folds')} ${fold.done}/${fold.total}">${Array.from({ length: fold.total }, (_, i) => `<span class="${i < fold.done ? 'on' : ''}"></span>`).join('')}</div>
        ${fold.nextAt ? `<span class="field-hint">${fold.due ? t('bm_foldNow') : `${t('bm_nextFold')} ${countdown(fold.nextAt)}`}</span>
        <button class="btn${fold.due ? ' primary' : ''}" data-action="bm-fold" data-id="${jar.id}">${t('bm_fold')}</button>` : ''}
      </div>` : ''}
      <details class="disclosure"><summary>${t('bm_lookFor')}</summary><p>${t(`step_${s.key}_look`)}</p></details>
      <div class="bake-actions">
        <button class="btn primary big" data-action="bm-done" data-id="${jar.id}">✓ ${t('bm_done')}</button>
        <button class="btn big" data-action="bm-plus" data-id="${jar.id}">${t('bm_plus15')}</button>
      </div>
      <button class="btn ghost small" data-action="bm-skip" data-id="${jar.id}">${t('bm_skip')}</button>
    </section>
    ${rest.length ? `<h2>${t('bm_remaining')}</h2><ol class="panel list step-list">${rest.map((x) => `<li class="list-row static${x.parallel ? ' parallel' : ''}">
      <span class="step-time"><b>${fmtTime(x.at)}</b><small>${fmtShortDate(x.at, now)}</small></span>
      <span class="list-main"><span class="list-title">${x.night ? `<span class="pill night-pill">${t('night')}</span> ` : ''}${t(`step_${x.key}`)}</span><span class="list-sub">${x.durMin ? fmtDuration(x.durMin / 60) : ''}</span></span></li>`).join('')}</ol>` : ''}
    <p class="center"><button class="btn danger small" data-action="bm-cancel" data-id="${jar.id}">${t('b_cancel')}</button></p>`;
}

function bakeAction(action, jar) {
  const now = Date.now();
  const plan = jar.bake;
  const cur = plan && currentStep(plan, now);
  switch (action) {
    case 'bm-done': if (cur) updateJar(jar.id, (j) => ({ ...j, bake: completeStep(j.bake, cur.index, now) })); break;
    case 'bm-skip': if (cur) updateJar(jar.id, (j) => ({ ...j, bake: completeStep(j.bake, cur.index, now) })); break;
    case 'bm-plus': if (cur) updateJar(jar.id, (j) => ({ ...j, bake: extendStep(j.bake, cur.index, 15) })); break;
    case 'bm-fold':
      if (cur) updateJar(jar.id, (j) => ({ ...j, bake: { ...j.bake, steps: j.bake.steps.map((x, i) => (i === cur.index ? { ...x, foldsDone: (x.foldsDone || 0) + 1, lastFoldAt: now } : x)) } }));
      break;
    case 'bm-close':
      updateJar(jar.id, (j) => ({ ...j, bake: null, log: [...j.log, { id: uid('e'), at: nowISO(), kind: 'event', event: 'baked' }] }), { rerender: false });
      location.hash = `#/jar/${jar.id}`;
      break;
    case 'bm-cancel':
      openModal(`${modalHead('⏹️', t('b_cancelConfirm'))}<p>${t('b_cancelText')}</p><div class="modal-actions two">${cancelBtn()}<button class="btn primary danger-fill" value="ok">${t('b_cancel')}</button></div>`,
        () => { updateJar(jar.id, (j) => ({ ...j, bake: null }), { rerender: false }); location.hash = `#/jar/${jar.id}`; });
      break;
    default: return false;
  }
  return true;
}

// Aftellers elke seconde bijwerken; als er een op 0 komt, het scherm verversen.
setInterval(() => {
  let expired = false;
  document.querySelectorAll('[data-countdown]').forEach((el) => {
    const left = Number(el.dataset.countdown) - Date.now();
    el.textContent = fmtCountdown(left);
    if (left <= 0 && !el.dataset.fired) { el.dataset.fired = '1'; expired = true; }
  });
  if (expired && !modal.open && !isFormView()) render();
}, 1000);

// Z40: één starter.
function viewHaveStarter(jar) {
  return `${header(t('newTitle'), '#/new')}
    <section class="panel center">
      ${jarChar(jar, Date.now(), 120)}
      <h2 class="panel-title">${t('sd_haveStarter', { name: esc(jar.name) })}</h2>
      <p class="field-hint">${t('sd_haveStarterText')}</p>
      <a class="btn primary big" href="#/jar/${jar.id}">${t('sd_openStarter', { name: esc(jar.name) })}</a>
      <a class="btn ghost" href="#/new/sourdough?force=1">${t('sd_restart')}</a>
      <p class="field-hint">${t('sd_restartText')}</p>
    </section>`;
}

// ---------- Dialogen ----------

function openModal(html, onSubmit) {
  modal.innerHTML = `<form method="dialog" class="modal-body">${html}</form>`;
  stripEmoji(modal);
  const form = modal.querySelector('form');
  form.addEventListener('submit', async (e) => {
    const submitter = e.submitter;
    if (submitter?.value === 'cancel') return;
    e.preventDefault();
    const keep = await onSubmit?.(form, submitter?.value);
    if (keep !== true) modal.close();
  });
  modal.showModal();
}

const ratingInput = (name, val = 0) => `<div class="stars" role="radiogroup">${[1, 2, 3, 4, 5].map((n) => `<label><input type="radio" name="${name}" value="${n}"${n === val ? ' checked' : ''}><span aria-hidden="true">★</span><span class="sr">${n}</span></label>`).join('')}</div>`;
const OBS = ['bubbles', 'sourSmell', 'cloudy', 'kahm', 'mold', 'offSmell', 'soft'];
const obsInputs = () => `<fieldset class="obs-chips"><legend class="field-label">${t('obsTitle')}</legend><div class="filters wrap">${OBS.map((k) => `<label class="chip toggle${['mold', 'offSmell'].includes(k) ? ' danger' : ''}"><input type="checkbox" name="obs_${k}">${t(`obs_${k}`)}</label>`).join('')}</div></fieldset>`;
const cancelBtn = () => `<button class="btn ghost" value="cancel" formnovalidate>${t('cancel')}</button>`;
const noteField = (rows = 2) => field(t('note'), `<textarea name="text" rows="${rows}" placeholder="${getLang() === 'nl' ? 'Wat valt je op?' : 'What do you notice?'}"></textarea>`);
const photoField = () => `<label class="photo-drop small"><input type="file" name="photo" accept="image/*" capture="environment"><span>📷 ${t('addPhoto')}</span></label>`;
const modalHead = (icon, title, sub = '') => `<header class="modal-head"><span class="modal-icon" aria-hidden="true">${icon}</span><div><h2>${title}</h2>${sub ? `<p class="field-hint">${sub}</p>` : ''}</div><button class="icon-btn" value="cancel" formnovalidate aria-label="${t('close')}">✕</button></header>`;

async function entryFromForm(form, kind) {
  const f = form.elements;
  const obs = {};
  for (const k of OBS) if (f[`obs_${k}`]?.checked) obs[k] = true;
  return {
    id: uid('e'),
    at: nowISO(),
    kind,
    text: f.text?.value.trim() || '',
    taste: f.taste ? Number([...f.taste].find((r) => r.checked)?.value || 0) || null : undefined,
    obs: Object.keys(obs).length ? obs : undefined,
    photo: f.photo?.files[0] ? await readPhoto(f.photo.files[0]) : undefined,
  };
}

function maybeSafetyAlert(entry) {
  if (entry.obs && (entry.obs.mold || entry.obs.offSmell)) {
    openModal(`${modalHead('⚠️', t('safetyTitle'))}<p class="note warn">${t('moldAlert')}</p><p>${t('moldDesc')}</p>
      <div class="modal-actions"><a class="btn primary big" href="#/safety" onclick="this.closest('dialog').close()">${t('openChecker')}</a><button class="btn ghost">${t('close')}</button></div>`);
  }
}

function dialogTaste(jar) {
  openModal(`${modalHead('🥄', t('tasteText'), esc(jar.name))}
    <div class="center">${ratingInput('taste')}</div>
    ${noteField()}
    ${obsInputs()}
    ${photoField()}
    <p class="field-label">${t('tasteDecision')}</p>
    <div class="modal-actions two"><button class="btn big" value="keep">⏳ ${t('keepGoing')}</button><button class="btn primary big" value="harvest">${jar.blend ? t('doBlend') : `🧺 ${t('harvestNow')}`}</button></div>`,
  async (form, decision) => {
    const entry = await entryFromForm(form, 'taste');
    entry.decision = decision;
    updateJar(jar.id, (j) => ({ ...j, log: [...j.log, entry] }));
    if (decision === 'harvest' && !(entry.obs?.mold || entry.obs?.offSmell)) setTimeout(() => (jar.blend ? dialogBlend : dialogHarvest)(jarById(jar.id), entry.taste), 0);
    else setTimeout(() => maybeSafetyAlert(entry), 0);
  });
}

function dialogLog(jar, kind) {
  openModal(`${modalHead(kind === 'obs' ? '👀' : '📝', t(kind === 'obs' ? 'addObs' : 'addNote'), esc(jar.name))}
    ${kind === 'obs' ? obsInputs() : ''}
    ${noteField(3)}
    ${photoField()}
    <div class="modal-actions"><button class="btn primary big" value="ok">${t('save')}</button></div>`,
  async (form) => {
    const entry = await entryFromForm(form, kind);
    if (!entry.text && !entry.obs && !entry.photo) return;
    updateJar(jar.id, (j) => ({ ...j, log: [...j.log, entry] }));
    setTimeout(() => maybeSafetyAlert(entry), 0);
  });
}

// Sauzen: pureren met een checklist per recept, daarna bottelen (= oogsten).
const DEFAULT_BLEND = ['drain', 'blend', 'strain', 'bottle'];
function blendSteps(jar) {
  const steps = jarTpl(jar).blend || DEFAULT_BLEND;
  const solids = jar.vegG || Math.round((jar.volumeL || 1) * 600);
  const r5 = (x) => Math.max(5, Math.round(x / 5) * 5);
  const g = `${r5(solids * 0.1)}–${r5(solids * 0.2)}`;
  return steps.map((x) => (typeof x === 'string' ? t(`bl_${x}`, { g }) : tl(x)));
}

function dialogBlend(jar, rating = null) {
  const steps = blendSteps(jar);
  openModal(`${modalHead('', `${t('blendTitle')}: ${esc(jar.name)}`, t('blendText'))}
    <p class="field-label">${t('blendSteps')}</p>
    <ol class="blend-steps">${steps.map((x, i) => `<li><label class="blend-step"><input type="checkbox" name="step" value="${i}"><span class="num">${String(i + 1).padStart(2, '0')}</span><span class="blend-text">${esc(x)}</span></label></li>`).join('')}</ol>
    ${noteField()}
    ${photoField()}
    <div class="modal-actions"><button class="btn primary big" value="ok">${t('toBottle')} →</button></div>`,
  async (form) => {
    const open = [...form.querySelectorAll('input[name=step]')].filter((x) => !x.checked).length;
    if (open && !confirm(t('blendNotDone', { n: open }))) return true;
    const e = await entryFromForm(form, 'event');
    const entry = { id: e.id, at: e.at, kind: 'event', event: 'blend', text: e.text, photo: e.photo };
    updateJar(jar.id, (j) => ({ ...j, log: [...j.log, entry] }), { rerender: false });
    setTimeout(() => dialogHarvest(jarById(jar.id), rating), 0);
  });
}

// Tweede fase met een smaak naar keuze (bijv. kombucha F1 → F2 blauwe bes & hibiscus).
function phaseOptions(jar) {
  const own = tplById(jar.templateId)?.nextPhases;
  if (!own) return (jar.nextPhase ? [jar.nextPhase] : []).map(tplById).filter(Boolean);
  return [...own.map(tplById), ...(state.flavors || []).filter((f) => !f.hidden).map(flavorTemplate)].filter(Boolean);
}

function dialogPhase(jar) {
  const opts = phaseOptions(jar);
  const flavorName = (o) => tl(o.name).replace(/^Kombucha F2: (.)/, (_, c) => c.toUpperCase());
  const opt = (o, i) => `<label class="flavor">
      <input type="radio" name="flavor" value="${o.id}"${i === 0 ? ' checked' : ''}>
      <span class="flavor-char">${character(o.species, 'happy', { size: 64, avatar: o.avatar })}</span>
      <span class="flavor-main"><span class="flavor-name">${esc(flavorName(o))}</span>
        <span class="flavor-meta">${o.ownFlavor ? `${t('flavorOwnTag')} · ` : ''}${rhythmShort(o)} · <span class="nowrap">${fmtRange(o.minH, o.maxH)}</span></span></span>
      ${o.ownFlavor ? `<button type="button" class="icon-btn small flavor-del" data-flavor-del="${o.id}" aria-label="${t('flavorDelete')}">✕</button>` : ''}
    </label>`;
  openModal(`${modalHead('', t('flavorTitle'), t('flavorText', { name: esc(jar.name) }))}
    <div class="flavor-list" role="radiogroup">${opts.map(opt).join('')}
      <label class="flavor new">
        <input type="radio" name="flavor" value="new"${opts.length ? '' : ' checked'}>
        <span class="flavor-char plus" aria-hidden="true">+</span>
        <span class="flavor-main"><span class="flavor-name">${t('flavorNew')}</span><span class="flavor-meta">${t('flavorNewSub')}</span></span>
      </label>
    </div>
    <p class="field-hint" id="flavor-info">${opts[0] ? esc(tl(opts[0].info)) : ''}</p>
    <div class="flavor-form" id="flavor-form" hidden>
      ${field(t('flavorName'), `<input name="fname" maxlength="40" placeholder="${t('flavorNamePh')}">`)}
      ${field(t('flavorRecipe'), `<textarea name="frecipe" rows="3" placeholder="${t('flavorRecipePh')}"></textarea>`)}
      <div class="field-grid">
        ${field(t('flavorBurp'), `<select name="fburp"><option value="24" selected>${t('everyDay')}</option><option value="12">${t('everyNHours', { n: 12 })}</option></select>`)}
        ${field(t('flavorDays'), `<span class="range-in"><input type="number" name="fmin" min="1" max="14" value="2" inputmode="numeric"> – <input type="number" name="fmax" min="1" max="21" value="4" inputmode="numeric"></span>`)}
      </div>
    </div>
    <div class="modal-actions"><button class="btn primary big" value="ok">${t('startF2')}</button></div>`,
  (form) => {
    const f = form.elements;
    let next;
    if (f.flavor.value === 'new') {
      const name = f.fname.value.trim();
      if (!name) { f.fname.focus(); f.fname.setAttribute('aria-invalid', 'true'); return true; }
      const minD = Math.max(1, Number(f.fmin.value) || 2);
      const flavor = { id: uid('flv'), name, recipe: f.frecipe.value.trim(), burpH: Number(f.fburp.value) || 24, minD, maxD: Math.max(minD, Number(f.fmax.value) || 4), createdAt: nowISO() };
      commit((s) => { s.flavors = [...(s.flavors || []), flavor]; }, { rerender: false });
      next = tplById(flavor.id);
    } else next = tplById(f.flavor.value);
    if (!next) return;
    updateJar(jar.id, (j) => startNextPhase(j, next));
    toast(t('ev_phase'));
  });
  const info = document.getElementById('flavor-info');
  const formBox = document.getElementById('flavor-form');
  const sync = () => {
    const v = modal.querySelector('input[name=flavor]:checked')?.value;
    formBox.hidden = v !== 'new';
    info.hidden = v === 'new';
    if (v && v !== 'new') info.textContent = tl(tplById(v).info) || t('flavorNoRecipe');
  };
  modal.querySelectorAll('input[name=flavor]').forEach((r) => r.addEventListener('change', sync));
  modal.querySelectorAll('[data-flavor-del]').forEach((b) => b.addEventListener('click', (e) => {
    e.preventDefault();
    const id = b.dataset.flavorDel;
    // Verbergen, niet wissen: potjes met deze smaak blijven hun recept houden.
    commit((s) => { s.flavors = s.flavors.map((x) => (x.id === id ? { ...x, hidden: true } : x)); }, { rerender: false });
    dialogPhase(jar);
  }));
  sync();
}

function dialogHarvest(jar, rating = null) {
  const bb = Date.now() + jar.fridgeDays * DAY;
  openModal(`${modalHead('🧺', `${t(jar.blend ? 'bottleTitle' : 'harvestTitle')}: ${esc(jar.name)}`, t(jar.blend ? 'bottleText' : 'harvestText'))}
    <div class="create-hero">${character(jar.species, 'retired', { size: 110, avatar: jar.avatar })}</div>
    <div class="stat-row two">
      <div class="stat"><span class="stat-label">${t('duration')}</span><span class="stat-value">${fmtDuration((Date.now() - Date.parse(jar.startedAt)) / HOUR)}</span></div>
      <div class="stat"><span class="stat-label">❄️ ${getLang() === 'nl' ? 'Houdbaar tot' : 'Keeps until'}</span><span class="stat-value">${fmtShortDate(bb)}</span></div>
    </div>
    <p class="field-label center">${t('rating')}</p>
    <div class="center">${ratingInput('rating', rating || 0)}</div>
    <div class="modal-actions"><button class="btn primary big" value="ok">❄️ ${t(jar.blend ? 'confirmBottle' : 'confirmHarvest')}</button></div>`,
  (form) => {
    const r = Number([...form.elements.rating].find((x) => x.checked)?.value || 0) || null;
    const before = fermidex(state.jars);
    updateJar(jar.id, (j) => harvest(j, Date.now(), r), { rerender: false });
    pendingUnlock = unlockTarget(jarById(jar.id), before, r);
    if (route().parts[0] === 'dex') render(); else location.hash = '#/dex';
  });
}

// ---------- Vrijspelen: oogsten → koelkast → Fermidex ----------

let pendingUnlock = null;
const nl = () => getLang() === 'nl';

function unlockTarget(jar, before, rating) {
  if (jar.recipe) {
    const n = state.jars.filter((j) => j.recipe && j.harvestedAt).length;
    return { key: `own:${jar.id}`, isNew: true, name: jar.name, origin: jar.recipe.items.map((i) => tl(i.name)).join(' + '), species: 'custom', avatar: jar.avatar,
      no: `${String(n).padStart(2, '0')} / ${t('dexOwn')}`, rating, jar };
  }
  const after = fermidex(state.jars);
  const ids = [jar.templateId, ...(jar.history || []).map((h) => h.templateId)];
  const fresh = ids.find((id) => after.has(id) && !before.has(id) && TEMPLATES.some((x) => x.id === id));
  const tpl = TEMPLATES.find((x) => x.id === (fresh || jar.templateId));
  if (!tpl) return { key: null, isNew: false, jar };
  return { key: `tpl:${tpl.id}`, isNew: !!fresh, name: tl(tpl.name), origin: tl(tpl.origin), species: tpl.species, avatar: tpl.avatar || null,
    no: `${String(TEMPLATES.indexOf(tpl) + 1).padStart(3, '0')} / ${nl() ? 'Nieuw in je Fermidex' : 'New in your Fermidex'}`, rating, jar };
}

// Opnieuw afspelen vanuit de Fermidex, met de laatste oogst van die soort.
function replayUnlock(key) {
  const [kind, id] = key.split(':');
  const jar = kind === 'own' ? jarById(id) : state.jars
    .filter((j) => j.harvestedAt && (j.templateId === id || (j.history || []).some((x) => x.templateId === id)))
    .sort((a, b) => Date.parse(b.harvestedAt) - Date.parse(a.harvestedAt))[0];
  if (!jar) return;
  if (kind === 'own') {
    playUnlock({ key, name: jar.name, origin: jar.recipe.items.map((i) => tl(i.name)).join(' + '), species: 'custom', avatar: jar.avatar,
      no: t('dexOwn'), rating: jar.rating, jar, replay: true, infoHref: `#/jar/${jar.id}` });
    return;
  }
  const tpl = TEMPLATES.find((x) => x.id === id);
  playUnlock({ key, name: tl(tpl.name), origin: tl(tpl.origin), species: tpl.species, avatar: tpl.avatar || null,
    no: `${String(TEMPLATES.indexOf(tpl) + 1).padStart(3, '0')} / Fermidex`, rating: jar.rating, jar, replay: true, infoHref: `#/template/${id}` });
}

function runPendingUnlock() {
  const u = pendingUnlock;
  const tile = u.key && main.querySelector(`[data-dex="${u.key}"]`);
  // Wacht tot de router klaar is met naar boven scrollen.
  if (!u.isNew) {
    pendingUnlock = null;
    setTimeout(() => { if (tile) { tile.scrollIntoView({ block: 'center', behavior: 'smooth' }); tile.classList.add('just-unlocked'); } }, 60);
    toast(nl() ? `${u.jar.name} staat in de koelkast. Weer eentje voor de verzameling!` : `${u.jar.name} is in the fridge. Another one for the collection!`);
    return;
  }
  setTimeout(() => tile?.scrollIntoView({ block: 'center', behavior: 'smooth' }), 60);
  setTimeout(() => playUnlock(u), 900);
}

function playUnlock(u) {
  const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  const el = document.createElement('div');
  el.className = 'unlock';
  el.setAttribute('role', 'dialog');
  el.setAttribute('aria-modal', 'true');
  el.setAttribute('aria-label', nl() ? 'Vrijgespeeld' : 'Unlocked');
  const rnd = (a, b) => a + Math.random() * (b - a);
  const inParts = reduced ? '' : Array.from({ length: 26 }, () => `<i class="unlock-p in" style="--a:${Math.round(rnd(0, 360))}deg;--r:${Math.round(rnd(150, 270))}px;--d:${rnd(0.7, 1.3).toFixed(2)}s;--delay:${rnd(0.2, 1.6).toFixed(2)}s"></i>`).join('');
  const stars = [[8, 18], [86, 12], [4, 70], [92, 62], [22, 92], [78, 90]].map(([x, y], i) => `<span class="unlock-star" style="left:${x}%;top:${y}%;--delay:${(i * 0.27).toFixed(2)}s" aria-hidden="true">✦</span>`).join('');
  const jar = u.jar;
  const dur = jar.harvestedAt && jar.startedAt ? fmtDuration((Date.parse(jar.harvestedAt) - Date.parse(jar.startedAt)) / HOUR) : '';
  el.innerHTML = `<button class="unlock-skip" type="button">${nl() ? 'Overslaan' : 'Skip'}</button>
    <div class="unlock-flash"></div>
    <div class="unlock-stage">
      <div class="unlock-kicker" aria-live="polite">${nl() ? 'Er gebeurt iets' : 'Something is happening'}</div>
      <div class="unlock-orb">
        <div class="unlock-rays"></div><div class="unlock-tile"></div><div class="unlock-halo"></div>${inParts}${stars}
        <div class="unlock-char">${character(u.species, 'proud', { size: 170, avatar: u.avatar, label: u.name })}</div>
      </div>
      <div class="unlock-card">
        <div class="unlock-no">${esc(u.no)}</div>
        <div class="unlock-name">${esc(u.name)}.</div>
        <div class="unlock-origin">${esc(u.origin)}</div>
        ${u.rating ? `<div class="unlock-stars" aria-label="${u.rating}/5">${'★'.repeat(u.rating)}${'☆'.repeat(5 - u.rating)}</div>` : ''}
        <div class="unlock-meta">${dur ? `<div><span>${t('duration')}</span><b>${dur}</b></div>` : ''}<div><span>${nl() ? 'Bewaard' : 'Stored'}</span><b>${nl() ? 'Koelkast' : 'Fridge'}</b></div></div>
        <button class="unlock-btn" type="button">${nl() ? 'Ga verder' : 'Continue'}</button>
        ${u.infoHref ? `<a class="unlock-info" href="${u.infoHref}">${nl() ? 'Meer over dit ferment' : 'More about this ferment'}</a>` : ''}
      </div>
    </div>`;
  document.body.appendChild(el);
  document.body.style.overflow = 'hidden';
  const kicker = el.querySelector('.unlock-kicker');
  const timers = [];
  let revealed = false;

  const reveal = () => {
    if (revealed) return;
    revealed = true;
    timers.forEach(clearTimeout);
    if (!reduced) el.querySelector('.unlock-flash').classList.add('go');
    const swap = () => {
      el.classList.remove('phase-charge');
      el.classList.add('phase-reveal');
      kicker.textContent = nl() ? 'Vrijgespeeld' : 'Unlocked';
      el.querySelectorAll('.unlock-p.in').forEach((p) => p.remove());
      if (!reduced) {
        const orb = el.querySelector('.unlock-orb');
        const colors = ['#D6B25A', '#7FB49F', '#EDEBE6', '#E58A6E', '#9C9A91', '#ffffff'];
        for (let i = 0; i < 46; i++) {
          const p = document.createElement('i');
          p.className = 'unlock-p burst';
          p.style.cssText = `--a:${Math.round(rnd(0, 360))}deg;--r:${Math.round(rnd(120, 290))}px;--s:${Math.round(rnd(5, 12))}px;--c:${colors[i % colors.length]};--br:${i % 3 ? '2px' : '50%'};--delay:${rnd(0, 0.15).toFixed(2)}s`;
          orb.appendChild(p);
        }
      }
      // Op het hoogtepunt van de flits: nu is hij ook in de Fermidex echt vrijgespeeld.
      if (pendingUnlock) {
        pendingUnlock = null;
        const y = window.scrollY;
        render();
        window.scrollTo(0, y);
      }
      el.querySelector('.unlock-btn').focus({ preventScroll: true });
    };
    if (reduced) swap(); else setTimeout(swap, 130);
  };

  const done = () => { el.remove(); document.body.style.overflow = ''; };
  const close = () => {
    reveal();
    el.classList.add('out');
    setTimeout(() => {
      done();
      const tile = main.querySelector(`[data-dex="${u.key}"]`);
      if (!tile) return;
      tile.scrollIntoView({ block: 'center', behavior: reduced ? 'auto' : 'smooth' });
      tile.classList.remove('just-unlocked');
      void tile.offsetWidth;
      tile.classList.add('just-unlocked');
      if (!u.replay) tile.insertAdjacentHTML('beforeend', `<b class="dex-new-dot">${nl() ? 'NIEUW' : 'NEW'}</b>`);
    }, 450);
  };

  el.querySelector('.unlock-btn').addEventListener('click', close);
  el.querySelector('.unlock-skip').addEventListener('click', reveal);
  el.querySelector('.unlock-info')?.addEventListener('click', done);
  el.addEventListener('keydown', (e) => { if (e.key === 'Escape') close(); });
  requestAnimationFrame(() => el.classList.add('on'));
  if (reduced) { timers.push(setTimeout(reveal, 300)); return; }
  timers.push(setTimeout(() => el.classList.add('phase-charge'), 450));
  timers.push(setTimeout(reveal, 450 + 2200));
  navigator.vibrate?.([30, 60, 30, 60, 120]);
}

function dialogEdit(jar) {
  const short = jar.maxH < 48;
  const unit = short ? 1 : 24;
  const u = short ? t('hours') : t('days');
  openModal(`${modalHead('✏️', esc(jar.name))}
    ${field(t('fName'), `<input name="name" value="${esc(jar.name)}" required maxlength="40">`)}
    <div class="field-grid">
      ${field(t('fStart'), `<input type="datetime-local" name="startedAt" value="${toLocalInput(Date.parse(jar.startedAt))}">`)}
      ${field(t('planTemp'), `<input type="number" name="ambientTemp" step="0.5" min="5" max="40" value="${jar.ambientTemp ?? 20}" inputmode="decimal">`, '°C')}
      ${field(t(short ? 'fMinHours' : 'fMinDays'), `<input type="number" name="min" min="1" value="${Math.round(jar.minH / unit)}" inputmode="numeric">`, u)}
      ${field(t(short ? 'fMaxHours' : 'fMaxDays'), `<input type="number" name="max" min="1" value="${Math.round(jar.maxH / unit)}" inputmode="numeric">`, u)}
      ${jar.starter ? `${field(t('feedCounterEvery'), `<input type="number" name="feedCounterH" min="4" step="1" value="${jar.feedCounterH || 24}" inputmode="numeric">`, t('hours'))}
      ${field(t('feedFridgeEvery'), `<input type="number" name="feedFridgeD" min="1" step="1" value="${Math.round((jar.feedFridgeH || 168) / 24)}" inputmode="numeric">`, t('days'))}` : ''}
    </div>
    <div class="modal-actions"><button class="btn primary big" value="ok">${t('save')}</button></div>`,
  (form) => {
    const f = form.elements;
    const minH = Number(f.min.value) * unit;
    updateJar(jar.id, (j) => ({
      ...j,
      name: f.name.value.trim() || j.name,
      startedAt: f.startedAt.value ? new Date(f.startedAt.value).toISOString() : j.startedAt,
      minH,
      maxH: Math.max(minH, Number(f.max.value) * unit),
      ambientTemp: f.ambientTemp.value === '' ? null : Number(f.ambientTemp.value),
      ...(j.starter ? { feedCounterH: Math.max(4, Number(f.feedCounterH.value) || 24), feedFridgeH: Math.max(1, Number(f.feedFridgeD.value) || 7) * 24 } : {}),
    }));
  });
}

function dialogSaveTemplate(jar) {
  const base = jarTpl(jar);
  openModal(`${modalHead('💾', t('saveTemplate'))}
    ${field(t('templateName'), `<input name="name" required maxlength="40" value="${esc(`${jar.name} (${tl(base.name)})`)}">`)}
    <div class="modal-actions"><button class="btn primary big" value="ok">${t('save')}</button></div>`,
  (form) => {
    const tpl = templateFromJar(jar, base.custom ? tplById(base.baseId) || base : base, form.elements.name.value.trim());
    commit((s) => { s.customTemplates.push(tpl); });
    toast(`💾 ${t('saved')}`);
  });
}

function dialogWelcome() {
  openModal(`<div class="center">${character('sauerkraut', 'happy', { size: 90 })}${character('secondferment', 'curious', { size: 90 })}${character('miso', 'proud', { size: 90 })}</div>
    <h2 class="center">${t('welcomeTitle')}</h2><p class="center">${t('welcomeText')}</p>
    <p class="note warn">${t('disclaimer')}</p>
    <div class="modal-actions"><button class="btn primary big" value="ok">${t('welcomeOk')}</button></div>`,
  () => commit((s) => { s.seenWelcome = true; }, { rerender: false }));
}

// ---------- Acties ----------

// Vergeten te loggen: een burp met een eigen tijdstip toevoegen.
function quickTimes(now = Date.now()) {
  const at = (h, m = 0, dayOffset = 0) => { const d = new Date(now); d.setDate(d.getDate() + dayOffset); d.setHours(h, m, 0, 0); return d.getTime(); };
  const out = [[t('ago1h'), now - HOUR], [t('ago3h'), now - 3 * HOUR]];
  if (at(8) < now - HOUR) out.push([t('thisMorning'), at(8)]);
  out.push([t('lastNight'), at(22, 0, -1)]);
  return out;
}

function burpTimeDialog(jar, { title, sub, value, onSave, onRemove }) {
  const now = Date.now();
  openModal(`${modalHead('', title, sub)}
    <div class="filters wrap quick-times">${quickTimes(now).map(([label, ms]) => `<button type="button" class="chip" data-quick="${toLocalInput(ms)}">${label}</button>`).join('')}</div>
    ${field(t('whenField'), `<input type="datetime-local" name="at" value="${toLocalInput(value)}" max="${toLocalInput(now)}" required>`)}
    <p class="note warn" id="burp-err" hidden></p>
    <div class="modal-actions${onRemove ? ' two' : ''}">${onRemove ? `<button class="btn big danger-ghost" value="remove">${t('remove')}</button>` : ''}<button class="btn primary big" value="ok">${t('save')}</button></div>`,
  (form, v) => {
    if (v === 'remove') { onRemove(); return; }
    const at = new Date(form.elements.at.value).getTime();
    const err = Number.isNaN(at) ? 'future' : burpCheck(jar, at);
    if (err) { const el = document.getElementById('burp-err'); el.textContent = t(err === 'future' ? 'errFuture' : 'errBeforeStart'); el.hidden = false; return true; }
    onSave(at);
  });
  modal.querySelectorAll('[data-quick]').forEach((b) => b.addEventListener('click', () => {
    modal.querySelector('input[name=at]').value = b.dataset.quick;
    modal.querySelectorAll('[data-quick]').forEach((x) => x.classList.toggle('on', x === b));
  }));
}

function dialogBurpPast(jar) {
  burpTimeDialog(jar, {
    title: t('pastTitle'), sub: `${esc(jar.name)} · ${verb(jar.action)}`, value: Date.now() - HOUR,
    onSave: (at) => { updateJar(jar.id, (j) => addBurp(j, at)); toast(t('pastAdded', { verb: verb(jar.action), when: fmtWhen(at) })); },
  });
}

function dialogBurpEdit(jar, iso) {
  burpTimeDialog(jar, {
    title: t('editBurpTitle'), sub: `${esc(jar.name)} · ${verb(jar.action)}`, value: Date.parse(iso),
    onSave: (at) => { updateJar(jar.id, (j) => moveBurp(j, iso, at)); toast(t('burpMoved', { when: fmtWhen(at) })); },
    onRemove: () => { updateJar(jar.id, (j) => removeBurp(j, iso)); toast(t('burpRemoved'), () => updateJar(jar.id, (j) => addBurp(j, Date.parse(iso)))); },
  });
}

function doBurp(id) {
  const jar = jarById(id);
  if (!jar) return;
  const at = nowISO();
  updateJar(id, (j) => ({ ...j, burps: [...j.burps, at] }));
  toast(jar.action === 'burp' ? `💨 ${t('burped', { name: jar.name })}` : `${careIcon(jar.action)} ${jar.name}: ${verb(jar.action)}`, () => updateJar(id, (j) => ({ ...j, burps: j.burps.filter((b) => b !== at) })));
}

let toastTimer;
function toast(msg, undo) {
  toastEl.innerHTML = `<span>${esc(msg)}</span>${undo ? `<button class="btn small" type="button">${t('undo')}</button>` : ''}`;
  stripEmoji(toastEl);
  toastEl.classList.add('show');
  if (undo) toastEl.querySelector('button').onclick = () => { undo(); toastEl.classList.remove('show'); };
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toastEl.classList.remove('show'), 5000);
}

function download(name, content, type) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([content], { type }));
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

// Downloaden kan in sommige omgevingen geblokkeerd zijn; daarom ook altijd kopiëren.
function dialogExport(name, content, type) {
  openModal(`${modalHead('📄', esc(name))}
    <textarea id="export-text" rows="8" readonly>${esc(content)}</textarea>
    <div class="modal-actions two">
      <button class="btn big" type="button" data-action="copy-export">📋 ${getLang() === 'nl' ? 'Kopiëren' : 'Copy'}</button>
      <button class="btn primary big" value="download">⬇️ Download</button>
    </div>`,
  () => download(name, content, type));
}

function readPhoto(file, max = 640) {
  return new Promise((resolve) => {
    const img = new Image();
    const url = URL.createObjectURL(file);
    img.onload = () => {
      const scale = Math.min(1, max / Math.max(img.width, img.height));
      const c = document.createElement('canvas');
      c.width = Math.round(img.width * scale);
      c.height = Math.round(img.height * scale);
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
      URL.revokeObjectURL(url);
      resolve(c.toDataURL('image/jpeg', 0.7));
    };
    img.onerror = () => resolve(null);
    img.src = url;
  });
}

function demoJars(now = Date.now()) {
  const T = Object.fromEntries(TEMPLATES.map((x) => [x.id, x]));
  const iso = (ms) => new Date(ms).toISOString();
  const mk = (id, name, startAgoH, extra = {}) => ({ ...jarFromTemplate(T[id], { name, startedAt: now - startAgoH * HOUR, vegG: 1000, waterG: 0 }, now), ...extra });
  const kraut = mk('sauerkraut', 'Klaas Kool', 76, { burps: [iso(now - 52 * HOUR), iso(now - 27 * HOUR)] });
  const kimchi = mk('kimchi', 'Kim Chi', 40, { burps: [iso(now - 28 * HOUR)] });
  const f2 = mk('secondferment', 'Plop', 30, { burps: [iso(now - 15 * HOUR)] });
  const kombucha = mk('kombucha', 'Scoby Doo', 9 * 24);
  const miso = mk('miso', 'Sensei Soja', 300 * 24, { burps: [iso(now - 10 * DAY)], saltPct: 12 });
  const sauce = mk('hotsauce', 'Pepe Pikant', 20, {});
  const lemons = mk('lemons', 'Zonnetje', 5 * 24, { burps: [iso(now - 40 * HOUR)] });
  const curtido = mk('curtido', 'Don Curtido', 4 * 24, { burps: [iso(now - 80 * HOUR), iso(now - 55 * HOUR), iso(now - 30 * HOUR), iso(now - 6 * HOUR)] });
  const old1 = harvest(mk('sauerkraut', 'Kapitein Kraut', 40 * 24, { ambientTemp: 18 }), now - 12 * DAY, 5);
  old1.log.unshift({ id: 'd1', at: iso(now - 14 * DAY), kind: 'taste', taste: 5, text: getLang() === 'nl' ? 'Knapperig en fris zuur, perfect.' : 'Crunchy and fresh, perfect.' });
  const old2 = harvest(mk('kimchi', 'Gochu Guus', 9 * 24, { ambientTemp: 23 }), now - 5 * DAY, 3);
  const items = [makeItem('redcabbage', 800), makeItem('apple', 150)];
  const spices = [SPICES.find((x) => x.id === 'juniper'), SPICES.find((x) => x.id === 'cinnamon')];
  const plan = { ...deriveRecipe(items) };
  const own = jarFromTemplate(recipeTemplate({ items, spices, plan, avatar: makeAvatar(items, spices, 3), name: 'Baron Rode' }), { name: 'Baron Rode', startedAt: now - 2 * DAY, saltPct: plan.saltPct, vegG: 950, waterG: 0 }, now);
  own.burps = [iso(now - 26 * HOUR), iso(now - 3 * HOUR)];
  return [kraut, kimchi, f2, kombucha, miso, sauce, lemons, curtido, own, old1, old2].map((j) => ({ ...j, demo: true }));
}

// Installeren als app (Android/Chrome/Edge geven een eigen prompt; iOS via Delen).
let installPrompt = null;
let swReady = false;
const isStandalone = () => window.matchMedia?.('(display-mode: standalone)').matches || navigator.standalone === true;
window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); installPrompt = e; if (route().parts[0] === 'more') render(); });
window.addEventListener('appinstalled', () => { installPrompt = null; render(); });

// Event-delegatie voor alle knoppen met data-action.
document.addEventListener('click', async (e) => {
  const el = e.target.closest('[data-action]');
  if (!el || el.tagName === 'INPUT') return;
  const { action, id } = el.dataset;
  const jar = id ? jarById(id) : null;
  if (draft && route().parts[0] === 'custom' && customAction(action, el)) return;
  if (action?.startsWith('bm-') && jar && bakeAction(action, jar)) return;
  if (action === 'sd-feed' && jar) { dialogFeed(jar); return; }
  if (action === 'cam-open') { openCamera(); return; }
  if (action === 'cam-capture') { capturePhoto(); return; }
  if (action === 'bake-earliest') {
    const form = document.getElementById('bake-form');
    form.elements.target.value = toLocalInput(Number(el.dataset.at));
    form.dispatchEvent(new Event('input'));
    return;
  }
  if (action === 'cal-add' && jar) {
    const m = calMoments(jar).find((x) => x.kind === el.dataset.kind);
    if (!m) return;
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
    window.open(googleCalUrl({ ...calEvent(jar, m), tz }), '_blank', 'noopener');
    updateJar(jar.id, (j) => ({ ...j, cal: { ...(j.cal || {}), [m.kind]: m.at } }));
    return;
  }
  if (action === 'cal-ics' && jar) {
    const ms = calMoments(jar);
    download(`fermi-${jar.name.replace(/[^\p{L}\p{N}]+/gu, '-').toLowerCase()}.ics`, icsFile(ms.map((m) => calEvent(jar, m))), 'text/calendar');
    updateJar(jar.id, (j) => ({ ...j, cal: { ...(j.cal || {}), ...Object.fromEntries(ms.map((m) => [m.kind, m.at])) } }));
    return;
  }
  switch (action) {
    case 'burp': doBurp(id); break;
    case 'burp-past': dialogBurpPast(jar); break;
    case 'burp-edit': dialogBurpEdit(jar, el.dataset.at); break;
    case 'taste': dialogTaste(jar); break;
    case 'harvest': (jar.blend ? dialogBlend : dialogHarvest)(jar); break;
    case 'replay': replayUnlock(el.dataset.key); break;
    case 'note': dialogLog(jar, 'note'); break;
    case 'obs': dialogLog(jar, 'obs'); break;
    case 'edit': dialogEdit(jar); break;
    case 'save-template': dialogSaveTemplate(jar); break;
    case 'phase-choose': dialogPhase(jar); break;
    case 'phase': {
      const next = tplById(jar.nextPhase);
      updateJar(id, (j) => startNextPhase(j, next));
      toast(`🍾 ${t('ev_phase')}`);
      break;
    }
    case 'set-location': {
      const loc = el.dataset.loc;
      if (jar.location === loc) break;
      updateJar(id, (j) => ({ ...j, location: loc, movedAt: nowISO(), log: [...j.log, { id: uid('e'), at: nowISO(), kind: 'event', event: loc === 'fridge' ? 'toFridge' : 'fromFridge' }] }));
      toast(loc === 'fridge' ? `❄️ ${t('toFridgeToast', { name: jar.name })}` : `🌡️ ${t(sk(jar, 'fromFridgeToast'))}`);
      break;
    }
    case 'baked':
      updateJar(id, (j) => ({ ...j, log: [...j.log, { id: uid('e'), at: nowISO(), kind: 'event', event: brew(jar) ? 'brewed' : 'baked' }] }));
      toast(brew(jar) ? `🍾 ${t('ev_brewed')}!` : `🍞 ${t('ev_baked')}!`);
      break;
    case 'finish': updateJar(id, (j) => ({ ...j, status: 'done', finishedAt: nowISO() })); break;
    case 'delete':
      openModal(`${modalHead('🗑️', t('confirmDelete'), esc(jar.name))}
        <div class="modal-actions two">${cancelBtn()}<button class="btn primary danger-fill" value="ok">${t('deleteJar')}</button></div>`,
      () => { commit((s) => { s.jars = s.jars.filter((j) => j.id !== id); }, { rerender: false }); location.hash = '#/shelf'; });
      break;
    case 'shuffle-name': {
      const form = document.getElementById('new-form');
      const tpl = tplById(form.dataset.tpl);
      const current = form.elements.name.value;
      let n = current;
      for (let i = 0; i < 6 && n === current; i++) n = suggestName(tpl, state.jars.map((j) => j.name));
      form.elements.name.value = n;
      break;
    }
    case 'notif-enable': await notify.enable(); notify.scheduleAhead(state); render(); break;
    case 'notif-test': notify.test(); break;
    case 'theme-auto': commit((st) => { st.settings.theme = 'auto'; }); applyTheme(); break;
    case 'install': if (installPrompt) { installPrompt.prompt(); await installPrompt.userChoice; installPrompt = null; render(); } break;
    case 'export-csv': dialogExport(`fermi-logboek-${new Date().toISOString().slice(0, 10)}.csv`, toCSV(state.jars), 'text/csv;charset=utf-8'); break;
    case 'export-json': dialogExport(`fermi-backup-${new Date().toISOString().slice(0, 10)}.json`, JSON.stringify(state, null, 1), 'application/json'); break;
    case 'copy-export': {
      const area = document.getElementById('export-text');
      try { await navigator.clipboard.writeText(area.value); toast('📋 OK'); } catch { area.focus(); area.select(); }
      break;
    }
    case 'demo-remove': {
      const n = state.jars.filter((j) => j.demo).length;
      openModal(`${modalHead('🧹', t('removeDemo'), t('removeDemoSub', { n }))}
        <p>${t('removeDemoText')}</p>
        <div class="modal-actions two">${cancelBtn()}<button class="btn primary danger-fill" value="ok">${t('removeDemoOk')}</button></div>`,
      () => { commit((s) => { s.jars = s.jars.filter((j) => !j.demo); }); toast(`🧹 ${t('removeDemoDone', { n })}`); });
      break;
    }
    case 'demo': commit((s) => { s.jars = [...s.jars, ...demoJars()]; }, { rerender: false }); location.hash = '#/today'; break;
    default: break;
  }
});

document.addEventListener('change', async (e) => {
  const el = e.target;
  if (el.dataset.action === 'theme-toggle') {
    commit((s) => { s.settings.theme = el.checked ? 'dark' : 'light'; });
    applyTheme();
    return;
  }
  if (el.dataset.setting) {
    const key = el.dataset.setting;
    const val = el.type === 'checkbox' ? el.checked : el.value;
    commit((s) => { s.settings[key] = val; }, { rerender: key === 'lang' });
    if (key === 'lang') { setLang(val); render(); }
  }
  if (el.dataset.action === 'import' && el.files[0]) {
    try {
      const data = normalize(JSON.parse(await el.files[0].text()));
      if (!Array.isArray(data.jars)) throw new Error('bad');
      state = migrateBlend(data);
      applyTheme();
      setLang(state.settings.lang);
      persist();
      render();
      toast(t('importOk'));
    } catch {
      toast(t('importFail'));
    }
  }
});

window.addEventListener('hashchange', () => { render(); window.scrollTo(0, 0); });

// Elke minuut: aftelbalken bijwerken en meldingen controleren.
function heartbeat() {
  if (notify.tick(state)) persist();
  if (!modal.open && !isFormView()) render();
}
setInterval(heartbeat, 60e3);
document.addEventListener('visibilitychange', () => { if (!document.hidden) heartbeat(); });

// Melding aangetikt met "Geburpt" (via de service worker).
navigator.serviceWorker?.addEventListener('message', (e) => {
  if (e.data?.type === 'burp' && jarById(e.data.jarId)) doBurp(e.data.jarId);
});

if ('serviceWorker' in navigator && location.protocol !== 'file:') {
  // Nieuwe versie actief geworden? Eén keer herladen, zodat je hem meteen ziet.
  const hadController = !!navigator.serviceWorker.controller;
  let reloading = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (!hadController || reloading || modal.open || isFormView()) return;
    reloading = true;
    location.reload();
  });
  navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' }).then((reg) => {
    swReady = true;
    if (route().parts[0] === 'more') render();
    notify.scheduleAhead(state);
    // Een app op het beginscherm blijft vaak lang open; bij terugkeren naar de app op updates controleren.
    document.addEventListener('visibilitychange', () => { if (!document.hidden) reg.update().catch(() => {}); });
  }).catch(() => {});
}

render();
if (notify.tick(state)) persist();
if (!state.seenWelcome) dialogWelcome();
