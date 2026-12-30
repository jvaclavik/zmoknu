import { useEffect, useRef, useState, type CSSProperties } from "react";
import type { DailyPoint, HourlyPoint } from "../types";
import { describeWeather } from "../lib/weatherCodes";
import { fmtMm, locDate } from "../lib/format";
import { tr } from "../lib/i18n";
import { precipOpacity, windBandColor } from "../lib/condColor";
import { tempColor } from "../lib/tempColor";
import { tempTier, type Tier } from "../lib/tiers";
import { useStoredState } from "../lib/useStoredState";
import {
  ACTIVITY_OFFSET,
  ACTIVITY_LABEL,
  outfitPieces,
  rainNeed,
  type Activity,
  type ClothKind,
  type OutfitPiece,
} from "../lib/outfit";

// Stupnice a typy oblečení bydlí v ../lib/outfit (používá je i meteogram);
// re-export drží stávající importy z této komponenty funkční.
export {
  ACTIVITY_OFFSET,
  ACTIVITY_LABEL,
} from "../lib/outfit";
export type { Activity, ClothKind } from "../lib/outfit";
export { ClothIcon } from "./ClothIcon";
import { ClothIcon } from "./ClothIcon";
import BestWindow from "./BestWindow";
import OutfitTester from "./OutfitTester";
import WeatherIcon from "./WeatherIcon";

interface Props {
  day: DailyPoint;
  // Pocitová teplota dne (pro výběr oblečení je relevantnější než reálná).
  feelsMax: number;
  feelsMin: number;
  // Srážky během bdění (6–24 h) – noční déšť deštník nevyžaduje.
  wakeRainSum: number;
  wakeRainProb: number;
  // Hodinová data pro výpočet nejlepšího okna na ven.
  hourly: HourlyPoint[];
  date: string;
}

type Accent = Tier;

export interface OutfitItem {
  kind: ClothKind;
  label: string;
  note?: string;
}

export interface OutfitFlags {
  rainLikely: boolean;
  extremeRain: boolean;
  snowLikely: boolean;
  windy: boolean;
  cold: boolean;
  sunny: boolean;
}

export interface Outfit {
  accent: Accent;
  summary: string;
  items: OutfitItem[];
  flags: OutfitFlags;
}

function rainChance(prob: number): string {
  if (prob >= 80) return "určitě";
  if (prob >= 60) return "spíš ano";
  if (prob >= 45) return "možná";
  return "spíš ne";
}

