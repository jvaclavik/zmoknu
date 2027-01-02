import { useMemo } from "react";
import type { HourlyPoint } from "../types";
import { isoDate, shortDay, zonedNow } from "../lib/format";
import { tr } from "../lib/i18n";
import { fmtSnow, hasSnow, SNOW_STATE, snowInfo } from "../lib/snow";
import InfoHint from "./InfoHint";

interface Props {
  hourly: HourlyPoint[];
  date: string;
  utcOffset?: number;
  elevation?: number;
}

/** Stav sněhu: dnes k aktuální hodině, jiné dny k poledni. Bez sněhu se skryje. */
export default function SnowCard({ hourly, date, utcOffset, elevation }: Props) {
  const now = zonedNow(utcOffset);
  const isToday = date === isoDate(now);
  const hour = isToday ? String(now.getHours()).padStart(2, "0") : "12";
  const at = `${date}T${hour}`;

  const info = useMemo(() => {
    const from = hourly.findIndex((p) => p.time.slice(0, 13) === at);
    if (from < 0 || !hasSnow(hourly.slice(Math.max(0, from - 23)))) return null;
    return snowInfo(hourly, at);
  }, [hourly, at]);
  if (!info) return null;

  const { depth, depth72, peak } = info;
  const state = info.state ? SNOW_STATE[info.state] : null;
  const diff =
    depth != null && depth72 != null
      ? Math.round(depth72) - Math.round(depth)
      : null;

  return (
    <section className="card snow-card">
      <h2 className="card-title">
        {tr("Stav sněhu")}
        <InfoHint label={tr("Odkud je stav sněhu")} wide>
          <p>
            {tr(
              "Výška sněhu je odhad předpovědního modelu, ne měření. Na hřebenech, v závětří a na sjezdovkách může být výrazně jiná."
            )}
          </p>
          <p>
            {tr(
              "Jestli je sníh prašan, mokrý nebo zmrzlý, odhadujeme z teplot a nového sněhu za posledních 24 hodin. Nejde o lavinovou předpověď."
            )}
          </p>
        </InfoHint>
      </h2>
      <div className="snow-main">
        <strong className="snow-depth">
          {fmtSnow(depth)}
          {depth != null && <small> cm</small>}
        </strong>
        <div className="snow-text">
          <strong>{state ? tr(state.label) : tr("Výška není známá")}</strong>
          <span>
            {state
              ? tr(state.note)
              : tr("Zvolený model výšku sněhu nedodává, jen nový sníh.")}
          </span>
          <span className="snow-when">
            {isToday ? tr("teď") : `${shortDay(date)} 12:00`}
            {elevation != null &&
              ` · ${tr("{n} m n. m.", { n: Math.round(elevation) })}`}
          </span>
        </div>
      </div>
      <div className="snow-tiles">
        <Tile
          label={tr("Nový za 24 h")}
          value={`${fmtSnow(info.new24)} cm`}
        />
        <Tile
          label={tr("Napadne do 3 dnů")}
          value={`${fmtSnow(info.next72)} cm`}
        />
        {diff != null && (
          <Tile
            label={tr("Výška za 3 dny")}
            value={`${fmtSnow(depth72)} cm`}
            note={
              diff === 0
                ? tr("beze změny")
                : `${diff > 0 ? "+" : "−"}${Math.abs(diff)} cm`
            }
          />
        )}
        {peak && peak.cm >= 1 && (
          <Tile
            label={tr("Nejvíc v předpovědi")}
            value={`${fmtSnow(peak.cm)} cm`}
            note={`${shortDay(peak.date)} ${Number(
              peak.date.slice(8, 10)
            )}. ${Number(peak.date.slice(5, 7))}.`}
          />
        )}
      </div>
    </section>
  );
}

function Tile({
  label,
  value,
  note,
}: {
  label: string;
  value: string;
  note?: string;
}) {
  return (
    <div className="dd-tile">
      <span className="dd-tile-label">{label}</span>
      <span className="dd-tile-value">{value}</span>
      <span className="dd-tile-note">{note ?? "\u00a0"}</span>
    </div>
  );
}
