import { getLang, tr } from "./i18n";

// --- Časová zóna lokality ---------------------------------------------------
// Open-Meteo vrací „naivní" lokální časy lokality bez offsetu (např.
// "2026-07-30T14:00"). Aby se zobrazovaly ve správné zóně lokality nezávisle na
// zóně zařízení, přeparsujeme řetězec jako UTC (tím z něj uděláme přesně ten
// nástěnný čas) a posuneme o offset zařízení. Výsledný Date pak přes běžné
// .getHours()/.getDate()/… vrací nástěnný čas lokality. Relativní porovnání dvou
// takto vzniklých Date (i s `zonedNow`) sedí – oba mají stejný posun zařízení.
function parseNaiveAsUtcMs(iso: string): number {
  if (!iso.includes("T")) return Date.parse(`${iso}T12:00:00Z`); // jen datum
  return Date.parse(iso.length <= 16 ? `${iso}:00Z` : `${iso}Z`);
}

export function locDate(iso: string): Date {
  const utcMs = parseNaiveAsUtcMs(iso);
  if (Number.isNaN(utcMs)) return new Date(iso);
  const tzMin = new Date(utcMs).getTimezoneOffset();
  return new Date(utcMs + tzMin * 60000);
}

// Aktuální „nástěnný" čas v zóně lokality. Bez offsetu (např. starší offline
// data) spadneme na zónu zařízení – tedy původní chování.
export function zonedNow(offsetSec?: number): Date {
  if (offsetSec == null) return new Date();
  const wallUtcMs = Date.now() + offsetSec * 1000;
  const tzMin = new Date(wallUtcMs).getTimezoneOffset();
  return new Date(wallUtcMs + tzMin * 60000);
}

const MONTH_SHORT_CS = [
  "led",
  "úno",
  "bře",
  "dub",
  "kvě",
  "čvn",
  "čvc",
  "srp",
  "zář",
  "říj",
  "lis",
  "pro",
];
const MONTH_SHORT_EN = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
];
const MONTH_LONG_CS = [
  "Leden",
  "Únor",
  "Březen",
  "Duben",
  "Květen",
  "Červen",
  "Červenec",
  "Srpen",
  "Září",
  "Říjen",
  "Listopad",
  "Prosinec",
];
const MONTH_LONG_EN = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];
const MONTH_IN_CS = [
  "v lednu",
  "v únoru",
  "v březnu",
  "v dubnu",
  "v květnu",
  "v červnu",
  "v červenci",
  "v srpnu",
  "v září",
  "v říjnu",
  "v listopadu",
  "v prosinci",
];
const MONTH_IN_EN = [
  "in January",
  "in February",
  "in March",
  "in April",
  "in May",
  "in June",
  "in July",
  "in August",
  "in September",
  "in October",
  "in November",
  "in December",
];

function monthIndex(month: number): number {
  return Math.max(1, Math.min(12, month)) - 1;
}

export function monthShort(month: number): string {
  const i = monthIndex(month);
  return getLang() === "en" ? MONTH_SHORT_EN[i] : MONTH_SHORT_CS[i];
}

export function monthLong(month: number): string {
  const i = monthIndex(month);
  return getLang() === "en" ? MONTH_LONG_EN[i] : MONTH_LONG_CS[i];
}

export function monthIn(month: number): string {
  const i = monthIndex(month);
  return getLang() === "en" ? MONTH_IN_EN[i] : MONTH_IN_CS[i];
}

const DAY_NAMES_CS = ["Ne", "Po", "Út", "St", "Čt", "Pá", "So"];
const DAY_NAMES_EN = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const DAY_LONG_CS = [
  "Neděle",
  "Pondělí",
  "Úterý",
  "Středa",
  "Čtvrtek",
  "Pátek",
  "Sobota",
];
const DAY_LONG_EN = [
  "Sunday",
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
];

function dayNames() {
  return getLang() === "en" ? DAY_NAMES_EN : DAY_NAMES_CS;
}
function dayLong() {
  return getLang() === "en" ? DAY_LONG_EN : DAY_LONG_CS;
}

export function shortDay(iso: string): string {
  return dayNames()[locDate(iso).getDay()];
}

export function longDay(iso: string): string {
  return dayLong()[locDate(iso).getDay()];
}

export function dayAndDate(iso: string): string {
  const d = locDate(iso);
  return `${dayLong()[d.getDay()]} ${d.getDate()}. ${d.getMonth() + 1}.`;
}

export function dayHeader(iso: string, offsetSec?: number): string {
  const d = locDate(iso);
  const today = zonedNow(offsetSec);
  const tomorrow = zonedNow(offsetSec);
  tomorrow.setDate(today.getDate() + 1);
  const yesterday = zonedNow(offsetSec);
  yesterday.setDate(today.getDate() - 1);
  const en = getLang() === "en";
  if (isSameDay(d, today)) return en ? "Today" : "Dnes";
  if (isSameDay(d, tomorrow)) return en ? "Tomorrow" : "Zítra";
  if (isSameDay(d, yesterday)) return en ? "Yesterday" : "Včera";
  return `${dayLong()[d.getDay()]}, ${d.getDate()}.${d.getMonth() + 1}.`;
}