export function buildOutfit(
  day: DailyPoint,
  feelsMax: number,
  feelsMin: number,
  wakeRainSum: number,
  wakeRainProb: number,
  activity: Activity = "walk",
): Outfit {
  // Oblečení volíme podle pocitové teploty (vítr/vlhkost ji posouvají) a navíc
  // ji posuneme podle aktivity – při pohybu je člověku tepleji, v klidu chladněji.
  const offset = ACTIVITY_OFFSET[activity];
  const high = feelsMax + offset;
  const low = feelsMin + offset;
  const fullSum = day.precipitationSum;
  const windMax = day.windSpeedMax;
  const uv = day.uvIndexMax;
  const icon = describeWeather(day.weatherCode).icon;

  // Zanedbatelný déšť přes den → deštník neřešíme. Buď spadne málo (pár kapek),
  // nebo je pravděpodobnost tak nejistá, že nemá smysl deštník tahat.
  const negligibleRain = wakeRainSum < 0.5 || wakeRainProb < 35;
  // „Mordor“ – vydatný déšť/bouřka (i kdyby spadl převážně v noci).
  const extremeRain = fullSum >= 12 || (icon === "thunder" && fullSum >= 5);
  // Deštník dává smysl jen při znatelném úhrnu přes den (ne kvůli jedné kapce
  // s 50% pravděpodobností), nebo při vysoké pravděpodobnosti s reálným deštěm.
  const rainLikely =
    extremeRain ||
    (!negligibleRain &&
      (wakeRainSum >= 1.5 ||
        (wakeRainProb >= 55 && wakeRainSum >= 0.5) ||
        (["rain", "drizzle", "thunder"].includes(icon) && wakeRainSum >= 0.8)));

  const snowLikely =
    ["snow", "sleet"].includes(icon) ||
    (high <= 1 && (fullSum > 0 || wakeRainProb >= 40));
  const windy = windMax >= 9;
  const cold = high < 9;
  const sunny = uv >= 6 && !rainLikely;

  const items: OutfitItem[] = [];
  const add = (kind: ClothKind, label: string, note?: string) => {
    if (!items.some((i) => i.kind === kind)) items.push({ kind, label, note });
  };

  const accent = tempTier(high);
  let summary: string;

  switch (accent) {
    case "hot":
      summary = "Bude horko – obleč se lehce";
      add("tshirt", "Triko");
      add("shorts", "Kraťasy");
      break;
    case "warm":
      summary = "Příjemně teplo";
      add("tshirt", "Triko");
      add("shorts", "Kraťasy");
      break;
    case "mild":
      summary = "Akorát – nic extrémního";
      // Chladnější „akorát“ dny sedí spíš dlouhý rukáv než tílko/triko.
      if (high < 19) add("longsleeve", "Triko (dlouhý rukáv)");
      else add("tshirt", "Triko");
      add("pants", "Dlouhé kalhoty");
      break;
    case "cool":
      summary = "Spíš chladno";
      // Teplejší chladné dny: dlouhý rukáv jako spodní vrstva pod mikinu.
      if (high >= 12) add("longsleeve", "Triko (dlouhý rukáv)", "spodní vrstva");
      add("sweater", "Mikina");
      add("pants", "Dlouhé kalhoty");
      break;
    case "cold":
      summary = "Zima – pořádně se obleč";
      add("warmsweater", "Teplý svetr");
      add("pants", "Dlouhé kalhoty");
      add("beanie", "Čepice");
      break;
    case "freezing":
      summary = "Mrzne – navlékni vrstvy";
      add("warmsweater", "Teplý svetr");
      add("beanie", "Čepice");
      add("scarf", "Šála");
      add("gloves", "Rukavice");
      break;
  }

  // Peřová izolace jádra podle efektivní pocitovky a aktivity: při pohybu stačí
  // vesta (ruce se hýbou a topí se samy), v klidu je lepší bunda s rukávy.
  if (activity === "run") {
    if (high < 12) add("downvest", "Peřová vesta", "drží jádro v teple");
  } else if (high < 11) {
    const needsJacket = activity === "sit" || high < 4;
    if (needsJacket) add("downjacket", "Peřová bunda", "zateplí i ruce");
    else add("downvest", "Peřová vesta", "drží jádro v teple");
  }

  // Mikina k triku: buď chladnější ráno/večer (nízké minimum), nebo jen mírné
  // denní maximum kolem 20 °C, kdy se lehká vrstva navrch často hodí.
  if (accent === "warm" || accent === "mild") {
    const coolEdges = low < 15;
    const mildDay = accent === "mild" && high <= 20;
    if (coolEdges || mildDay) {
      add("sweater", "Mikina", low < 12 ? "na ráno a večer" : "pro jistotu");
    }
  }

  if (rainLikely) {
    const chance =
      extremeRain || wakeRainSum >= 3 ? "určitě" : rainChance(wakeRainProb);
    summary = high >= 16 ? "Vezmi si deštník, může pršet" : summary;
    add("umbrella", "Deštník", chance);
    if (windy || cold) add("raincoat", "Nepromokavá bunda", "s kapucí");
  } else if (cold && !negligibleRain && wakeRainSum >= 0.1) {
    // Zima a slabý déšť/mrholení přes den – nepromokavá bunda zahřeje i ochrání.
    add("raincoat", "Nepromokavá bunda");
  }
  if (snowLikely) {
    add("boots", "Pevné boty");
    add("beanie", "Čepice");
  }
  if (windy && accent !== "freezing") {
    summary = !rainLikely && high >= 16 ? "Bude foukat – vezmi větrovku" : summary;
    add("jacket", "Větrovka", "neprofoukne");
  }
  if (sunny) {
    summary = high >= 22 ? "Praží slunce – chraň se před UV" : summary;
    add("cap", "Kšiltovka");
    add("sunglasses", "Sluneční brýle");
    add("sunscreen", "Opalovací krém");
  }

  return {
    accent,
    summary,
    items,
    flags: { rainLikely, extremeRain, snowLikely, windy, cold, sunny },
  };
}

