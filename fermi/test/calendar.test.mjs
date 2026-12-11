import test from 'node:test';
import assert from 'node:assert/strict';
import { atFixedHour, calMoments, googleCalUrl, icsFile, calStamp } from '../js/calendar.js';
import { jarFromTemplate, HOUR } from '../js/logic.js';
import { TEMPLATES } from '../js/templates.js';

test('agenda: eerste 15:00 op of na het moment, anders het moment zelf', () => {
  const morning = new Date(2026, 11, 7, 9, 0).getTime();
  assert.equal(new Date(atFixedHour(morning)).getHours(), 15);
  assert.equal(new Date(atFixedHour(morning)).getDate(), 7);
  const evening = new Date(2026, 11, 7, 18, 0).getTime();
  assert.equal(new Date(atFixedHour(evening)).getDate(), 8);
  // Voorbij de limiet (korte fermentaties): niet naar morgen schuiven.
  assert.equal(atFixedHour(evening, evening + 2 * HOUR), evening);
});

test('agenda: proeven en oogsten (pureren bij sauzen), niet voor starters', () => {
  const now = new Date(2026, 11, 7, 10, 0).getTime();
  const kraut = jarFromTemplate(TEMPLATES.find((x) => x.id === 'sauerkraut'), {}, now);
  assert.deepEqual(calMoments(kraut, now).map((m) => m.kind), ['taste', 'harvest']);
  for (const m of calMoments(kraut, now)) assert.equal(new Date(m.at).getHours(), 15);
  const sauce = jarFromTemplate(TEMPLATES.find((x) => x.id === 'everydayhot'), {}, now);
  assert.deepEqual(calMoments(sauce, now).map((m) => m.kind), ['taste', 'blend']);
  const sd = jarFromTemplate(TEMPLATES.find((x) => x.id === 'sourdough'), {}, now);
  assert.equal(calMoments(sd, now).length, 0);
});

test('agenda: Google-link en .ics', () => {
  const at = new Date(2026, 11, 20, 15, 0).getTime();
  const url = new URL(googleCalUrl({ title: 'Fermi: Klaas oogsten', at, details: 'x', tz: 'Europe/Amsterdam' }));
  assert.equal(url.searchParams.get('action'), 'TEMPLATE');
  assert.equal(url.searchParams.get('dates'), '20261220T150000/20261220T153000');
  assert.equal(url.searchParams.get('ctz'), 'Europe/Amsterdam');
  const ics = icsFile([{ uid: 'a@fermi', at, title: 'Klaas, oogsten', details: 'regel 1\nregel 2' }]);
  assert.match(ics, /DTSTART:20261220T150000/);
  assert.match(ics, /SUMMARY:Klaas\\, oogsten/);
  assert.equal(calStamp(at), '20261220T150000');
});
