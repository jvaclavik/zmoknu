import { useMemo } from "react";
import type { GeoLocation } from "../types";
import { relUpdated, savedAtLabel, todayISO } from "../lib/format";
import { tr } from "../lib/i18n";
import { loadOfflineStore, type SavedForecast } from "../lib/openMeteo";
import { tempColor } from "../lib/tempColor";
import { describeWeather } from "../lib/weatherCodes";
import WeatherIcon from "./WeatherIcon";

interface Props {
  message: string;
  location: GeoLocation;
  onRetry: () => void;
  onOpen: (saved: SavedForecast) => void;
  /** Přepnutí na automatický model, když je zvolený jiný. */
  onAutoModel?: () => void;
}

const samePlace = (a: GeoLocation, b: GeoLocation) =>
  a.latitude.toFixed(3) === b.latitude.toFixed(3) &&
  a.longitude.toFixed(3) === b.longitude.toFixed(3);

const todayOf = (s: SavedForecast) =>
  s.forecast.daily.find(
    (d) => d.time === todayISO(s.forecast.utcOffsetSeconds),
  );

/** Uložené předpovědi: nejdřív pro zobrazené místo, pod ním ostatní. */
export function SavedForecasts({
  location,
  onOpen,
}: {
  location: GeoLocation;
  onOpen: (saved: SavedForecast) => void;
}) {
  // Předpověď, která už nesahá ani do dneška, nemá smysl nabízet.
  const saved = useMemo(
    () =>
      Object.values(loadOfflineStore())
        .filter((s) => s?.forecast?.daily && todayOf(s))
        .sort((a, b) => b.at - a.at),
    [],
  );
  const here = saved.find((s) => samePlace(s.location, location));
  const others = saved.filter((s) => s !== here);

  if (!saved.length)
    return (
      <p className="load-failed-text load-failed-none">
        {tr("Žádná uložená předpověď tu zatím není.")}
      </p>
    );
  return (
    <>
      {here && (
        <>
          <h3 className="load-failed-sub">
            {tr("Uložená předpověď pro toto místo")}
          </h3>
          <SavedRow saved={here} name={location.name} onOpen={onOpen} />
        </>
      )}
      {others.length > 0 && (
        <>
          <h3 className="load-failed-sub">
            {here ? tr("Další uložená místa") : tr("Uložená místa")}
          </h3>
          {others.map((s) => (
            <SavedRow
              key={`${s.location.latitude},${s.location.longitude}`}
              saved={s}
              name={s.location.name}
              onOpen={onOpen}
            />
          ))}
        </>
      )}
    </>
  );
}

/** Místo předpovědi, která se nenačetla: zkusit znovu, nebo otevřít uloženou. */
export default function LoadFailed({
  message,
  location,
  onRetry,
  onOpen,
  onAutoModel,
}: Props) {
  return (
    <main className="content">
      <div className="col-main">
        <section className="card load-failed" role="alert">
          <h2 className="load-failed-title">
            {tr("Předpověď se nepodařilo načíst")}
          </h2>
          <p className="load-failed-text">{tr(message)}</p>
          <div className="load-failed-actions">
            <button type="button" className="load-failed-btn" onClick={onRetry}>
              {tr("Zkusit znovu")}
            </button>
            {onAutoModel && (
              <button
                type="button"
                className="load-failed-btn"
                onClick={onAutoModel}
              >
                {tr("Přepnout na Automaticky")}
              </button>
            )}
          </div>
          <SavedForecasts location={location} onOpen={onOpen} />
        </section>
      </div>
    </main>
  );
}

function SavedRow({
  saved,
  name,
  onOpen,
}: {
  saved: SavedForecast;
  name: string;
  onOpen: (saved: SavedForecast) => void;
}) {
  const day = todayOf(saved);
  const ok = day && Number.isFinite(day.weatherCode);
  return (
    <button
      type="button"
      className="load-failed-row"
      onClick={() => onOpen(saved)}
      title={tr("Zobrazit uloženou předpověď")}
    >
      <WeatherIcon
        kind={ok ? describeWeather(day.weatherCode).icon : "cloudy"}
        isDay
        size={32}
      />
      <span className="load-failed-place">
        <strong>{name}</strong>
        <small>
          {savedAtLabel(saved.at)} ({relUpdated(saved.at, Date.now())})
        </small>
      </span>
      {day && Number.isFinite(day.tempMax) && (
        <span className="load-failed-temp">
          <span style={{ color: tempColor(day.tempMin) }}>
            {Math.round(day.tempMin)}°
          </span>{" "}
          <strong style={{ color: tempColor(day.tempMax) }}>
            {Math.round(day.tempMax)}°
          </strong>
        </span>
      )}
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" aria-hidden="true">
        <path
          d="M9 6l6 6-6 6"
          stroke="currentColor"
          strokeWidth="2.2"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    </button>
  );
}