// Krátký závěr podle teploty. Konkrétní kusy ukazují ikony pod ním, takže je tu
// neopakujeme (a nemůžou si s nimi odporovat).
const HEADLINE: Record<Tier, string> = {
  hot: "Bude horko – obleč se lehce",
  warm: "Příjemně teplo",
  mild: "Akorát – nic extrémního",
  cool: "Spíš chladno",
  cold: "Zima – pořádně se obleč",
  freezing: "Mrzne – navlékni vrstvy",
};

// Části dne pro rozbalený přehled. Ráno a večer se oblékáme podle nejchladnější
// hodiny, odpoledne podle nejteplejší.
const DAY_PARTS = [
  { key: "am", label: "Ráno", from: 6, to: 10, pick: Math.min },
  { key: "pm", label: "Odpoledne", from: 12, to: 17, pick: Math.max },
  { key: "eve", label: "Večer", from: 18, to: 22, pick: Math.min },
];

function dayParts(hourly: HourlyPoint[], date: string, activity: Activity) {
  const day = hourly.filter(
    (h) =>
      h.time.slice(0, 10) === date && Number.isFinite(h.apparentTemperature),
  );
  return DAY_PARTS.flatMap((part) => {
    const hours = day.filter((h) => {
      const hr = locDate(h.time).getHours();
      return hr >= part.from && hr < part.to;
    });
    if (!hours.length) return [];
    const feels = part.pick(...hours.map((h) => h.apparentTemperature));
    const mm = hours.reduce((sum, h) => sum + (h.precipitation || 0), 0);
    const prob = Math.max(...hours.map((h) => h.precipitationProbability || 0));
    const rain = rainNeed(mm, prob);
    const uv = Math.max(...hours.map((h) => h.uvIndex || 0));
    const eff = feels + ACTIVITY_OFFSET[activity];
    // Ikona počasí: když prší, nejdeštivější hodina, jinak prostředek úseku.
    const wx =
      mm >= 0.3
        ? hours.reduce((a, h) => (h.precipitation > a.precipitation ? h : a))
        : hours[Math.floor(hours.length / 2)];
    return [
      {
        ...part,
        feels: Math.round(feels),
        mm,
        prob,
        wind: Math.max(...hours.map((h) => h.windSpeed || 0)),
        icon: describeWeather(wx.weatherCode),
        isDay: wx.isDay,
        pieces: outfitPieces({ eff, rain, uv, activity }),
      },
    ];
  });
}

// Srážky a vítr: déšť tím sytější, čím je pravděpodobnější, vítr barevný podle síly.
function RainWind({ mm, prob, wind }: { mm: number; prob: number; wind: number }) {
  const wet = mm >= 0.05;
  return (
    <>
      <span
        className={wet ? "wear-rain" : undefined}
        style={wet ? { opacity: precipOpacity(prob) } : undefined}
        title={
          wet && prob > 0
            ? tr("{prob}% šance na déšť", { prob: Math.round(prob) })
            : undefined
        }
      >
        {wet ? `${tr("srážky")} ${fmtMm(mm)}` : tr("bez srážek")}
      </span>
      {" · "}
      <span
        className="wear-wind"
        style={{ "--w": windBandColor(wind) } as CSSProperties}
      >
        {tr("vítr")} {wind.toFixed(0)} m/s
      </span>
    </>
  );
}

// Barva karty / řádku podle pocitové teploty – stejná stupnice jako u čísel.
const accentStyle = (feels: number) =>
  ({ "--wear-accent": tempColor(feels) }) as CSSProperties;

function FeelsTemp({ value }: { value: number }) {
  return (
    <strong
      className="wear-temp"
      style={{ color: tempColor(value) }}
    >
      {Math.round(value)}°
    </strong>
  );
}

