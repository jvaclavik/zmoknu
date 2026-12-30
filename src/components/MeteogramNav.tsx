import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type PointerEvent,
} from "react";
import type { HourlyPoint } from "../types";
import { tr } from "../lib/i18n";

interface Props {
  hourly: HourlyPoint[];
  /** Všechny načtené dny (YYYY-MM-DD), včetně historie. */
  dates: string[];
  /** První zobrazený den a jejich počet. */
  start: string;
  days: number;
  /** Kolik dnů se do grafu na tomhle displeji nejvíc vejde. */
  maxDays: number;
  selected: string;
  today: string;
  /** Krátký název dne („Pá 2.1.“). */
  dayLabel: (date: string) => string;
  onStart: (date: string) => void;
  /** Posun klávesnicí na začátek dat si rovnou řekne o starší týden. */
  onLoadPast?: () => void;
  /** Změna počtu dnů gestem; `start` drží střed okna na místě. */
  onDays: (days: number, start: string) => void;
}

/** Od kolika px tahu jde o posun, ne o klepnutí. */
const DRAG_PX = 4;
/** I úzké okno (2 dny z 100) musí jít chytit prstem. */
const GRAB_PX = 22;
/** Změna vzdálenosti prstů (24 %) nebo kolečka, která přidá či ubere den. */
const PINCH_RATIO = 1.24;
const WHEEL_STEP = 18;
/** Výška kresby přehledu (v jednotkách viewBoxu). */
const VH = 100;

