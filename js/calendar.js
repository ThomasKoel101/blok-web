// Agenda (één tik): proef- en oogstmoment om een vast tijdstip als Google Agenda-link of .ics.
// Geen server en geen login: Google Agenda opent met een ingevuld item, jij tikt op Opslaan.
import { progress, HOUR } from './logic.js';

export const CAL_HOUR = 15;
export const CAL_MINUTES = 30;

// Eerste moment om 15:00 op of na `at`. Valt dat na `limit`, dan het moment zelf (op het kwartier).
export function atFixedHour(at, limit = Infinity, hour = CAL_HOUR) {
  const d = new Date(at);
  d.setHours(hour, 0, 0, 0);
  if (d.getTime() < at) d.setDate(d.getDate() + 1);
  if (d.getTime() <= limit) return d.getTime();
  const q = 15 * 60e3;
  return Math.ceil(at / q) * q;
}

// De agenda-momenten van een potje die nog moeten komen (starters hebben geen einde).
export function calMoments(jar, now = Date.now()) {
  if (jar.status !== 'active' || jar.starter) return [];
  const p = progress(jar, now);
  const out = [];
  if (!jar.blend && p.tasteAt < p.harvestAt - HOUR) out.push({ kind: 'taste', at: atFixedHour(p.tasteAt, p.harvestAt) });
  out.push({ kind: jar.blend ? 'blend' : 'harvest', at: atFixedHour(p.harvestAt, p.endAt) });
  return out.filter((m) => m.at > now);
}

const pad = (n) => String(n).padStart(2, '0');
// Lokale tijd zonder tijdzone-achtervoegsel (YYYYMMDDTHHMMSS); de tijdzone gaat apart mee.
export const calStamp = (ms) => {
  const d = new Date(ms);
  return `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}T${pad(d.getHours())}${pad(d.getMinutes())}00`;
};

export function googleCalUrl({ title, at, details = '', minutes = CAL_MINUTES, tz }) {
  const q = new URLSearchParams({ action: 'TEMPLATE', text: title, dates: `${calStamp(at)}/${calStamp(at + minutes * 60e3)}`, details });
  if (tz) q.set('ctz', tz);
  return `https://calendar.google.com/calendar/render?${q}`;
}

const icsEsc = (s) => String(s).replace(/\\/g, '\\\\').replace(/;/g, '\;').replace(/,/g, '\\,').replace(/\n/g, '\\n');
export function icsFile(events, now = Date.now()) {
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Fermi//NL', 'CALSCALE:GREGORIAN'];
  for (const e of events) {
    lines.push('BEGIN:VEVENT', `UID:${e.uid}`, `DTSTAMP:${new Date(now).toISOString().replace(/[-:]/g, '').replace(/\.\d+/, '')}`,
      `DTSTART:${calStamp(e.at)}`, `DTEND:${calStamp(e.at + (e.minutes || CAL_MINUTES) * 60e3)}`,
      `SUMMARY:${icsEsc(e.title)}`, `DESCRIPTION:${icsEsc(e.details || '')}`, 'END:VEVENT');
  }
  lines.push('END:VCALENDAR');
  return lines.join('\r\n');
}