// Malé ikonky oblečení; po klepnutí se nad ikonkou ukáže, co to je.
function PieceIcons({ pieces }: { pieces: OutfitPiece[] }) {
  const [open, setOpen] = useState<string | null>(null);
  const ref = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      if (!ref.current?.contains(e.target as Node)) setOpen(null);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(null);
    };
    document.addEventListener("pointerdown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);
  return (
    <span className="wear-part-icons" ref={ref}>
      {pieces.map((it) => (
        <button
          type="button"
          key={it.label}
          className={`wear-mini ${open === it.label ? "on" : ""}`}
          aria-label={tr(it.label)}
          onClick={() => setOpen((o) => (o === it.label ? null : it.label))}
        >
          <ClothIcon kind={it.kind} size={26} />
          {open === it.label && (
            <span className="wear-mini-tip">{tr(it.label)}</span>
          )}
        </button>
      ))}
    </span>
  );
}

export default function WhatToWear({
  day,
  feelsMax,
  feelsMin,
  wakeRainSum,
  wakeRainProb,
  hourly,
  date,
}: Props) {
  const [activity, setActivity] = useStoredState<Activity>(
    "wear.activity",
    "walk",
  );
  const outfit = buildOutfit(
    day,
    feelsMax,
    feelsMin,
    wakeRainSum,
    wakeRainProb,
    activity,
  );
  const [howOpen, setHowOpen] = useState(false);
  // Rozbalením přibude, jak se obléct ráno, odpoledne a večer, a nejlepší okno.
  const [detailsOpen, setDetailsOpen] = useState(false);

  const pieces = outfitPieces({
    eff: feelsMax + ACTIVITY_OFFSET[activity],
    rain: rainNeed(wakeRainSum, wakeRainProb, outfit.flags.extremeRain),
    uv: day.uvIndexMax,
    activity,
  });
  const parts = detailsOpen ? dayParts(hourly, date, activity) : [];

  const oneTemp = Math.round(feelsMin) === Math.round(feelsMax);

  return (
    <section
      className="card wear-card yr-has-more"
      style={accentStyle((feelsMin + feelsMax) / 2)}
    >
      <h2 className="card-title">
        {tr("Co si vzít na sebe")}
        <button
          type="button"
          className="mg-info-btn wear-how-btn"
          onClick={() => setHowOpen(true)}
          title={tr("Jak to počítám")}
          aria-label={tr("Jak to počítám")}
        >
          ?
        </button>
      </h2>
      <div className="wear-top">
        <p className="wear-headline">{tr(HEADLINE[outfit.accent])}</p>
        <ActivityPicker value={activity} onChange={setActivity} />
      </div>

      <ul className="wear-pieces">
        {pieces.map((it) => (
          <li className="wear-piece" key={it.label}>
            <span className="wear-piece-ic">
              <ClothIcon kind={it.kind} size={44} />
            </span>
            <span className="wear-piece-label">{tr(it.label)}</span>
          </li>
        ))}
      </ul>

      {detailsOpen && (
        <p className="wear-notes">
          {tr("Pocitově")}{" "}
          {!oneTemp && (
            <>
              <FeelsTemp value={feelsMin} /> {tr("až")}{" "}
            </>
          )}
          <FeelsTemp value={feelsMax} />
          {" · "}
          <RainWind
            // Celý den, stejně jako v kartě úplně nahoře. Oblečení se dál řídí
            // jen deštěm přes den.
            mm={day.precipitationSum}
            prob={day.precipitationProbabilityMax}
            wind={day.windSpeedMax}
          />
          {outfit.flags.sunny && ` · ${tr("silné slunce")}`}
        </p>
      )}

      {parts.length > 0 && (
        <ul className="wear-parts">
          {parts.map((part) => (
            <li
              className="wear-part"
              key={part.key}
              style={accentStyle(part.feels)}
            >
              <span className="wear-part-when">{tr(part.label)}</span>
              <span className="wear-part-temp">
                <WeatherIcon kind={part.icon.icon} isDay={part.isDay} size={26} />
                <FeelsTemp value={part.feels} />
              </span>
              <span className="wear-part-facts">
                <RainWind mm={part.mm} prob={part.prob} wind={part.wind} />
              </span>
              <PieceIcons pieces={part.pieces} />
            </li>
          ))}
        </ul>
      )}

      {detailsOpen && <BestWindow hourly={hourly} date={date} />}

      <button
        type="button"
        className="yr-more"
        aria-expanded={detailsOpen}
        aria-label={tr(detailsOpen ? "Zobrazit méně" : "Zobrazit více")}
        title={tr(detailsOpen ? "Zobrazit méně" : "Zobrazit více")}
        onClick={() => setDetailsOpen((v) => !v)}
      >
        <WearMoreChevron flipped={detailsOpen} />
      </button>

      {howOpen && (
        <OutfitTester
          onClose={() => setHowOpen(false)}
          initial={{
            feelsMax: Math.round(feelsMax),
            feelsMin: Math.round(feelsMin),
            precip: Math.round(wakeRainSum * 10) / 10,
            rainProb: Math.round(wakeRainProb),
            wind: Math.round(day.windSpeedMax),
            uv: Math.round(day.uvIndexMax),
            code: day.weatherCode,
            activity,
          }}
        />
      )}
    </section>
  );
}