export function dateKey(iso: string): string {
  return iso.slice(0, 10);
}

// Lokální datum jako "YYYY-MM-DD" (pro porovnávání s daily.time).
export function isoDate(d: Date): string {
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

export function todayISO(offsetSec?: number): string {
  return isoDate(zonedNow(offsetSec));
}

export function hourLabel(iso: string): string {
  const d = locDate(iso);
  const hour = String(d.getHours()).padStart(2, "0");
  return `${hour}:00`;
}

/** Popisek u kurzoru v meteogramu: jen hodina, např. „8h“. */
export function cursorHourLabel(iso: string): string {
  return `${locDate(iso).getHours()}h`;
}

export function clockTime(date: Date): string {
  return date.toLocaleTimeString(getLang() === "en" ? "en-GB" : "cs-CZ", {
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function isSameHour(a: Date, b: Date): boolean {
  return (
    a.getFullYear() === b.getFullYear() &&
    a.getMonth() === b.getMonth() &&
    a.getDate() === b.getDate() &&
    a.getHours() === b.getHours()
  );
}

export function isSameDay(a: Date, b: Date): boolean {
  return (
    a.getFullYear() === b.getFullYear() &&
    a.getMonth() === b.getMonth() &&
    a.getDate() === b.getDate()
  );
}

// Vrátí světovou stranu ve stupních jako označení.
export function windDirLabel(deg: number): string {
  const dirs =
    getLang() === "en"
      ? ["N", "NE", "E", "SE", "S", "SW", "W", "NW"]
      : ["S", "SV", "V", "JV", "J", "JZ", "Z", "SZ"];
  return dirs[Math.round(deg / 45) % 8];
}

const DIR_GENITIVE_CS = [
  "severu",
  "severovýchodu",
  "východu",
  "jihovýchodu",
  "jihu",
  "jihozápadu",
  "západu",
  "severozápadu",
];
const DIR_FROM_EN = [
  "north",
  "northeast",
  "east",
  "southeast",
  "south",
  "southwest",
  "west",
  "northwest",
];

// Beaufortova stupnice – slovní popis síly větru (podle rychlosti v m/s).
export function windStrength(ms: number): string {
  const en = getLang() === "en";
  if (ms < 0.3) return en ? "Calm" : "Bezvětří";
  if (ms < 1.6) return en ? "Light air" : "Vánek";
  if (ms < 3.4) return en ? "Light breeze" : "Slabý vítr";
  if (ms < 5.5) return en ? "Gentle breeze" : "Mírný vítr";
  if (ms < 8) return en ? "Moderate breeze" : "Dosti čerstvý vítr";
  if (ms < 10.8) return en ? "Fresh breeze" : "Čerstvý vítr";
  if (ms < 13.9) return en ? "Strong breeze" : "Silný vítr";
  if (ms < 17.2) return en ? "Near gale" : "Prudký vítr";
  if (ms < 20.8) return en ? "Gale" : "Bouřlivý vítr";
  if (ms < 24.5) return en ? "Strong gale" : "Vichřice";
  if (ms < 28.5) return en ? "Storm" : "Silná vichřice";
  if (ms < 32.7) return en ? "Violent storm" : "Mohutná vichřice";
  return en ? "Hurricane" : "Orkán";
}

// Celý popis "Slabý vítr od severovýchodu" ve stylu yr.no.
export function windDescription(ms: number, deg: number): string {
  const en = getLang() === "en";
  if (ms < 0.3) return en ? "Calm" : "Bezvětří";
  const idx = Math.round(deg / 45) % 8;
  return en
    ? `${windStrength(ms)} from the ${DIR_FROM_EN[idx]}`
    : `${windStrength(ms)} od ${DIR_GENITIVE_CS[idx]}`;
}

/** Úhrn srážek: do 10 mm na desetiny, výš na celé. */
export function fmtMm(n: number): string {
  if (!Number.isFinite(n) || n < 0.05) return "0 mm";
  if (n < 10) return `${n.toFixed(1).replace(/\.0$/, "")} mm`;
  return `${Math.round(n)} mm`;
}

/** Stáří dat: „před 5 min“, „před 3 h“, „před 2 dny“. */
export function relUpdated(from: number, now: number): string {
  const s = Math.max(0, Math.round((now - from) / 1000));
  if (s < 60) return tr("právě teď");
  const m = Math.round(s / 60);
  if (m < 60) return tr("před {n} min", { n: m });
  const h = Math.round(m / 60);
  if (h < 48) return tr("před {n} h", { n: h });
  return tr("před {n} dny", { n: Math.round(h / 24) });
}

/** Kdy se předpověď uložila: „30. 12. 14:05“. */
export function savedAtLabel(at: number): string {
  return new Date(at).toLocaleString(getLang() === "en" ? "en-GB" : "cs-CZ", {
    day: "numeric",
    month: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}