// Přehled všech načtených dnů pod meteogramem. Rámeček ukazuje, který úsek je
// právě v grafu, a tažením se posouvá. Vybraný den a dnešek jsou vyznačené, i
// když jsou zrovna mimo graf.
export default function MeteogramNav({
  hourly,
  dates,
  start,
  days,
  maxDays,
  selected,
  today,
  dayLabel,
  onStart,
  onLoadPast,
  onDays,
}: Props) {
  const total = dates.length;
  const span = Math.min(days, total);
  const maxStart = total - span;
  const startIdx = Math.max(0, dates.indexOf(start));

  const navRef = useRef<HTMLDivElement>(null);
  const trackRef = useRef<HTMLDivElement>(null);
  const drag = useRef<{
    id: number;
    x: number;
    /** Posun prstu proti levému kraji okna (ve dnech). */
    offset: number;
    /** Stisk mimo okno: skočí až při klepnutí nebo vodorovném tahu. */
    outside: boolean;
    moved: boolean;
  } | null>(null);
  // Poloha pod prstem. Graf skáče po celých dnech a překresluje se se zpožděním,
  // rámeček se ale musí hýbat plynule.
  const [pos, setPos] = useState<number | null>(null);
  const [dragging, setDragging] = useState(false);
  const wanted = useRef(startIdx);

  // Graf dohnal cílovou polohu (nebo okno posunul výběr dne) → zase platí on.
  useEffect(() => {
    if (drag.current) return;
    wanted.current = startIdx;
    setPos(null);
  }, [startIdx]);

  const shape = useMemo(() => overview(hourly, dates), [hourly, dates]);

  // Pinch: roztažení prstů rozšíří rámeček (víc dnů), sevření ho zúží. Nativní
  // listenery, protože React touchmove/wheel registruje jako pasivní.
  const resize = (n: number, center: number) => {
    const next = Math.min(maxDays, total, Math.max(1, n));
    if (next === days) return;
    const first = Math.round(center - next / 2);
    onDays(next, dates[Math.min(total - next, Math.max(0, first))]);
  };
  const live = useRef({ days, center: startIdx + span / 2, resize });
  live.current = { days, center: startIdx + span / 2, resize };
  const visible = maxStart > 0;
  useEffect(() => {
    const el = navRef.current;
    if (!el) return;
    let pinch: { dist: number; days: number; center: number } | null = null;
    const distOf = (t: Touch[]) =>
      Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY);

    const onTouch = (e: TouchEvent) => {
      // targetTouches nestačí: jeden prst bývá na rámečku a druhý vedle něj.
      const t = [...e.touches].filter((x) => el.contains(x.target as Node));
      if (t.length !== 2) {
        pinch = null;
        return;
      }
      if (e.cancelable) e.preventDefault();
      if (!pinch) {
        // Rozjeté tažení jedním prstem tím končí.
        drag.current = null;
        setDragging(false);
        setPos(null);
        pinch = {
          dist: Math.max(24, distOf(t)),
          days: live.current.days,
          center: live.current.center,
        };
        return;
      }
      const steps = Math.log(distOf(t) / pinch.dist) / Math.log(PINCH_RATIO);
      live.current.resize(pinch.days + Math.trunc(steps), pinch.center);
    };

    // Trackpad: prohlížeč posílá pinch jako kolečko s ctrlKey.
    let accum = 0;
    // Střed držíme po celé gesto, jinak by se zaokrouhlováním rozjížděl.
    let wheelCenter = 0;
    let wheelAt = -Infinity;
    const onWheel = (e: WheelEvent) => {
      if (!e.ctrlKey) return;
      e.preventDefault();
      if (e.timeStamp - wheelAt > 400) {
        wheelCenter = live.current.center;
        accum = 0;
      }
      wheelAt = e.timeStamp;
      accum += e.deltaY;
      if (Math.abs(accum) < WHEEL_STEP) return;
      live.current.resize(
        live.current.days - Math.sign(accum),
        wheelCenter,
      );
      accum = 0;
    };

    // Safari na Macu by gestem zvětšilo celou stránku.
    const prevent = (e: Event) => e.preventDefault();
    const active = { passive: false };
    el.addEventListener("touchstart", onTouch, active);
    el.addEventListener("touchmove", onTouch, active);
    el.addEventListener("touchend", onTouch);
    el.addEventListener("touchcancel", onTouch);
    el.addEventListener("wheel", onWheel, active);
    el.addEventListener("gesturestart", prevent);
    el.addEventListener("gesturechange", prevent);
    return () => {
      el.removeEventListener("touchstart", onTouch);
      el.removeEventListener("touchmove", onTouch);
      el.removeEventListener("touchend", onTouch);
      el.removeEventListener("touchcancel", onTouch);
      el.removeEventListener("wheel", onWheel);
      el.removeEventListener("gesturestart", prevent);
      el.removeEventListener("gesturechange", prevent);
    };
  }, [visible]);

  if (!visible) return null;

  const left = pos ?? startIdx;
  const pct = (d: number) => `${(d / total) * 100}%`;
  const clamp = (d: number) => Math.min(maxStart, Math.max(0, d));

  const go = (d: number) => {
    const idx = Math.round(clamp(d));
    if (idx === wanted.current) return;
    wanted.current = idx;
    onStart(dates[idx]);
  };

  const dayAt = (clientX: number) => {
    const r = trackRef.current!.getBoundingClientRect();
    return ((clientX - r.left) / r.width) * total;
  };

  const onDown = (e: PointerEvent<HTMLDivElement>) => {
    if (drag.current || (e.pointerType === "mouse" && e.button !== 0)) return;
    // Hned při stisku: ten může zavřít panel v hlavičce a stránku posunout, takže
    // by ukazatel jinak zůstal mimo pruh.
    e.currentTarget.setPointerCapture(e.pointerId);
    const r = trackRef.current!.getBoundingClientRect();
    const at = dayAt(e.clientX);
    const slack = Math.max(0, GRAB_PX - ((span / total) * r.width) / 2);
    const pad = (slack / r.width) * total;
    const outside = at < left - pad || at > left + span + pad;
    drag.current = {
      id: e.pointerId,
      x: e.clientX,
      offset: outside ? span / 2 : at - left,
      outside,
      moved: false,
    };
  };

  const onMove = (e: PointerEvent<HTMLDivElement>) => {
    const d = drag.current;
    if (!d || d.id !== e.pointerId) return;
    if (!d.moved) {
      if (Math.abs(e.clientX - d.x) < DRAG_PX) return;
      d.moved = true;
      setDragging(true);
    }
    const next = clamp(dayAt(e.clientX) - d.offset);
    setPos(next);
    go(next);
  };

  const finish = (e: PointerEvent<HTMLDivElement>, cancelled: boolean) => {
    const d = drag.current;
    if (!d || d.id !== e.pointerId) return;
    drag.current = null;
    setDragging(false);
    if (!d.moved && d.outside && !cancelled) go(dayAt(e.clientX) - span / 2);
    setPos(wanted.current === startIdx ? null : wanted.current);
  };

  const onKey = (e: KeyboardEvent) => {
    const at = wanted.current;
    const to = {
      ArrowLeft: at - 1,
      ArrowDown: at - 1,
      ArrowRight: at + 1,
      ArrowUp: at + 1,
      PageDown: at - span,
      PageUp: at + span,
      Home: 0,
      End: maxStart,
    }[e.key];
    if (to == null) return;
    e.preventDefault();
    // Šipky mimo pruh přepínají vybraný den – tady posouvají jen okno.
    e.stopPropagation();
    go(to);
    if (to <= 0) onLoadPast?.();
  };

  const todayIdx = dates.indexOf(today);
  const selIdx = dates.indexOf(selected);
  const range = `${dayLabel(dates[startIdx])} – ${dayLabel(
    dates[startIdx + span - 1] ?? dates[total - 1],
  )}`;

  return (
    <div className="mg-nav" ref={navRef}>
      <div
        className={`mg-nav-track${dragging ? " dragging" : ""}`}
        ref={trackRef}
        // Klik nesmí vzít pruhu fokus, jinak by šipky přestaly přepínat dny.
        onMouseDown={(e) => e.preventDefault()}
        onPointerDown={onDown}
        onPointerMove={onMove}
        onPointerUp={(e) => finish(e, false)}
        onPointerCancel={(e) => finish(e, true)}
      >
        <div className="mg-nav-bg" aria-hidden="true">
          <svg viewBox={`0 0 ${total} ${VH}`} preserveAspectRatio="none">
            {shape.rain.map((r) => (
              <rect
                key={r.i}
                className="mg-nav-rain"
                x={r.i + 0.12}
                width={0.76}
                y={VH - r.h}
                height={r.h}
              />
            ))}
            <path className="mg-nav-temp" d={shape.temp} />
          </svg>
          <span className="mg-nav-shade" style={{ left: 0, width: pct(left) }} />
          <span
            className="mg-nav-shade"
            style={{ left: pct(left + span), right: 0 }}
          />
          {selIdx >= 0 && (
            <span
              className="mg-nav-sel"
              style={{ left: pct(selIdx), width: pct(1) }}
            />
          )}
          {todayIdx >= 0 && (
            <span className="mg-nav-today" style={{ left: pct(todayIdx + 0.5) }} />
          )}
        </div>
        <div
          className="mg-nav-window"
          style={{ left: pct(left), width: pct(span) }}
          role="slider"
          tabIndex={0}
          aria-label={tr("Zobrazené dny v meteogramu")}
          aria-valuemin={0}
          aria-valuemax={maxStart}
          aria-valuenow={startIdx}
          aria-valuetext={range}
          onKeyDown={onKey}
        >
          <span className="mg-nav-grip" />
        </div>
      </div>
    </div>
  );
}

