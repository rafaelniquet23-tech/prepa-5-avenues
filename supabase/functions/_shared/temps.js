/* Heure de Paris (Europe/Paris), changements d'heure compris, quel que soit le fuseau de l'appareil.
   Les dates « calendaires » sont des chaînes AAAA-MM-JJ ; l'arithmétique se fait en UTC pur. */

const FMT = new Intl.DateTimeFormat("en-GB", {
  timeZone: "Europe/Paris", year: "numeric", month: "2-digit", day: "2-digit",
  hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23",
});

/** Instant (Date, nombre ou chaîne ISO) → { date: "AAAA-MM-JJ", h, min, s } en heure de Paris */
export function paris(instant) {
  const d = instant instanceof Date ? instant : new Date(instant);
  const p = {};
  for (const x of FMT.formatToParts(d)) p[x.type] = x.value;
  return { date: `${p.year}-${p.month}-${p.day}`, h: Number(p.hour), min: Number(p.minute), s: Number(p.second) };
}

/** « 10:42 » en heure de Paris */
export function hhmm(instant) {
  const p = paris(instant);
  return String(p.h).padStart(2, "0") + ":" + String(p.min).padStart(2, "0");
}

const utc = (date) => { const [y, m, d] = date.split("-").map(Number); return new Date(Date.UTC(y, m - 1, d, 12)); };
const iso = (d) => d.toISOString().slice(0, 10);

export const ajouterJours = (date, n) => { const d = utc(date); d.setUTCDate(d.getUTCDate() + n); return iso(d); };
/** 0 = dimanche … 6 = samedi */
export const jourSemaine = (date) => utc(date).getUTCDay();

const LONG = new Intl.DateTimeFormat("fr-FR", { timeZone: "UTC", weekday: "long", day: "numeric", month: "long" });
const COURT = new Intl.DateTimeFormat("fr-FR", { timeZone: "UTC", weekday: "short", day: "numeric", month: "short" });
/** « lundi 1er décembre » */
export const dateLongue = (date) => LONG.format(utc(date)).replace(/^(\S+) 1 /, "$1 1er ");
export const dateCourte = (date) => COURT.format(utc(date));