function WearMoreChevron({ flipped }: { flipped?: boolean }) {
  return (
    <svg
      width="16"
      height="16"
      viewBox="0 0 24 24"
      className={flipped ? "yr-more-ico flip" : "yr-more-ico"}
      aria-hidden="true"
    >
      <path
        d="M6 9l6 6 6-6"
        stroke="currentColor"
        strokeWidth="2.4"
        fill="none"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export function ActivityPicker({
  value,
  onChange,
}: {
  value: Activity;
  onChange: (a: Activity) => void;
}) {
  return (
    <div className="wear-activity" role="group" aria-label={tr("Aktivita")}>
      {(["sit", "walk", "run"] as Activity[]).map((a) => (
        <button
          key={a}
          type="button"
          className={`wear-act ${value === a ? "on" : ""}`}
          aria-pressed={value === a}
          aria-label={tr(ACTIVITY_LABEL[a])}
          title={tr(ACTIVITY_LABEL[a])}
          onClick={() => onChange(a)}
        >
          <ActivityIcon kind={a} />
          <span>{tr(ACTIVITY_LABEL[a])}</span>
        </button>
      ))}
    </div>
  );
}

// Postavičky: plná hlava a silné končetiny, ať je póza čitelná i v 24 px.
const ACTIVITY_FIGURE: Record<
  Activity,
  { head: [number, number]; body: string; prop?: string }
> = {
  sit: {
    head: [10, 4],
    body: "M10 8.6V14.4H15.6V20.8M10 9.4L14.2 11.6",
    prop: "M5.6 9V21M5.6 17.6H12.4V21",
  },
  walk: {
    head: [13, 3.6],
    body: "M12.6 8.2L11.6 14L14.6 16.8L15.6 21.4M11.6 14L10.6 17.8L7.8 21.4M12.6 8.2L15.2 11.4L18 12.4M12.6 8.2L9 10L8 13.2",
  },
  run: {
    head: [16, 3.8],
    body: "M13.8 8L10.8 13.4L14.8 15.8L13.4 21.2M10.8 13.4L9 17.4L3.8 17.2M13.8 8L16.6 11.4L20.4 10.8M13.8 8L9 7.4L6.4 10.8",
  },
};

export function ActivityIcon({ kind }: { kind: Activity }) {
  const { head, body, prop } = ACTIVITY_FIGURE[kind];
  return (
    <svg
      width={24}
      height={24}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2.4}
      strokeLinejoin="round"
      strokeLinecap="round"
      aria-hidden="true"
    >
      {prop && <path d={prop} strokeWidth={1.5} strokeOpacity={0.6} />}
      <path d={body} />
      <circle cx={head[0]} cy={head[1]} r={2.3} fill="currentColor" stroke="none" />
    </svg>
  );
}