// Zjednodušená křivka teploty (po 3 hodinách) a denní úhrny srážek.
function overview(hourly: HourlyPoint[], dates: string[]) {
  const index = new Map(dates.map((d, i) => [d, i]));
  const sums = new Array<number>(dates.length).fill(0);
  const temps: { x: number; t: number | null }[] = [];
  let min = Infinity;
  let max = -Infinity;
  for (const h of hourly) {
    const i = index.get(h.time.slice(0, 10));
    if (i == null) continue;
    if (h.precipitation > 0) sums[i] += h.precipitation;
    const hour = Number(h.time.slice(11, 13));
    if (hour % 3) continue;
    const ok = Number.isFinite(h.temperature);
    temps.push({ x: i + (hour + 0.5) / 24, t: ok ? h.temperature : null });
    if (ok) {
      min = Math.min(min, h.temperature);
      max = Math.max(max, h.temperature);
    }
  }
  const range = Math.max(6, max - min);
  let pen = false;
  let temp = "";
  for (const { x, t } of temps) {
    if (t == null) {
      pen = false;
      continue;
    }
    const y = 14 + (1 - (t - min) / range) * 58;
    temp += `${pen ? "L" : "M"}${x.toFixed(2)} ${y.toFixed(1)}`;
    pen = true;
  }
  const rain = sums.flatMap((mm, i) =>
    mm >= 0.1 ? [{ i, h: 6 + Math.min(1, mm / 20) * 44 }] : [],
  );
  return { temp, rain };
}
