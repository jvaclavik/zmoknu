import type { DailyPoint, HourlyPoint } from "../types";
import { fmtMm, isoDate, zonedNow } from "./format";
import { tr } from "./i18n";

/** Co o dešti v příští chvíli ví radar nebo 15min předpověď. */
export type RainSoon = "now" | "soon" | null;

export interface RainAnswer {
  level: "yes" | "maybe" | "no";
  text: string;
}

const WET_MM = 0.1;
const SNOW = new Set([71, 73, 75, 77, 85, 86]);
/** Od kolika procent řekneme rovnou ano a od kolika aspoň možná. */
const YES_PROB = 50;
const MAYBE_PROB = 30;

const hourOf = (h: HourlyPoint) => Number(h.time.slice(11, 13));
const isWet = (h: HourlyPoint) => h.precipitation >= WET_MM;
const probOf = (h: HourlyPoint) => h.precipitationProbability || 0;

/**
 * Krátká odpověď na „zmoknu?“ pro vybraný den. U dneška počítá jen se zbytkem
 * dne; noční déšť (do 6 h) zmíní, jen když přes den neprší.
 */
export function rainAnswer(
  day: DailyPoint,
  hourly: HourlyPoint[],
  utcOffset: number | undefined,
  soon: RainSoon,
  now = zonedNow(utcOffset),
): RainAnswer | null {
  if (!Number.isFinite(day.precipitationSum)) return null;
  const date = day.time;
  const today = isoDate(now);
  const sum = day.precipitationSum;

  if (date < today) {
    return sum >= WET_MM
      ? { level: "yes", text: tr("Pršelo, {mm}", { mm: fmtMm(sum) }) }
      : { level: "no", text: tr("Nepršelo") };
  }

  const isToday = date === today;
  if (isToday && soon === "now")
    return { level: "yes", text: tr("Ano, právě prší") };
  if (isToday && soon === "soon")
    return { level: "yes", text: tr("Ano, už za chvíli") };

  const all = hourly.filter((h) => h.time.slice(0, 10) === date);
  const rest = isToday ? all.filter((h) => hourOf(h) >= now.getHours()) : all;

  // Vzdálené dny bez hodinových dat: jen z denních údajů, bez času.
  if (!rest.length) {
    const prob = day.precipitationProbabilityMax || 0;
    if (sum >= WET_MM && prob >= YES_PROB)
      return { level: "yes", text: tr("Nejspíš ano") };
    if (sum >= WET_MM || prob >= MAYBE_PROB)
      return { level: "maybe", text: tr("Možná") };
    return { level: "no", text: tr("Ne, bude sucho") };
  }

  const daytime = rest.filter((h) => hourOf(h) >= 6);
  const pool = daytime.some(isWet) ? daytime : rest;
  const wet = pool.filter(isWet);
  const peak = pool.reduce((a, h) => (probOf(h) > probOf(a) ? h : a));

  if (!wet.length && probOf(peak) < MAYBE_PROB) {
    if (!isToday) return { level: "no", text: tr("Ne, bude sucho") };
    const rained = all.some((h) => hourOf(h) < now.getHours() && isWet(h));
    return { level: "no", text: rained ? tr("Dnes už ne") : tr("Dnes ne") };
  }

  // První hodina, kdy je déšť aspoň tak jistý, jak odpovídáme.
  const sure = wet.filter((h) => probOf(h) >= YES_PROB);
  const level = sure.length ? "yes" : "maybe";
  const at = sure[0] ?? wet[0] ?? peak;
  const when =
    sure.length >= 10 && hourOf(at) <= 10
      ? tr("většinu dne")
      : isToday && hourOf(at) === now.getHours()
        ? tr("během hodiny")
        : sure.length >= 4
          ? tr("od {h} h", { h: hourOf(at) })
          : tr("kolem {h} h", { h: hourOf(at) });

  if (wet.length && wet.filter((h) => SNOW.has(h.weatherCode)).length * 2 > wet.length)
    return {
      level,
      text:
        level === "yes"
          ? tr("Bude sněžit, {when}", { when })
          : tr("Možná sníh, {when}", { when }),
    };
  return {
    level,
    text:
      level === "yes" ? tr("Ano, {when}", { when }) : tr("Možná, {when}", { when }),
  };
}
