import type { HourlyPoint } from "../types";
import { dateKey } from "./format";

const finite = (v: number | null | undefined): v is number =>
  v != null && Number.isFinite(v);

/** Od jaké výšky (cm) bereme, že sníh leží. */
const COVER_CM = 1;
/** O kolik cm za hodinu sleze sníh na každý stupeň nad nulou (~5 mm vody/°C/den). */
const MELT_CM_PER_DEG_H = 0.06;

/**
 * Spojí výšku sněhu (cm) z více modelů do jedné řady. Každý model má jinou
 * výchozí výšku (ICON klidně 97 cm, ECMWF 12 cm), takže prosté napojení by na
 * přechodu ukázalo oblevu, která nenastane. Od přechodu proto přebíráme jen
 * změny dalšího modelu a navazujeme na výšku, kterou už máme.
 * `models` jsou seřazené podle priority.
 */
export function joinSnowDepth(
  models: (number | null | undefined)[][],
  temps: number[]
): number[] {
  const out: number[] = [];
  let used = -1;
  let offset = 0;
  for (let i = 0; i < temps.length; i++) {
    const m = models.findIndex((s) => finite(s[i]));
    if (m < 0) {
      out.push(NaN);
      continue;
    }
    const v = models[m][i] as number;
    if (m !== used) {
      const before = models[m][i - 1];
      offset =
        used < 0 || !finite(out[i - 1])
          ? 0
          : out[i - 1] - (finite(before) ? before : v);
      used = m;
    }
    // Model už žádný sníh nemá, takže tání zbytku musíme odhadnout z teploty.
    if (v <= 0 && offset > 0 && temps[i] > 0)
      offset = Math.max(0, offset - temps[i] * MELT_CM_PER_DEG_H);
    out.push(Math.max(0, v + offset));
  }
  return out;
}

/** Leží někde v předpovědi sníh, nebo má aspoň trochu napadnout? */
export function hasSnow(points: HourlyPoint[]): boolean {
  let fresh = 0;
  for (const p of points) {
    if (finite(p.snowDepth) && p.snowDepth >= COVER_CM) return true;
    if (finite(p.snowfall)) fresh += p.snowfall;
  }
  return fresh >= COVER_CM;
}

/** Výška nebo přírůstek sněhu v cm: pod 1 cm „<1", jinak celé číslo. */
export function fmtSnow(cm: number | null | undefined): string {
  if (!finite(cm)) return "–";
  if (cm < 0.05) return "0";
  return cm < 1 ? "<1" : String(Math.round(cm));
}

export type SnowState =
  | "none"
  | "dusting"
  | "wet"
  | "powder"
  | "fresh"
  | "crust"
  | "damp"
  | "settled";

export const SNOW_STATE: Record<SnowState, { label: string; note: string }> = {
  none: { label: "Bez sněhu", note: "Na zemi teď sníh neleží." },
  dusting: { label: "Poprašek", note: "Sníh sotva zakrývá zem." },
  wet: { label: "Mokrý, taje", note: "Je nad nulou, sníh těžkne a ubývá." },
  powder: { label: "Prašan", note: "Čerstvý a suchý, napadl v mrazu." },
  fresh: { label: "Čerstvý", note: "Za poslední den napadl nový sníh." },
  crust: {
    label: "Zmrzlý, tvrdý",
    note: "Přes den povolil a znovu zmrzl, může klouzat.",
  },
  damp: { label: "Vlhký", note: "Teplota je kolem nuly, sníh se lepí." },
  settled: { label: "Ulehlý", note: "Drží mráz a nového sněhu moc nepřibylo." },
};

export interface SnowInfo {
  /** Výška sněhu v cm, null = model ji nedodává. */
  depth: number | null;
  /** Nový sníh za posledních 24 h (cm). */
  new24: number;
  /** Nový sníh v dalších 72 h (cm). */
  next72: number;
  /** Nejvyšší sníh od teď do konce předpovědi. */
  peak: { cm: number; date: string } | null;
  /** Výška za 72 h, null = neznámá. */
  depth72: number | null;
  /** Odhad z výšky, teplot a nového sněhu, null = chybí data. */
  state: SnowState | null;
}

const sumSnow = (pts: HourlyPoint[]) =>
  pts.reduce((a, p) => a + (finite(p.snowfall) ? p.snowfall : 0), 0);

function snowState(
  depth: number,
  temp: number,
  new24: number,
  max24: number
): SnowState {
  if (depth < 0.5) return "none";
  if (depth < 3) return "dusting";
  if (temp >= 1) return "wet";
  if (new24 >= 5) return max24 <= -1 ? "powder" : "fresh";
  if (temp <= -1 && max24 >= 2) return "crust";
  if (temp > -1) return "damp";
  return "settled";
}

/** Stav sněhu v hodině `at` („YYYY-MM-DDTHH"). Null = data pro ni nejsou. */
export function snowInfo(hourly: HourlyPoint[], at: string): SnowInfo | null {
  const i = hourly.findIndex((p) => p.time.slice(0, 13) === at);
  if (i < 0) return null;
  const p = hourly[i];
  const day = hourly.slice(Math.max(0, i - 23), i + 1);
  const new24 = sumSnow(day);
  const depth = finite(p.snowDepth) ? p.snowDepth : null;
  const temps = day.map((d) => d.temperature).filter(finite);
  let peak: SnowInfo["peak"] = null;
  for (const q of hourly.slice(i)) {
    if (finite(q.snowDepth) && (!peak || q.snowDepth > peak.cm))
      peak = { cm: q.snowDepth, date: dateKey(q.time) };
  }
  const later = hourly[i + 72]?.snowDepth;
  return {
    depth,
    new24,
    next72: sumSnow(hourly.slice(i + 1, i + 73)),
    peak,
    depth72: finite(later) ? later : null,
    state:
      depth != null && finite(p.temperature)
        ? snowState(depth, p.temperature, new24, Math.max(...temps))
        : null,
  };
}
