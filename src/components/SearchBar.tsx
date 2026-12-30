import posthog from "posthog-js";
import {
  lazy,
  Suspense,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { createPortal } from "react-dom";
import { tr } from "../lib/i18n";
import { reverseGeocode, searchLocations } from "../lib/openMeteo";
import { useBodyScrollLock } from "../lib/scrollLock";
import type { GeoLocation } from "../types";
import { sameLocation } from "./FavoritesBar";
import LocationArrowGlyph from "./LocationArrowGlyph";
import type { MapPreviewHandle } from "./MapPicker";
// MapLibre načteme až při prvním použití náhledu nebo výběru na mapě.
const loadMapPicker = () => import("./MapPicker");
const MapPicker = lazy(loadMapPicker);
const MapPreview = lazy(() =>
  loadMapPicker().then(({ MapPreview }) => ({ default: MapPreview }))
);

interface LocationItem {
  key: string;
  location: GeoLocation;
  run: () => void;
}

interface MapTarget {
  initial: { lat: number; lon: number };
  initialZoom?: number;
  source?: Pick<LocationItem, "key" | "location">;
}

const PREVIEW_SHOW_DELAY = 100;
const PREVIEW_HIDE_DELAY = 500;

// Rozpozná zadané GPS souřadnice ve formátu „lat, lon" (desetinné stupně),
// volitelně s příponou N/S/E/W. Vrací null, když to souřadnice nejsou.
function parseCoords(q: string): { lat: number; lon: number } | null {
  const s = q.trim().replace(/°/g, "");
  const m = s.match(
    /^(-?\d{1,3}(?:\.\d+)?)\s*([NS])?\s*[, ]\s*(-?\d{1,3}(?:\.\d+)?)\s*([EW])?$/i
  );
  if (!m) return null;
  let lat = parseFloat(m[1]);
  let lon = parseFloat(m[3]);
  const latH = m[2]?.toUpperCase();
  const lonH = m[4]?.toUpperCase();
  if (latH === "S") lat = -Math.abs(lat);
  else if (latH === "N") lat = Math.abs(lat);
  if (lonH === "W") lon = -Math.abs(lon);
  else if (lonH === "E") lon = Math.abs(lon);
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null;
  if (lat < -90 || lat > 90 || lon < -180 || lon > 180) return null;
  return { lat, lon };
}

function coordLabel(lat: number, lon: number): string {
  return `${lat.toFixed(4)}, ${lon.toFixed(4)}`;
}

function favKey(f: GeoLocation): string {
  return `${f.latitude},${f.longitude}`;
}

function resultKey(location: GeoLocation): string {
  return `r-${location.id}-${favKey(location)}`;
}

interface Props {
  open: boolean;
  onClose: () => void;
  current: GeoLocation | null;
  followLocation?: boolean;
  elevation?: number | null;
  onSelect: (loc: GeoLocation) => void;
  onLocate: () => void;
  locating: boolean;
  favorites: GeoLocation[];
  isCurrentFav: boolean;
  onToggleCurrent: () => void;
  onToggleFavorite: (loc: GeoLocation) => void;
  onRemove: (loc: GeoLocation) => void;
  onRename: (loc: GeoLocation, name: string) => void;
  history: GeoLocation[];
  onPushHistory: (loc: GeoLocation) => void;
  onClearHistory: () => void;
  title?: string;
}

export default function SearchBar({
  open,
  onClose,
  current,
  followLocation = false,
  elevation = null,
  onSelect,
  onLocate,
  locating,
  favorites,
  isCurrentFav,
  onToggleCurrent,
  onToggleFavorite,
  onRemove,
  onRename,
  history,
  onPushHistory,
  onClearHistory,
  title,
}: Props) {
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<GeoLocation[]>([]);
  const [loading, setLoading] = useState(false);
  const [mapTarget, setMapTarget] = useState<MapTarget | null>(null);
  const [preview, setPreview] = useState<{ key: string; pinned: boolean } | null>(
    null
  );
  // Právě přejmenovávané oblíbené místo (klíč lat,lon) + rozepsaný název.
  const [editingFav, setEditingFav] = useState<string | null>(null);
  const [editName, setEditName] = useState("");
  const inputRef = useRef<HTMLInputElement>(null);
  const sheetRef = useRef<HTMLDivElement>(null);
  const bodyRef = useRef<HTMLDivElement>(null);
  const previewRef = useRef<HTMLDivElement>(null);
  const previewMapRef = useRef<MapPreviewHandle>(null);
  const previewButtonRef = useRef<HTMLButtonElement>(null);
  const previewPinRef = useRef<HTMLSpanElement>(null);
  const mapButtonRef = useRef<HTMLButtonElement>(null);
  const previewTimer = useRef<number>();
  const restoreMapFocus = useRef<"preview" | "toolbar" | null>(null);
  const previewId = useId();
  // Klávesová navigace (šipky nahoru/dolů + Enter) v seznamu míst.
  const [activeKey, setActiveKey] = useState<string | null>(null);

  const coords = parseCoords(query);

  useEffect(() => {
    if (query.trim().length < 2 || parseCoords(query)) {
      setResults([]);
      setLoading(false);
      return;
    }
    setLoading(true);
    let cancelled = false;
    const t = setTimeout(async () => {
      try {
        const r = await searchLocations(query);
        if (cancelled) return;
        setResults(r);
        posthog.capture("location_searched", { results_count: r.length });
      } catch {
        if (!cancelled) setResults([]);
      } finally {
        if (!cancelled) setLoading(false);
      }
    }, 300);
    return () => {
      cancelled = true;
      clearTimeout(t);
    };
  }, [query]);

  // Po otevření panelu zaměříme input a vyčistíme starý dotaz. Na dotykových
  // zařízeních fokus vynecháme, ať hned nevyskočí klávesnice – na desktopu ho
  // ponecháme pro rychlé psaní.
  useEffect(() => {
    if (open) {
      const coarse = window.matchMedia?.("(pointer: coarse)").matches;
      if (!coarse) inputRef.current?.focus();
    } else {
      setQuery("");
      setResults([]);
      setMapTarget(null);
      restoreMapFocus.current = null;
    }
  }, [open]);

  useEffect(() => {
    setPreview(null);
    return () => window.clearTimeout(previewTimer.current);
  }, [open, query]);

  useLayoutEffect(() => {
    if (!open) return;
    if (sheetRef.current) sheetRef.current.inert = mapTarget != null;
    if (mapTarget || !restoreMapFocus.current) return;
    const trigger =
      restoreMapFocus.current === "preview"
        ? previewButtonRef.current ?? inputRef.current
        : mapButtonRef.current;
    restoreMapFocus.current = null;
    trigger?.focus({ preventScroll: true });
  }, [open, mapTarget]);

  // Při změně dotazu / výsledků / otevření zrušíme zvýraznění.
  useEffect(() => {
    setActiveKey(null);
  }, [query, results, open]);

  // Zvýrazněnou položku doscrollujeme do viditelné oblasti.
  useEffect(() => {
    if (!activeKey) return;
    bodyRef.current
      ?.querySelector(".nav-active")
      ?.scrollIntoView({ block: "nearest" });
  }, [activeKey]);

  // Zamkni scroll pozadí (spolehlivě i na iOS) + zavírání klávesou Escape.
  useBodyScrollLock(open);

  // iOS: i při zamčeném body se tažení mimo seznam „přelije" na stránku a rozbije
  // header. Povolíme tažení jen uvnitř scrollovatelného seznamu (a jen když má
  // co scrollovat), jinak touchmove zrušíme. Když je otevřená mapa, nezasahujeme
  // (mapa si musí ponechat vlastní gesta).
  useEffect(() => {
    if (!open || mapTarget) return;
    const onTouchMove = (e: TouchEvent) => {
      const scroller = bodyRef.current;
      if (scroller && scroller.contains(e.target as Node)) {
        if (scroller.scrollHeight > scroller.clientHeight) return;
      }
      e.preventDefault();
    };
    document.addEventListener("touchmove", onTouchMove, { passive: false });
    return () => document.removeEventListener("touchmove", onTouchMove);
  }, [open, mapTarget]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      if (mapTarget) {
        setMapTarget(null);
        return;
      }
      // Během přejmenování Escape zruší jen editaci, ne celý panel.
      if (editingFav) {
        setEditingFav(null);
        return;
      }
      onClose();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open, onClose, editingFav, mapTarget]);

  function pick(loc: GeoLocation) {
    posthog.capture("location_selected", {
      location_name: loc.name,
      method: "search",
    });
    onPushHistory(loc);
    onSelect(loc);
    onClose();
  }

  async function pickCoords(lat: number, lon: number) {
    let name = coordLabel(lat, lon);
    try {
      const rev = await reverseGeocode(lat, lon);
      if (rev && rev !== "Moje poloha") name = rev;
    } catch {
      /* název necháme jako souřadnice */
    }
    const loc: GeoLocation = { name, latitude: lat, longitude: lon };
    posthog.capture("location_selected", {
      location_name: loc.name,
      method: "coordinates",
    });
    onPushHistory(loc);
    onSelect(loc);
    setMapTarget(null);
    onClose();
  }

  const startRename = (f: GeoLocation) => {
    setEditingFav(favKey(f));
    setEditName(f.name);
  };
  const cancelRename = () => setEditingFav(null);
  const saveRename = (f: GeoLocation) => {
    const name = editName.trim();
    if (name && name !== f.name) onRename(f, name);
    setEditingFav(null);
  };

  const isSearching = query.trim().length >= 2;
  // Historie bez aktuálního místa (to je zobrazené výš samostatně).
  // Při „Moje poloha" necháme pojmenované místo v historii (Praha, Berlín…),
  // ať jde offline vybrat i když je to právě aktuální GPS.
  const recent = history.filter(
    (h) => followLocation || !(current && sameLocation(h, current))
  );

  // Plochý seznam vybíratelných položek ve stejném pořadí, jak jsou vykreslené.
  const navItems: LocationItem[] = [];
  if (isSearching && coords) {
    navItems.push({
      key: "coords",
      location: {
        latitude: coords.lat,
        longitude: coords.lon,
        name: coordLabel(coords.lat, coords.lon),
      },
      run: () => pickCoords(coords.lat, coords.lon),
    });
  } else if (isSearching) {
    results.forEach((r) =>
      navItems.push({ key: resultKey(r), location: r, run: () => pick(r) })
    );
  } else {
    if (current) {
      navItems.push({ key: "current", location: current, run: onClose });
    }
    recent.forEach((h) =>
      navItems.push({
        key: `h-${favKey(h)}`,
        location: h,
        run: () => pick(h),
      })
    );
    favorites.forEach((f) => {
      const key = favKey(f);
      if (key !== editingFav) {
        navItems.push({ key, location: f, run: () => pick(f) });
      }
    });
  }

  const previewItem = navItems.find((item) => item.key === preview?.key);
  const hasPreviewItem = previewItem != null;
  useEffect(() => {
    if (preview && !hasPreviewItem) setPreview(null);
  }, [preview, hasPreviewItem]);

  useLayoutEffect(() => {
    if (preview?.pinned) {
      bodyRef.current
        ?.querySelector('.locpick-preview-toggle[aria-expanded="true"]')
        ?.scrollIntoView({ block: "nearest" });
    }
  }, [preview]);

  if (!open) return null;

  function showPreview(key: string, delayed = false) {
    window.clearTimeout(previewTimer.current);
    const show = () => {
      setPreview((previous) =>
        previous?.key === key ? previous : { key, pinned: false }
      );
    };
    if (delayed && !previewItem) {
      previewTimer.current = window.setTimeout(show, PREVIEW_SHOW_DELAY);
    } else {
      show();
    }
  }

  function hidePreview() {
    if (mapTarget) return;
    window.clearTimeout(previewTimer.current);
    if (preview && !preview.pinned) {
      previewTimer.current = window.setTimeout(
        () => setPreview(null),
        PREVIEW_HIDE_DELAY
      );
    }
  }

  function openMap(item?: LocationItem) {
    if (item) {
      showPreview(item.key);
    } else {
      window.clearTimeout(previewTimer.current);
      setPreview((previous) => (previous?.pinned ? previous : null));
    }
    restoreMapFocus.current = item ? "preview" : "toolbar";
    const view =
      item && item.key === previewItem?.key
        ? previewMapRef.current?.getView()
        : null;
    // Posunutý náhled už neukazuje na původní místo – velká mapa naváže tam,
    // kde uživatel skončil, a potvrzení vezme souřadnice.
    if (view?.moved) {
      setMapTarget({ initial: view.center, initialZoom: view.zoom });
      return;
    }
    setMapTarget({
      initial: {
        lat: item?.location.latitude ?? current?.latitude ?? 49.82,
        lon: item?.location.longitude ?? current?.longitude ?? 15.47,
      },
      initialZoom: view?.zoom,
      source: item && { key: item.key, location: item.location },
    });
  }

  function confirmMap(lat: number, lon: number, atInitialCenter: boolean) {
    const source = mapTarget?.source;
    if (!source || !atInitialCenter) {
      return pickCoords(lat, lon);
    }
    if (source.key === "coords") {
      return pickCoords(source.location.latitude, source.location.longitude);
    }
    if (source.key === "current") {
      onClose();
      return;
    }
    pick(source.location);
  }

  function previewRow(key: string): React.HTMLAttributes<HTMLElement> {
    return {
      onPointerEnter: (e) => {
        // Se stisknutým tlačítkem uživatel právě táhne mapu náhledu.
        if (e.pointerType !== "touch" && !e.buttons) showPreview(key, true);
      },
      onPointerLeave: (e) => {
        if (
          e.pointerType !== "touch" &&
          !e.currentTarget.querySelector(":focus-visible") &&
          !previewRef.current?.querySelector(":focus-visible")
        ) {
          hidePreview();
        }
      },
      onFocus: (e) => {
        if (e.target.matches(".locpick-pick:focus-visible")) showPreview(key);
      },
      onBlur: (e) => {
        if (!e.currentTarget.contains(e.relatedTarget)) hidePreview();
      },
      onKeyDown: (e) => {
        if (e.key !== "Enter" || !e.shiftKey) return;
        const item = navItems.find((entry) => entry.key === key);
        if (!item) return;
        e.preventDefault();
        openMap(item);
      },
    };
  }

  function touchPreviewButton(key: string, name: string) {
    const label = tr("Náhled mapy pro {name}", { name });
    return (
      <button
        type="button"
        className="locpick-mapbtn locpick-preview-toggle"
        aria-label={label}
        aria-expanded={previewItem?.key === key}
        aria-controls={previewId}
        onClick={() => {
          window.clearTimeout(previewTimer.current);
          setPreview((previous) =>
            previous?.key === key ? null : { key, pinned: true }
          );
        }}
      >
        <MapGlyph />
      </button>
    );
  }

  const navCls = (key: string) => (activeKey === key ? " nav-active" : "");

  const onSearchKey = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (navItems.length === 0) return;
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      const idx = navItems.findIndex((n) => n.key === activeKey);
      const next = e.key === "ArrowDown" ? idx + 1 : idx - 1;
      const item = navItems[Math.min(navItems.length - 1, Math.max(0, next))];
      setActiveKey(item.key);
      showPreview(item.key);
    } else if (e.key === "Enter") {
      e.preventDefault();
      const item = navItems.find((n) => n.key === activeKey) ?? navItems[0];
      if (e.shiftKey) openMap(item);
      else item.run();
    }
  };

  return createPortal(
    <div
      className="locpick"
      role={mapTarget ? undefined : "dialog"}
      aria-modal={mapTarget ? undefined : true}
      aria-labelledby={mapTarget ? undefined : `${previewId}-title`}
    >
      <button
        type="button"
        className="locpick-backdrop"
        aria-label={tr("Zavřít")}
        disabled={mapTarget != null}
        aria-hidden={mapTarget ? true : undefined}
        onClick={onClose}
      />
      <div className="locpick-sheet" ref={sheetRef}>
        <div className="locpick-head">
          <h2 className="locpick-title" id={`${previewId}-title`}>
            {title ?? tr("Vybrat místo")}
          </h2>
          <button
            type="button"
            className="locpick-close"
            onClick={onClose}
            aria-label={tr("Zavřít")}
          >
            <CloseX />
          </button>
        </div>

        <div className="locpick-search">
          <SearchGlyph />
          <input
            ref={inputRef}
            type="text"
            value={query}
            placeholder={tr("Adresa, vrchol nebo GPS…")}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={onSearchKey}
            onBlur={hidePreview}
            aria-label={tr("Hledat město")}
            aria-keyshortcuts="Shift+Enter"
          />
          {query && (
            <button
              type="button"
              className="locpick-clear"
              onClick={() => {
                setQuery("");
                inputRef.current?.focus();
              }}
              aria-label={tr("Vymazat")}
            >
              <CloseX />
            </button>
          )}
          <div className="locpick-search-actions">
            <button
              type="button"
              className="locpick-mapbtn"
              ref={mapButtonRef}
              onClick={() => openMap()}
              aria-label={tr("Vybrat na mapě")}
              title={tr("Vybrat na mapě")}
            >
              <MapGlyph />
            </button>
            <button
              type="button"
              className={`locpick-locatebtn${followLocation ? " on" : ""}`}
              onClick={onLocate}
              disabled={locating}
              aria-label={tr("Použít moji polohu")}
              title={
                locating ? tr("Zjišťuji polohu…") : tr("Použít moji polohu")
              }
            >
              {locating ? <span className="spinner" /> : <LocationArrowGlyph />}
            </button>
          </div>
        </div>

        <div className="locpick-body" ref={bodyRef}>
          {isSearching && coords ? (
            <section className="locpick-section">
              <div className="locpick-label">{tr("GPS souřadnice")}</div>
              <ul className="locpick-list">
                <li
                  className={`locpick-row${navCls("coords")}`}
                  {...previewRow("coords")}
                >
                  <button
                    type="button"
                    className="locpick-pick"
                    aria-keyshortcuts="Shift+Enter"
                    onClick={() => pickCoords(coords.lat, coords.lon)}
                  >
                    <PinGlyph />
                    <span className="locpick-rowtext">
                      <span className="locpick-name">
                        {coordLabel(coords.lat, coords.lon)}
                      </span>
                      <span className="locpick-meta">
                        {tr("Zobrazit počasí pro tyto souřadnice")}
                      </span>
                    </span>
                  </button>
                  {touchPreviewButton("coords", coordLabel(coords.lat, coords.lon))}
                </li>
              </ul>
            </section>
          ) : isSearching ? (
            <section className="locpick-section">
              <div className="locpick-label">
                {loading ? tr("Hledám…") : tr("Výsledky")}
              </div>
              {results.length > 0 ? (
                <ul className="locpick-list">
                  {results.map((r) => {
                    const fav = favorites.some((f) => sameLocation(f, r));
                    return (
                      <li
                        key={resultKey(r)}
                        className={`locpick-row${navCls(resultKey(r))}`}
                        {...previewRow(resultKey(r))}
                      >
                        <button
                          type="button"
                          className="locpick-pick"
                          aria-keyshortcuts="Shift+Enter"
                          onClick={() => pick(r)}
                        >
                          {r.kind === "peak" ? <PeakGlyph /> : <PinGlyph />}
                          <span className="locpick-rowtext">
                            <span className="locpick-name">{r.name}</span>
                            <span className="locpick-meta">
                              {[
                                r.kind === "peak" ? tr("vrchol") : null,
                                r.admin1,
                                r.country,
                              ]
                                .filter(Boolean)
                                .join(", ")}
                            </span>
                          </span>
                        </button>
                        {touchPreviewButton(resultKey(r), r.name)}
                        <button
                          type="button"
                          className={`locpick-star ${fav ? "on" : ""}`}
                          onClick={() => onToggleFavorite(r)}
                          aria-label={
                            fav
                              ? tr("Odebrat z oblíbených")
                              : tr("Přidat do oblíbených")
                          }
                          title={
                            fav
                              ? tr("Odebrat z oblíbených")
                              : tr("Přidat do oblíbených")
                          }
                        >
                          <StarGlyph filled={fav} />
                        </button>
                      </li>
                    );
                  })}
                </ul>
              ) : (
                !loading && (
                  <div className="locpick-empty">{tr("Nic nenalezeno")}</div>
                )
              )}
            </section>
          ) : (
            <>
              {current && (
                <section className="locpick-section">
                  <div className="locpick-label">{tr("Aktuální místo")}</div>
                  <div
                    className={`locpick-row${navCls("current")}`}
                    {...previewRow("current")}
                  >
                    <button
                      type="button"
                      className="locpick-pick"
                      aria-keyshortcuts="Shift+Enter"
                      onClick={onClose}
                    >
                      <PinGlyph active />
                      <span className="locpick-rowtext">
                        <span className="locpick-name">
                          {followLocation ? (
                            <>
                              <span>{current.name}</span>
                              <LocationArrowGlyph
                                size={14}
                                className="locpick-locicon"
                              />
                            </>
                          ) : (
                            current.name
                          )}
                        </span>
                        <span className="locpick-meta">
                          {[
                            [current.admin1, current.country]
                              .filter(Boolean)
                              .join(", "),
                            elevation != null && Number.isFinite(elevation)
                              ? tr("{n} m n. m.", {
                                  n: Math.round(elevation),
                                })
                              : null,
                          ]
                            .filter(Boolean)
                            .join(" · ")}
                        </span>
                      </span>
                    </button>
                    {touchPreviewButton("current", current.name)}
                    <button
                      type="button"
                      className={`locpick-star ${isCurrentFav ? "on" : ""}`}
                      onClick={onToggleCurrent}
                      aria-label={
                        isCurrentFav
                          ? tr("Odebrat z oblíbených")
                          : tr("Přidat do oblíbených")
                      }
                      title={
                        isCurrentFav
                          ? tr("Odebrat z oblíbených")
                          : tr("Přidat do oblíbených")
                      }
                    >
                      <StarGlyph filled={isCurrentFav} />
                    </button>
                  </div>
                </section>
              )}

              {recent.length > 0 && (
                <section className="locpick-section">
                  <div className="locpick-label locpick-label-row">
                    <span>{tr("Naposledy hledané")}</span>
                    <button
                      type="button"
                      className="locpick-clearall"
                      onClick={onClearHistory}
                    >
                      {tr("Vymazat")}
                    </button>
                  </div>
                  <ul className="locpick-list">
                    {recent.map((h) => {
                      const fav = favorites.some((f) => sameLocation(f, h));
                      return (
                        <li
                          key={`h-${favKey(h)}`}
                          className={`locpick-row${navCls(`h-${favKey(h)}`)}`}
                          {...previewRow(`h-${favKey(h)}`)}
                        >
                          <button
                            type="button"
                            className="locpick-pick"
                            aria-keyshortcuts="Shift+Enter"
                            onClick={() => pick(h)}
                          >
                            <ClockGlyph />
                            <span className="locpick-rowtext">
                              <span className="locpick-name">{h.name}</span>
                              <span className="locpick-meta">
                                {[h.admin1, h.country]
                                  .filter(Boolean)
                                  .join(", ")}
                              </span>
                            </span>
                          </button>
                          {touchPreviewButton(`h-${favKey(h)}`, h.name)}
                          <button
                            type="button"
                            className={`locpick-star ${fav ? "on" : ""}`}
                            onClick={() => onToggleFavorite(h)}
                            aria-label={
                              fav
                                ? tr("Odebrat z oblíbených")
                                : tr("Přidat do oblíbených")
                            }
                            title={
                              fav
                                ? tr("Odebrat z oblíbených")
                                : tr("Přidat do oblíbených")
                            }
                          >
                            <StarGlyph filled={fav} />
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                </section>
              )}

              <section className="locpick-section">
                <div className="locpick-label">{tr("Oblíbená místa")}</div>
                {favorites.length > 0 ? (
                  <ul className="locpick-list">
                    {favorites.map((f) => {
                      const active = current ? sameLocation(f, current) : false;
                      const editing = editingFav === favKey(f);
                      return (
                        <li
                          key={favKey(f)}
                          className={`locpick-row${navCls(favKey(f))}`}
                          {...(editing ? {} : previewRow(favKey(f)))}
                        >
                          {editing ? (
                            <div className="locpick-rename">
                              <StarGlyph filled />
                              <input
                                className="locpick-rename-input"
                                value={editName}
                                autoFocus
                                onChange={(e) => setEditName(e.target.value)}
                                onKeyDown={(e) => {
                                  if (e.key === "Enter") saveRename(f);
                                }}
                                aria-label={tr("Nový název")}
                              />
                              <button
                                type="button"
                                className="locpick-rename-ok"
                                onClick={() => saveRename(f)}
                                aria-label={tr("Uložit")}
                                title={tr("Uložit")}
                              >
                                <CheckGlyph />
                              </button>
                              <button
                                type="button"
                                className="locpick-remove"
                                onClick={cancelRename}
                                aria-label={tr("Zrušit úpravu")}
                                title={tr("Zrušit úpravu")}
                              >
                                <CloseX />
                              </button>
                            </div>
                          ) : (
                            <>
                              <button
                                type="button"
                                className={`locpick-pick ${
                                  active ? "active" : ""
                                }`}
                                aria-keyshortcuts="Shift+Enter"
                                onClick={() => pick(f)}
                              >
                                <StarGlyph filled />
                                <span className="locpick-rowtext">
                                  <span className="locpick-name">{f.name}</span>
                                </span>
                              </button>
                              {touchPreviewButton(favKey(f), f.name)}
                              <button
                                type="button"
                                className="locpick-edit"
                                onClick={() => startRename(f)}
                                aria-label={tr("Přejmenovat {name}", {
                                  name: f.name,
                                })}
                                title={tr("Přejmenovat")}
                              >
                                <PencilGlyph />
                              </button>
                              <button
                                type="button"
                                className="locpick-remove"
                                onClick={() => onRemove(f)}
                                aria-label={tr("Odebrat {name}", {
                                  name: f.name,
                                })}
                                title={tr("Odebrat {name}", { name: f.name })}
                              >
                                <CloseX />
                              </button>
                            </>
                          )}
                        </li>
                      );
                    })}
                  </ul>
                ) : (
                  <div className="locpick-empty">
                    {tr("Zatím žádná. Vyhledej místo a přidej ho hvězdičkou.")}
                  </div>
                )}
              </section>
            </>
          )}
        </div>
        <div
          className={`locpick-preview${previewItem ? " is-visible" : ""}`}
          ref={previewRef}
          id={previewId}
          onPointerEnter={(e) => {
            if (e.pointerType !== "touch") {
              window.clearTimeout(previewTimer.current);
            }
          }}
          onPointerLeave={(e) => {
            if (
              e.pointerType !== "touch" &&
              !e.buttons &&
              !e.currentTarget.querySelector(":focus-visible")
            ) {
              hidePreview();
            }
          }}
          onFocus={() => window.clearTimeout(previewTimer.current)}
          onBlur={(e) => {
            if (!e.currentTarget.contains(e.relatedTarget)) hidePreview();
          }}
        >
          {previewItem && (
            <>
              <button
                type="button"
                className="locpick-preview-open"
                ref={previewButtonRef}
                aria-label={tr("Otevřít mapu pro {name}", {
                  name: previewItem.location.name,
                })}
                onClick={() => openMap(previewItem)}
              >
                <span
                  className="mappick-crosshair"
                  ref={previewPinRef}
                  aria-hidden="true"
                >
                  <PinGlyph active />
                </span>
              </button>
              {!mapTarget && (
                <Suspense fallback={null}>
                  <MapPreview
                    ref={previewMapRef}
                    locationKey={previewItem.key}
                    lat={previewItem.location.latitude}
                    lon={previewItem.location.longitude}
                    pinRef={previewPinRef}
                    onOpen={() => openMap(previewItem)}
                  />
                </Suspense>
              )}
            </>
          )}
        </div>
      </div>

      {mapTarget && (
        <Suspense fallback={null}>
          <MapPicker
            open
            initial={mapTarget.initial}
            fromPreview={mapTarget.source != null}
            initialZoom={mapTarget.initialZoom}
            onCancel={() => setMapTarget(null)}
            onConfirm={confirmMap}
          />
        </Suspense>
      )}
    </div>,
    document.body
  );
}

function MapGlyph() {
  return (
    <svg
      width="18"
      height="18"
      viewBox="0 0 24 24"
      fill="none"
      aria-hidden="true"
    >
      <path
        d="M9 3 3 5v16l6-2 6 2 6-2V3l-6 2-6-2z"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinejoin="round"
      />
      <path
        d="M9 3v16M15 5v16"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function CloseX() {
  return (
    <svg
      width="18"
      height="18"
      viewBox="0 0 24 24"
      fill="none"
      aria-hidden="true"
    >
      <line
        x1="6"
        y1="6"
        x2="18"
        y2="18"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
      />
      <line
        x1="18"
        y1="6"
        x2="6"
        y2="18"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
      />
    </svg>
  );
}

function PeakGlyph() {
  return (
    <svg
      width="18"
      height="18"
      viewBox="0 0 24 24"
      fill="none"
      aria-hidden="true"
    >
      <path
        d="M3 19h18L14.2 6.8a1.2 1.2 0 0 0-2.1 0L9.5 12 7.6 9.4a1.1 1.1 0 0 0-1.8 0L3 19z"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function PinGlyph({ active = false }: { active?: boolean }) {
  return (
    <svg
      width="18"
      height="18"
      viewBox="0 0 24 24"
      fill="none"
      aria-hidden="true"
    >
      <path
        d="M12 21s7-6.2 7-11a7 7 0 1 0-14 0c0 4.8 7 11 7 11z"
        fill={active ? "currentColor" : "none"}
        stroke="currentColor"
        strokeWidth="2"
        strokeLinejoin="round"
      />
      <circle
        cx="12"
        cy="10"
        r="2.5"
        fill={active ? "#fff" : "none"}
        stroke="currentColor"
        strokeWidth="2"
      />
    </svg>
  );
}

function ClockGlyph() {
  return (
    <svg
      width="18"
      height="18"
      viewBox="0 0 24 24"
      fill="none"
      aria-hidden="true"
    >
      <circle cx="12" cy="12" r="8.5" stroke="currentColor" strokeWidth="2" />
      <path
        d="M12 7.5V12l3 2"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function SearchGlyph() {
  return (
    <svg
      width="18"
      height="18"
      viewBox="0 0 24 24"
      fill="none"
      aria-hidden="true"
    >
      <circle cx="11" cy="11" r="7" stroke="currentColor" strokeWidth="2" />
      <line
        x1="16.5"
        y1="16.5"
        x2="21"
        y2="21"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
      />
    </svg>
  );
}

function StarGlyph({ filled }: { filled: boolean }) {
  return (
    <svg width="15" height="15" viewBox="0 0 24 24" aria-hidden="true">
      <path
        d="M12 2.5l2.9 6 6.6.9-4.8 4.6 1.2 6.5L12 17.9 6.1 20.5l1.2-6.5L2.5 9.4l6.6-.9z"
        fill={filled ? "#ffd166" : "none"}
        stroke={filled ? "#ffd166" : "currentColor"}
        strokeWidth="1.8"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function PencilGlyph() {
  return (
    <svg
      width="17"
      height="17"
      viewBox="0 0 24 24"
      fill="none"
      aria-hidden="true"
    >
      <path
        d="M4 20h4L18.5 9.5a2.1 2.1 0 0 0-3-3L5 17v3z"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function CheckGlyph() {
  return (
    <svg
      width="18"
      height="18"
      viewBox="0 0 24 24"
      fill="none"
      aria-hidden="true"
    >
      <path
        d="M5 12.5l4.5 4.5L19 7"
        stroke="currentColor"
        strokeWidth="2.2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}
