import posthog from "posthog-js";
import type { CSSProperties, ReactNode } from "react";
import {
  Fragment,
  lazy,
  memo,
  Suspense,
  useCallback,
  useDeferredValue,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import BioForecast from "./components/BioForecast";
import Climate from "./components/Climate";
import CustomizeContent, {
  type WidgetDef,
} from "./components/CustomizeContent";
import DayDetails from "./components/DayDetails";
import DaySelector from "./components/DaySelector";
import Donate from "./components/Donate";
import { sameLocation } from "./components/FavoritesBar";
import HourlyForecast from "./components/HourlyForecast";
import InstallHint from "./components/InstallHint";
import LocationArrowGlyph from "./components/LocationArrowGlyph";
import Meteogram from "./components/Meteogram";
import SnowCard from "./components/SnowCard";
import NotifySettings from "./components/NotifySettings";
import RadarErrorBoundary from "./components/RadarErrorBoundary";
import ReloadPrompt from "./components/ReloadPrompt";
import SearchBar from "./components/SearchBar";
import Skeleton from "./components/Skeleton";
import LoadFailed, { SavedForecasts } from "./components/LoadFailed";
import Modal from "./components/Modal";
import SmartSummary from "./components/SmartSummary";
import WeatherAlerts from "./components/WeatherAlerts";
import Webcams from "./components/Webcams";
import WhatToWear from "./components/WhatToWear";
import { fetchAirQuality, type AirByDate } from "./lib/airQuality";
import {
  dayHeader,
  isoDate,
  locDate,
  relUpdated,
  savedAtLabel,
  todayISO,
} from "./lib/format";
import { tr, useLang } from "./lib/i18n";
import { isLowMemoryClient } from "./lib/lowMemory";
import { DEFAULT_MODEL, modelLabel, WEATHER_MODELS } from "./lib/models";
import { runAlertChecks } from "./lib/notify";
import {
  fetchForecast,
  getOfflineForecast,
  reverseGeocode,
  saveOfflineForecast,
  type SavedForecast,
} from "./lib/openMeteo";
import { rainAnswer, type RainSoon } from "./lib/rainAnswer";
import { fetchRadar } from "./lib/rainviewer";
import { setThemePalette } from "./lib/themeState";
import { useStoredState } from "./lib/useStoredState";
import { describeWeather } from "./lib/weatherCodes";
import type { Forecast, GeoLocation, RadarData } from "./types";
// RadarMap tahá maplibre-gl (~800 kB) – načteme ho až po zbytku appky, aby
// počáteční bundle byl malý a layout/skeleton se vykreslil co nejdřív. Chunk pak
// na pozadí přednačteme (viz efekt níže), ať je otevření radaru okamžité.
const importRadarMap = () => import("./components/RadarMap");
const RadarMap = lazy(importRadarMap);
const ClimateMemo = memo(Climate);
const MeteogramMemo = memo(Meteogram);
const HourlyForecastMemo = memo(HourlyForecast);
const WhatToWearMemo = memo(WhatToWear);
const SmartSummaryMemo = memo(SmartSummary);
const BioForecastMemo = memo(BioForecast);
const SnowCardMemo = memo(SnowCard);
const DayDetailsMemo = memo(DayDetails);
const WeatherAlertsMemo = memo(WeatherAlerts);
const WebcamsMemo = memo(Webcams);

type RadarStatus = "loading" | "ok" | "error";

type ThemeMode = "system" | "light" | "dark";

const DEFAULT_LOCATION: GeoLocation = {
  name: "Praha",
  latitude: 50.0755,
  longitude: 14.4378,
  country: "Česko",
  admin1: "Praha",
};

// Po jak dlouhém načítání nabídneme uloženou (starší) předpověď.
const SLOW_LOAD_MS = 5000;
const STORAGE_KEY = "zmoknu.location";
const FAV_KEY = "zmoknu.favorites";
const HISTORY_MAX = 8;

function bootHeaderHeight(): number {
  if (typeof document === "undefined") return 80;
  const el = document.querySelector("#boot .b-top");
  if (el instanceof HTMLElement && el.offsetHeight > 40) return el.offsetHeight;
  return 80;
}

// Lokace z URL (deep-link), např. ?lat=50.08&lon=14.42&name=Praha.
function locationFromUrl(): GeoLocation | null {
  try {
    const p = new URLSearchParams(window.location.search);
    const lat = parseFloat(p.get("lat") ?? "");
    const lon = parseFloat(p.get("lon") ?? "");
    if (Number.isFinite(lat) && Number.isFinite(lon)) {
      return {
        latitude: lat,
        longitude: lon,
        name: p.get("name") ?? tr("Sdílené místo"),
      };
    }
  } catch {
    /* ignore */
  }
  return null;
}

function readStoredLocation(): GeoLocation | null {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) return JSON.parse(raw) as GeoLocation;
  } catch {
    /* ignore */
  }
  return null;
}

// Appka si lat/lon sama zapisuje do URL (sdílení). To není deep-link –
// ten je jen když se URL liší od naposledy uložené lokace (otevřený odkaz).
function isExternalDeepLink(): boolean {
  const fromUrl = locationFromUrl();
  if (!fromUrl) return false;
  const saved = readStoredLocation();
  if (!saved) return true;
  return (
    Math.abs(fromUrl.latitude - saved.latitude) >= 0.00015 ||
    Math.abs(fromUrl.longitude - saved.longitude) >= 0.00015
  );
}

function loadSavedLocation(): GeoLocation {
  const fromUrl = locationFromUrl();
  const saved = readStoredLocation();
  if (fromUrl && (!saved || isExternalDeepLink())) return fromUrl;
  if (saved) return saved;
  return DEFAULT_LOCATION;
}

function loadFollowLocation(): boolean {
  try {
    const raw = localStorage.getItem("zmoknu.followLocation");
    if (raw !== null) return JSON.parse(raw) as boolean;
  } catch {
    /* ignore */
  }
  return false;
}

// „Naposledy aktualizováno" jako relativní čas (právě teď / před X min / před X h).
function RelUpdated({ from }: { from: number }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 30_000);
    return () => window.clearInterval(id);
  }, []);
  return <>{relUpdated(from, now)}</>;
}

// Posun ISO data (YYYY-MM-DD) o daný počet dní.
function shiftIso(iso: string, days: number): string {
  const d = new Date(iso + "T12:00:00");
  d.setDate(d.getDate() + days);
  return isoDate(d);
}

function loadFavorites(): GeoLocation[] {
  try {
    const raw = localStorage.getItem(FAV_KEY);
    if (raw) return JSON.parse(raw) as GeoLocation[];
  } catch {
    /* ignore */
  }
  return [];
}

// Přizpůsobitelné sekce hlavního obsahu (pořadí = výchozí rozvržení).
const WIDGET_DEFS: WidgetDef[] = [
  { id: "alerts", label: "Výstrahy" },
  { id: "summary", label: "Souhrn" },
  { id: "meteogram", label: "Meteogram" },
  { id: "wear", label: "Co na sebe" },
  { id: "snow", label: "Stav sněhu" },
  { id: "outlook", label: "Výhled" },
  { id: "climate", label: "Počasí během roku" },
  { id: "webcams", label: "Webkamery" },
  { id: "bio", label: "Biopředpověď" },
  { id: "details", label: "Další detaily" },
];
const ALL_WIDGET_IDS = WIDGET_DEFS.map((w) => w.id);
const DEFAULT_WIDGETS = ALL_WIDGET_IDS.filter((id) => id !== "bio");
const DEFAULT_HIDDEN = ["bio"];

export default function App() {
  const { lang, setLang } = useLang();
  const [location, setLocation] = useState<GeoLocation>(loadSavedLocation);
  const [favorites, setFavorites] = useState<GeoLocation[]>(loadFavorites);
  // Historie naposledy vybraných míst (sdílená s vyhledáváním; slouží i k
  // offline použití – uložená místa jde otevřít bez sítě).
  const [history, setHistory] = useStoredState<GeoLocation[]>(
    "zmoknu.searchHistory",
    []
  );
  // „Sledovat moji polohu": když si uživatel zvolí „Použít moji polohu", zjistíme
  // ji i při příštím spuštění (dokud si ručně nevybere jiné místo).
  const [followLocation, setFollowLocation] = useStoredState<boolean>(
    "zmoknu.followLocation",
    false
  );
  // Při sledování GPS nejdřív počkáme na čerstvou polohu, ať se nenačte stará.
  // Skutečný deep-link (sdílený odkaz) má přednost a GPS nečeká.
  const [gpsReady, setGpsReady] = useState(
    () => !loadFollowLocation() || isExternalDeepLink()
  );
  const [forecast, setForecast] = useState<Forecast | null>(null);
  const [radar, setRadar] = useState<RadarData | null>(null);
  const [radarStatus, setRadarStatus] = useState<RadarStatus>("loading");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [locating, setLocating] = useState(false);
  const [selectedDate, setSelectedDate] = useState("");
  const viewDate = useDeferredValue(selectedDate);
  const selectedDateRef = useRef(selectedDate);
  selectedDateRef.current = selectedDate;
  const [air, setAir] = useState<AirByDate>({});
  // Kolik dní historie načítáme (1–7) a den, na který skočit po donačtení.
  const [pastDays, setPastDays] = useState(1);
  const [model, setModel] = useStoredState<string>(
    "zmoknu.model",
    DEFAULT_MODEL
  );
  const [pendingDate, setPendingDate] = useState<string | null>(null);
  // Zda lze v daném směru přepnout (čteme v gestu přes ref, ať je aktuální).
  const canPrevRef = useRef(true);
  const canNextRef = useRef(true);
  const swipeReadyRef = useRef(false);
  const swipeHintRef = useRef<HTMLDivElement>(null);
  const swipeArrowRef = useRef<SVGPathElement>(null);
  const swipeDayRef = useRef<HTMLSpanElement>(null);
  const ptrRef = useRef<HTMLDivElement>(null);
  const pullRef = useRef(0);
  // Pull-to-refresh: stav obnovování a „tik" pro refetch.
  const [refreshing, setRefreshing] = useState(false);
  const [reloadTick, setReloadTick] = useState(0);
  // Kdy byla naposledy načtena předpověď.
  const [fetchedAt, setFetchedAt] = useState<number | null>(null);
  const [notifyOpen, setNotifyOpen] = useState(false);
  const [customizeOpen, setCustomizeOpen] = useState(false);
  const [savedOpen, setSavedOpen] = useState(false);
  // Rozvržení hlavního obsahu (pořadí zapnutých sekcí + skryté sekce).
  const [widgetEnabled, setWidgetEnabled] = useStoredState<string[]>(
    "zmoknu.widgetsEnabled",
    DEFAULT_WIDGETS
  );
  const [widgetHidden, setWidgetHidden] = useStoredState<string[]>(
    "zmoknu.widgetsHidden",
    DEFAULT_HIDDEN
  );
  // Normalizace: jen známé sekce, chybějící (nově přidané) doplníme na konec.
  const { enabledOrder, hiddenOrder } = useMemo(() => {
    const known = ALL_WIDGET_IDS;
    const en = widgetEnabled.filter((id) => known.includes(id));
    const hi = widgetHidden.filter(
      (id) => known.includes(id) && !en.includes(id)
    );
    const missing = known.filter((id) => !en.includes(id) && !hi.includes(id));
    const missingShow = missing.filter((id) => !DEFAULT_HIDDEN.includes(id));
    const missingHide = missing.filter((id) => DEFAULT_HIDDEN.includes(id));
    // Chybějící (nově přidané) sekce vložíme na jejich výchozí pozici podle
    // WIDGET_DEFS, ne natvrdo na konec – aby např. „Výstrahy" zůstaly nahoře.
    const merged = [...en];
    for (const id of missingShow) {
      const defIdx = known.indexOf(id);
      let at = merged.length;
      for (let k = 0; k < merged.length; k++) {
        if (known.indexOf(merged[k]) > defIdx) {
          at = k;
          break;
        }
      }
      merged.splice(at, 0, id);
    }
    const bioIdx = merged.indexOf("bio");
    const detailsIdx = merged.indexOf("details");
    if (bioIdx >= 0 && detailsIdx >= 0 && bioIdx !== detailsIdx - 1) {
      merged.splice(bioIdx, 1);
      merged.splice(merged.indexOf("details"), 0, "bio");
    }
    return { enabledOrder: merged, hiddenOrder: [...hi, ...missingHide] };
  }, [widgetEnabled, widgetHidden]);
  // Jednorázově schovat bio u lidí, co nikdy nic neskryli (starý default).
  useEffect(() => {
    try {
      if (localStorage.getItem("zmoknu.layout.v2")) return;
      localStorage.setItem("zmoknu.layout.v2", "1");
    } catch {
      return;
    }
    if (widgetHidden.length === 0 && widgetEnabled.includes("bio")) {
      setWidgetEnabled((en) => en.filter((id) => id !== "bio"));
      setWidgetHidden(["bio"]);
    }
    // Jen při prvním načtení po aktualizaci – záměrně bez deps na widgety.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  // Klima patří pod výhled (dřív se vkládalo za souhrn).
  useEffect(() => {
    try {
      if (localStorage.getItem("zmoknu.layout.v3")) return;
      localStorage.setItem("zmoknu.layout.v3", "1");
    } catch {
      return;
    }
    setWidgetEnabled((en) => {
      if (!en.includes("climate") || !en.includes("outlook")) return en;
      const next = en.filter((id) => id !== "climate");
      const i = next.indexOf("outlook");
      next.splice(i + 1, 0, "climate");
      return next;
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  // Zobrazujeme uloženou předpověď? „offline“ = automaticky bez připojení,
  // „saved“ = uživatel si ji otevřel, protože čerstvá nešla načíst.
  const [savedView, setSavedView] = useState<"offline" | "saved" | null>(null);
  // Uložená předpověď jiného místa, která se má ukázat hned po přepnutí na něj.
  const openSavedRef = useRef<SavedForecast | null>(null);
  const lastReloadTick = useRef(0);
  // Klíč lokality, pro kterou platí aktuálně zobrazená předpověď (detekce změny).
  const prevLocKey = useRef("");
  // Aktuální seznam oblíbených bez nutnosti re-fetche předpovědi při jeho změně.
  const favoritesRef = useRef<GeoLocation[]>([]);
  favoritesRef.current = favorites;
  // Aktuální předpověď (ref), ať selhání při rozšiřování historie nezahodí
  // funkční data ani nezablokuje přepínání dní.
  const forecastRef = useRef<Forecast | null>(null);
  forecastRef.current = forecast;
  // Header je fixed (aby nereagoval na bounce scrollu) → obsahu doplníme horní
  // odsazení podle jeho skutečné výšky (mění se s bezpečnou zónou, orientací…).
  const headerRef = useRef<HTMLElement>(null);
  const [headerH, setHeaderH] = useState(bootHeaderHeight);
  // První načtení: nechat HTML #boot (mimo #root), ať React skeleton
  // nesežere first-paint a layout nepřehodí. Další loady už jdou přes <Skeleton />.
  const [keepBoot, setKeepBoot] = useState(
    () => typeof document !== "undefined" && !!document.getElementById("boot")
  );
  // Neblokující hláška (např. „starší historii se teď nepodařilo načíst").
  const [notice, setNotice] = useState<string | null>(null);
  // Uložená předpověď pro tuto lokalitu, kterou nabídneme, když se čerstvá data
  // načítají podezřele dlouho (pomalá síť) – ať uživatel nečeká na prázdno.
  const [slowSaved, setSlowSaved] = useState<SavedForecast | null>(null);
  const showBoot = keepBoot && loading && !forecast && !error && !slowSaved;

  useLayoutEffect(() => {
    const boot = document.getElementById("boot");
    if (showBoot) return;
    if (boot) boot.hidden = true;
    if (keepBoot) setKeepBoot(false);
  }, [showBoot, keepBoot]);

  // Nabídku ukaž až po SLOW_LOAD_MS a jen když pro místo něco uloženého máme.
  useEffect(() => {
    if (!loading || forecast) {
      setSlowSaved(null);
      return;
    }
    const t = window.setTimeout(() => {
      setSlowSaved(getOfflineForecast(location.latitude, location.longitude));
    }, SLOW_LOAD_MS);
    return () => window.clearTimeout(t);
  }, [loading, forecast, location.latitude, location.longitude]);

  // Zobraz uloženou předpověď hned; běžící požadavek ji po dokončení přepíše.
  const showSaved = (saved: SavedForecast) => {
    setForecast(saved.forecast);
    setFetchedAt(saved.at);
    setError(null);
    setSavedView("saved");
    setSlowSaved(null);
    setNotice(null);
  };
  // Nahoru až po zavření okna – to při odemčení stránky vrací původní polohu.
  const scrollTopRef = useRef(false);
  useEffect(() => {
    if (savedOpen || !scrollTopRef.current) return;
    scrollTopRef.current = false;
    window.scrollTo(0, 0);
  }, [savedOpen, forecast]);
  const openSaved = (saved: SavedForecast) => {
    setSavedOpen(false);
    scrollTopRef.current = true;
    const { latitude, longitude } = saved.location;
    if (
      latitude.toFixed(3) === location.latitude.toFixed(3) &&
      longitude.toFixed(3) === location.longitude.toFixed(3)
    ) {
      showSaved(saved);
      return;
    }
    openSavedRef.current = saved;
    // Rovnou s místem, jinak by dodatečná změna rozsahu spustila načítání.
    setPastDays(1);
    selectLocation(saved.location);
  };

  useEffect(() => {
    if (!gpsReady) return;
    let cancelled = false;
    setLoading(true);
    setError(null);
    // Při přepnutí lokality zahodíme starou předpověď, ať se místo dat z jiného
    // místa ukáže Skeleton (s deštěm) po celou dobu načítání nové lokality.
    // U změny modelu/rozsahu historie (stejná lokalita) data ponecháme.
    const locKey = `${location.latitude},${location.longitude}`;
    if (prevLocKey.current !== "" && prevLocKey.current !== locKey) {
      const saved = openSavedRef.current;
      openSavedRef.current = null;
      if (saved?.location === location) {
        // Otevřel si uloženou – čerstvá se načte, až si o ni řekne.
        prevLocKey.current = locKey;
        showSaved(saved);
        setLoading(false);
        return;
      }
      setForecast(null);
      setSavedView(null);
    }
    prevLocKey.current = locKey;
    // Pull-to-refresh (reloadTick) vynutí čerstvá data mimo cache.
    const force = reloadTick !== lastReloadTick.current;
    lastReloadTick.current = reloadTick;
    fetchForecast(location.latitude, location.longitude, pastDays, model, {
      force,
    })
      .then((f) => {
        if (!cancelled) {
          setForecast(f);
          setFetchedAt(Date.now());
          setSavedView(null);
          setNotice(null);
          saveOfflineForecast(
            location,
            pastDays,
            model,
            f,
            favoritesRef.current
          );
        }
      })
      .catch((e) => {
        if (cancelled) return;
        // Při výpadku sítě zkusíme obnovit uloženou předpověď pro dané místo
        // (ať appka funguje i offline a jde přepínat mezi uloženými místy).
        // Jiné chyby (např. model bez dat) řešíme jako dřív – jen hláškou.
        const isNetwork = !navigator.onLine || e instanceof TypeError;
        const saved = isNetwork
          ? getOfflineForecast(location.latitude, location.longitude)
          : null;
        if (saved) {
          setForecast(saved.forecast);
          setFetchedAt(saved.at);
          setSavedView("offline");
          setError(null);
        } else if (forecastRef.current) {
          // Už něco zobrazujeme – typicky rozšiřování historie šipkou doleva
          // nebo obnovení dat.
          // Selhání nesmí zahodit funkční předpověď ani zablokovat přepínání dní;
          // necháme původní data a jen nenápadně upozorníme (jde zkusit znovu).
          setPendingDate(null);
          setError(null);
          const first = forecastRef.current.daily[0]?.time ?? "";
          setNotice(
            first > shiftIso(todayISO(), -pastDays)
              ? tr("Starší historii se teď nepodařilo načíst. Zkuste to znovu.")
              : tr("Čerstvou předpověď se teď nepodařilo načíst.")
          );
        } else {
          setError(e instanceof Error ? e.message : tr("Chyba načítání"));
          // Nezobrazuj stará/rozbitá data – ať je vidět jen hláška.
          setForecast(null);
          setSavedView(null);
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [location, pastDays, model, reloadTick, gpsReady]);

  // Po dokončení načítání ukonči stav obnovování (pull-to-refresh).
  useEffect(() => {
    if (!loading) {
      setRefreshing(false);
      pullRef.current = 0;
      const el = ptrRef.current;
      if (el) {
        el.classList.remove("is-pulling");
        el.style.setProperty("--pull", "0px");
        el.style.setProperty("--p", "0");
        el.setAttribute("aria-hidden", "true");
      }
    }
  }, [loading]);

  // Neblokující hláška sama zmizí po chvíli.
  useEffect(() => {
    if (!notice) return;
    const id = window.setTimeout(() => setNotice(null), 6000);
    return () => window.clearTimeout(id);
  }, [notice]);

  // Měření výšky fixed headeru → padding-top obsahu (aby nepodjížděl pod něj).
  useLayoutEffect(() => {
    const el = headerRef.current;
    if (!el) return;
    const measure = () => setHeaderH(el.offsetHeight);
    measure();
    // Border-box: aby se měření spustilo i při změně paddingu (safe-area inset
    // se na iOS občas dorovná až po prvním renderu → jinak obsah podjede header).
    const ro = new ResizeObserver(measure);
    ro.observe(el, { box: "border-box" });
    window.addEventListener("resize", measure);
    window.addEventListener("orientationchange", measure);
    // Pojistka na opožděné dotažení fontů / safe-area insetů.
    const t = window.setTimeout(measure, 400);
    return () => {
      ro.disconnect();
      window.removeEventListener("resize", measure);
      window.removeEventListener("orientationchange", measure);
      window.clearTimeout(t);
    };
  }, [showBoot]);

  // Safe-area insety si nacachujeme do CSS proměnných. Na iOS totiž env(safe-area-*)
  // při scrollu/přetažení občas krátce spadne na 0 → header „vjede" pod výřez a
  // taby dole poskočí. Čtená hodnota přes probe element je stabilní.
  useEffect(() => {
    const root = document.documentElement;
    const probe = document.createElement("div");
    probe.style.cssText =
      "position:fixed;top:0;left:0;width:0;height:0;visibility:hidden;pointer-events:none;" +
      "padding-top:env(safe-area-inset-top);padding-right:env(safe-area-inset-right);" +
      "padding-bottom:env(safe-area-inset-bottom);padding-left:env(safe-area-inset-left);";
    document.body.appendChild(probe);
    // iOS někdy při prvním načtení (a během scrollu/přetažení) hlásí env(safe-area-*)
    // jako 0. Kdybychom tu 0 uložili, maska status baru (body::before) by měla nulovou
    // výšku a header by při scrollu „vjel" do status baru. Proto hodnotu nikdy
    // nepřepisujeme dolů na menší – držíme dosavadní maximum (reset jen při otočení).
    const setMax = (name: string, val: string, reset: boolean) => {
      const next = parseFloat(val) || 0;
      const prev = reset
        ? 0
        : parseFloat(root.style.getPropertyValue(name)) || 0;
      root.style.setProperty(name, `${Math.max(prev, next)}px`);
    };
    const update = (reset = false) => {
      const s = getComputedStyle(probe);
      setMax("--sat", s.paddingTop, reset);
      setMax("--sar", s.paddingRight, reset);
      setMax("--sab", s.paddingBottom, reset);
      setMax("--sal", s.paddingLeft, reset);
      // Mezera mezi layout viewportem (position:fixed) a viditelným oknem.
      // Na iOS Safari se s lištou mění – bez ní taby visí nad chrome / pod ním
      // a na radaru (jiný stav lišty) jsou jinde než na předpovědi.
      const vv = window.visualViewport;
      let vvBottom = 0;
      if (vv) {
        const gap =
          document.documentElement.clientHeight - (vv.offsetTop + vv.height);
        vvBottom = gap > 1 ? gap : 0;
      }
      root.style.setProperty("--vv-bottom", `${vvBottom}px`);
    };
    update(false);
    const onChange = () => update(false);
    // Otočení mění insety (portrét×krajina) → nastavíme baseline znovu od nuly.
    const onOrient = () => window.setTimeout(() => update(true), 300);
    // Doměřovat při scrollu má smysl jen dokud iOS nenahlásí kladný inset – jakmile
    // ho známe, listener odpojíme, ať getComputedStyle nezdržuje každý frame scrollu.
    const onScroll = () => {
      update(false);
      if ((parseFloat(root.style.getPropertyValue("--sat")) || 0) > 0) {
        window.removeEventListener("scroll", onScroll);
      }
    };
    window.addEventListener("resize", onChange);
    window.addEventListener("orientationchange", onOrient);
    window.addEventListener("scroll", onScroll, { passive: true });
    window.visualViewport?.addEventListener("resize", onChange);
    window.visualViewport?.addEventListener("scroll", onChange);
    // iOS reportuje správný inset až chvíli po prvním vykreslení – doměříme.
    const t1 = window.setTimeout(onChange, 300);
    const t2 = window.setTimeout(onChange, 1200);
    return () => {
      window.removeEventListener("resize", onChange);
      window.removeEventListener("orientationchange", onOrient);
      window.removeEventListener("scroll", onScroll);
      window.visualViewport?.removeEventListener("resize", onChange);
      window.visualViewport?.removeEventListener("scroll", onChange);
      window.clearTimeout(t1);
      window.clearTimeout(t2);
      probe.remove();
    };
  }, []);

  // Při změně místa zahodíme načtenou historii.
  useEffect(() => {
    setPastDays(1);
    setPendingDate(null);
  }, [location]);

  // Lokální upozornění: vyhodnotíme pravidla proti čerstvé předpovědi hned po
  // načtení a pak průběžně (interval + návrat na záložku), dokud appka běží.
  useEffect(() => {
    if (!forecast) return;
    const run = () => {
      runAlertChecks(forecast, location.name).catch(() => {});
    };
    run();
    const id = window.setInterval(run, 10 * 60 * 1000);
    const onVis = () => {
      if (document.visibilityState === "visible") run();
    };
    document.addEventListener("visibilitychange", onVis);
    window.addEventListener("focus", run);
    return () => {
      window.clearInterval(id);
      document.removeEventListener("visibilitychange", onVis);
      window.removeEventListener("focus", run);
    };
  }, [forecast, location.name]);

  // Kvalita ovzduší + pyl (samostatné API, nebrání hlavní předpovědi).
  useEffect(() => {
    let cancelled = false;
    setAir({});
    fetchAirQuality(location.latitude, location.longitude)
      .then((a) => {
        if (!cancelled) setAir(a);
      })
      .catch(() => {
        if (!cancelled) setAir({});
      });
    return () => {
      cancelled = true;
    };
  }, [location]);

  // Prefetch oblíbených míst → přepnutí je okamžité a předpověď se zároveň
  // uloží pro offline použití (spolu s naposledy navštívenými místy).
  useEffect(() => {
    favorites
      .filter((f) => !sameLocation(f, location))
      .slice(0, 8)
      .forEach((f) => {
        fetchForecast(f.latitude, f.longitude, pastDays, model)
          .then((fc) =>
            saveOfflineForecast(f, pastDays, model, fc, favoritesRef.current)
          )
          .catch(() => {});
      });
  }, [favorites, location, model, pastDays]);

  // Až je appka načtená a chvíli klid, potichu přednačti radarový chunk
  // (maplibre). Otevření radaru je pak okamžité, ale nezdrží první vykreslení.
  const radarWarmed = useRef(false);
  useEffect(() => {
    if (radarWarmed.current || loading || !forecast) return;
    radarWarmed.current = true;
    const warm = () => {
      importRadarMap().catch(() => {
        radarWarmed.current = false; // zkus to příště znovu
      });
    };
    const ric = (
      window as unknown as {
        requestIdleCallback?: (
          cb: () => void,
          o?: { timeout: number }
        ) => number;
      }
    ).requestIdleCallback;
    if (ric) {
      const id = ric(warm, { timeout: 4000 });
      return () => {
        (
          window as unknown as { cancelIdleCallback?: (id: number) => void }
        ).cancelIdleCallback?.(id);
      };
    }
    const t = window.setTimeout(warm, 2000);
    return () => window.clearTimeout(t);
  }, [loading, forecast]);

  // Udržuj v URL aktuální lokaci, ať jde odkaz sdílet (deep-link).
  useEffect(() => {
    const p = new URLSearchParams(window.location.search);
    p.set("lat", location.latitude.toFixed(4));
    p.set("lon", location.longitude.toFixed(4));
    p.set("name", location.name);
    const url = `${window.location.pathname}?${p.toString()}`;
    window.history.replaceState(null, "", url);
  }, [location]);

  useEffect(() => {
    let cancelled = false;
    const load = () =>
      fetchRadar()
        .then((r) => {
          if (cancelled) return;
          setRadar(r);
          setRadarStatus("ok");
        })
        .catch(() => {
          if (!cancelled) setRadarStatus("error");
        });
    load();
    const id = window.setInterval(load, 5 * 60 * 1000);
    return () => {
      cancelled = true;
      window.clearInterval(id);
    };
  }, []);

  // Výchozí vybraný den = dnes; po donačtení historie skočíme na pending den.
  useEffect(() => {
    if (!forecast) return;
    const dates = forecast.daily.map((d) => d.time);
    if (pendingDate && dates.includes(pendingDate)) {
      setSelectedDate(pendingDate);
      setPendingDate(null);
      return;
    }
    // Dokud čekáme na donačtení, nepřepisujeme výběr na dnešek.
    if (!pendingDate && !dates.includes(selectedDate)) {
      const today = todayISO(forecast.utcOffsetSeconds);
      setSelectedDate(dates.includes(today) ? today : dates[0] ?? "");
    }
  }, [forecast, selectedDate, pendingDate]);

  // Donačtení historie po týdnu (až ~3 měsíce zpět – limit Open-Meteo).
  // `selectDaysAgo` = na který den po načtení skočit (krokování šipkou/gestem).
  // Bez něj (tlačítko „Starší") jen přidáme starší dny a výběr necháme být.
  const HISTORY_STEP = 7;
  const loadMoreHistory = useCallback(
    (selectDaysAgo?: number) => {
      const next = Math.min(92, pastDays + HISTORY_STEP);
      if (next === pastDays) return;
      if (selectDaysAgo != null) {
        const target = new Date();
        target.setDate(target.getDate() - Math.min(next, selectDaysAgo));
        setPendingDate(isoDate(target));
      }
      setPastDays(next);
    },
    [pastDays]
  );

  const changeDay = useCallback(
    (delta: number) => {
      if (!forecast) return;
      const dates = forecast.daily.map((d) => d.time);
      // Když už na nějaký den z historie čekáme, krokujeme od něj – rychlé
      // mačkání šipky tak jde den po dni, ne po celých týdnech.
      const base = pendingDate ?? selectedDate;
      if (!base) return;
      const target = shiftIso(base, delta);
      if (dates.includes(target)) {
        setPendingDate(null);
        setSelectedDate(target);
        return;
      }
      if (delta > 0) return;
      const need = Math.round(
        (Date.parse(todayISO(forecast.utcOffsetSeconds)) - Date.parse(target)) /
          86_400_000
      );
      if (need > 92) return;
      setPendingDate(target);
      if (need > pastDays) {
        setPastDays(Math.min(92, Math.max(need, pastDays + HISTORY_STEP)));
      } else if (!loading) {
        // Rozsah už jsme jednou chtěli, ale načtení selhalo → zkusíme znovu.
        setReloadTick((t) => t + 1);
      }
    },
    [forecast, selectedDate, pendingDate, pastDays, loading]
  );

  // U nejstaršího načteného dne si další týden stáhneme dopředu, ať krok doleva
  // nečeká na síť. Jen když předchozí rozsah už dorazil (po chybě neopakujeme).
  useEffect(() => {
    if (!forecast || !selectedDate || pastDays >= 92) return;
    const first = forecast.daily[0]?.time;
    const today = todayISO(forecast.utcOffsetSeconds);
    if (!first || selectedDate >= today) return;
    if (selectedDate > shiftIso(first, 1)) return;
    if (first > shiftIso(today, -pastDays)) return;
    loadMoreHistory();
  }, [forecast, selectedDate, pastDays, loadMoreHistory]);

  // Na mobilu přepínej dny swipem do stran. Během vodorovného tažení zamkneme
  // svislý scroll (preventDefault) a z kraje vysuneme šipku jako „zpět" v Chrome.
  useEffect(() => {
    if (!forecast) return;
    // Delší práh = musíš táhnout výrazněji (přepnutí nesepne krátkým cuknutím),
    // takže gesto může začít i úplně u kraje, aniž by se pletlo se systémovým
    // „zpět" (to je krátký tah od kraje).
    const THRESHOLD = 150; // px do sepnutí přepnutí
    let startX = 0;
    let startY = 0;
    let track = false; // sledujeme gesto (dosud nerozhodnuté)
    let horizontal = false; // rozhodnuto = vodorovné tažení
    let dir: 1 | -1 = 1;
    let readyBuzzed = false; // haptika při sepnutí jen jednou za tah
    let edgeBuzzed = false; // jemný „odpor" na kraji jen jednou za tah

    // Prvky s vlastním vodorovným gestem – swipe tam neřešíme. Kromě
    // kontejnerů vyloučíme i všechny nativní slidery (posuvníky), protože
    // některé (počet dní v meteogramu, tester oblečení) se renderují přes
    // portál na document.body, takže by je selektory podle kontejneru minuly.
    const BLOCK = [
      ".meteogram-plot",
      ".mg-nav",
      ".wear-pieces",
      ".radar-card",
      ".app-tabs",
      ".dayselect",
      ".tb-daypanel",
      ".search-panel",
      ".mg-view-menu",
      ".dbg-modal",
      ".webcams-scroll",
      ".climate-split",
      ".mg-compare-legend-wrap",
      ".dd-daylight-plot",
      "input[type='range']",
      // Modaly a mapa pro výběr místa mají vlastní gesta.
      "[role='dialog']",
    ].join(",");

    const hideSwipe = () => {
      const el = swipeHintRef.current;
      if (!el) return;
      el.classList.add("is-off");
      el.classList.remove("ready", "left", "right");
    };

    const paintSwipe = (nextDir: 1 | -1, progress: number, ready: boolean) => {
      const el = swipeHintRef.current;
      if (!el) return;
      el.classList.remove("is-off");
      el.classList.toggle("left", nextDir === -1);
      el.classList.toggle("right", nextDir === 1);
      el.classList.toggle("ready", ready);
      el.style.setProperty("--p", String(progress));
      const arrow = swipeArrowRef.current;
      if (arrow) {
        arrow.setAttribute(
          "d",
          nextDir === 1 ? "M9 6l6 6-6 6" : "M15 6l-6 6 6 6"
        );
      }
      const dayEl = swipeDayRef.current;
      const iso = selectedDateRef.current;
      if (dayEl && iso) dayEl.textContent = dayHeader(shiftIso(iso, nextDir));
    };

    const reset = () => {
      track = false;
      horizontal = false;
      readyBuzzed = false;
      edgeBuzzed = false;
      swipeReadyRef.current = false;
      hideSwipe();
    };

    const onStart = (e: TouchEvent) => {
      if (!window.matchMedia("(max-width: 640px)").matches) return;
      if (e.touches.length !== 1) return;
      const el = e.target as Element | null;
      if (el && el.closest(BLOCK)) return;
      startX = e.touches[0].clientX;
      startY = e.touches[0].clientY;
      // Gesto smí začít kdekoliv (i úplně u kraje). Směr (předchozí/další den)
      // se rozhodne až podle směru tažení; delší práh brání kolizi se
      // systémovým „zpět".
      track = true;
      horizontal = false;
    };

    const onMove = (e: TouchEvent) => {
      if (!track) return;
      const dx = e.touches[0].clientX - startX;
      const dy = e.touches[0].clientY - startY;

      if (!horizontal) {
        // Dokud nemáme jasno, počkáme na výraznější pohyb. Svislý scroll
        // necháme prohlížeči (žádný preventDefault), dokud gesto nevyhodnotíme
        // jako vodorovné.
        if (Math.abs(dx) < 10 && Math.abs(dy) < 10) return;
        // Vyžadujeme jasnou vodorovnou převahu, aby se to nepletlo se scrollem.
        const goingHoriz = Math.abs(dx) > Math.abs(dy) * 1.5;
        const wantDir: 1 | -1 = dx < 0 ? 1 : -1;
        const allowed = wantDir === 1 ? canNextRef.current : canPrevRef.current;
        // Gesto pustíme, když není vodorovné nebo pro daný směr nejsou data
        // (svislý scroll se obnoví při dalším pohybu).
        if (!goingHoriz || !allowed) {
          // Vodorovné tažení do strany, kam už není kam přepnout → jemný
          // „odpor" (krátký pulz, jen jednou za tah, kde je podpora).
          if (goingHoriz && !allowed && !edgeBuzzed) {
            edgeBuzzed = true;
            navigator.vibrate?.(8);
          }
          track = false;
          return;
        }
        horizontal = true;
        dir = wantDir;
      }

      // Teď víme, že jde o vodorovné přepínání dne – zamkneme svislý scroll.
      if (e.cancelable) e.preventDefault();

      const progress = Math.min(1, Math.abs(dx) / THRESHOLD);
      const ready = progress >= 1;
      // Krátké cvaknutí v okamžiku, kdy tah překročí práh (sepne přepnutí).
      if (ready && !readyBuzzed) {
        readyBuzzed = true;
        navigator.vibrate?.(12);
      } else if (!ready && readyBuzzed) {
        readyBuzzed = false;
      }
      swipeReadyRef.current = ready;
      paintSwipe(dir, progress, ready);
    };

    const onEnd = () => {
      if (horizontal && swipeReadyRef.current) changeDay(dir);
      reset();
    };

    window.addEventListener("touchstart", onStart, { passive: true });
    window.addEventListener("touchmove", onMove, { passive: false });
    window.addEventListener("touchend", onEnd, { passive: true });
    window.addEventListener("touchcancel", reset, { passive: true });
    return () => {
      window.removeEventListener("touchstart", onStart);
      window.removeEventListener("touchmove", onMove);
      window.removeEventListener("touchend", onEnd);
      window.removeEventListener("touchcancel", reset);
    };
  }, [forecast, changeDay]);

  // Pull-to-refresh: tažení dolů od úplného vršku stránky obnoví data.
  useEffect(() => {
    const THRESHOLD = 70; // px (po odporu) do spuštění obnovení
    const MAX = 96;
    let startY = 0;
    let startX = 0;
    let active = false; // sledujeme tah shora dolů
    let decided = false;
    let buzzed = false; // haptika jen jednou za tah (při překročení prahu)

    const atTop = () => window.scrollY <= 0;
    // Když je otevřený modál (radar/hledání…), pozadí má zamčený scroll.
    const blocked = () => document.body.style.overflow === "hidden";

    const onStart = (e: TouchEvent) => {
      if (e.touches.length !== 1 || refreshing || !atTop() || blocked()) {
        active = false;
        return;
      }
      startY = e.touches[0].clientY;
      startX = e.touches[0].clientX;
      active = true;
      decided = false;
      buzzed = false;
    };

    const paintPull = (dist: number) => {
      pullRef.current = dist;
      const el = ptrRef.current;
      if (!el) return;
      el.classList.toggle("is-pulling", dist > 0);
      el.style.setProperty("--pull", `${dist}px`);
      el.style.setProperty("--p", String(Math.min(1, dist / THRESHOLD)));
      el.setAttribute("aria-hidden", dist === 0 ? "true" : "false");
    };

    const onMove = (e: TouchEvent) => {
      if (!active) return;
      const dy = e.touches[0].clientY - startY;
      const dx = e.touches[0].clientX - startX;
      if (!decided) {
        if (Math.abs(dy) < 6 && Math.abs(dx) < 6) return;
        // Rozhodni: jasný tah dolů (ne do strany) a pořád na vršku.
        if (dy <= 0 || dy <= Math.abs(dx) || !atTop()) {
          active = false;
          return;
        }
        decided = true;
      }
      if (dy <= 0) {
        paintPull(0);
        return;
      }
      if (e.cancelable) e.preventDefault();
      // Odpor – tažení se postupně zpomaluje.
      const dist = Math.min(MAX, dy * 0.5);
      // Krátká haptika při překročení prahu (jen jednou za tah, kde je podpora).
      if (!buzzed && dist >= THRESHOLD) {
        buzzed = true;
        navigator.vibrate?.(10);
      } else if (buzzed && dist < THRESHOLD) {
        buzzed = false;
      }
      paintPull(dist);
    };

    const onEnd = () => {
      if (!active) return;
      active = false;
      const d = pullRef.current;
      if (d >= THRESHOLD) {
        paintPull(THRESHOLD);
        setRefreshing(true);
        setReloadTick((t) => t + 1);
        return;
      }
      paintPull(0);
    };

    window.addEventListener("touchstart", onStart, { passive: true });
    window.addEventListener("touchmove", onMove, { passive: false });
    window.addEventListener("touchend", onEnd, { passive: true });
    window.addEventListener("touchcancel", onEnd, { passive: true });
    return () => {
      window.removeEventListener("touchstart", onStart);
      window.removeEventListener("touchmove", onMove);
      window.removeEventListener("touchend", onEnd);
      window.removeEventListener("touchcancel", onEnd);
    };
  }, [refreshing]);

  // Přepínání dne šipkami doleva/doprava.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null;
      if (el && (el.tagName === "INPUT" || el.tagName === "TEXTAREA")) return;
      // V modalu šipky patří jemu (např. posouvají mapu).
      if (document.querySelector("[role='dialog'][aria-modal='true']")) return;
      if (e.key === "ArrowLeft") {
        e.preventDefault();
        changeDay(-1);
      } else if (e.key === "ArrowRight") {
        e.preventDefault();
        changeDay(1);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [changeDay]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(location));
    } catch {
      /* ignore */
    }
  }, [location]);

  useEffect(() => {
    try {
      localStorage.setItem(FAV_KEY, JSON.stringify(favorites));
    } catch {
      /* ignore */
    }
  }, [favorites]);

  const isCurrentFav = favorites.some((f) => sameLocation(f, location));

  const toggleFavorite = useCallback(() => {
    const isFav = favorites.some((f) => sameLocation(f, location));
    posthog.capture(isFav ? "favorite_removed" : "favorite_added", {
      location_name: location.name,
    });
    setFavorites((prev) =>
      prev.some((f) => sameLocation(f, location))
        ? prev.filter((f) => !sameLocation(f, location))
        : [...prev, location]
    );
  }, [location, favorites]);

  const removeFavorite = useCallback((loc: GeoLocation) => {
    posthog.capture("favorite_removed", { location_name: loc.name });
    setFavorites((prev) => prev.filter((f) => !sameLocation(f, loc)));
  }, []);

  const renameFavorite = useCallback((loc: GeoLocation, name: string) => {
    const trimmed = name.trim();
    if (!trimmed) return;
    posthog.capture("favorite_renamed", { location_name: trimmed });
    setFavorites((prev) =>
      prev.map((f) =>
        f.latitude === loc.latitude && f.longitude === loc.longitude
          ? { ...f, name: trimmed }
          : f
      )
    );
  }, []);

  const toggleFavoriteFor = useCallback(
    (loc: GeoLocation) => {
      const isFav = favorites.some((f) => sameLocation(f, loc));
      posthog.capture(isFav ? "favorite_removed" : "favorite_added", {
        location_name: loc.name,
      });
      setFavorites((prev) =>
        prev.some((f) => sameLocation(f, loc))
          ? prev.filter((f) => !sameLocation(f, loc))
          : [...prev, loc]
      );
    },
    [favorites]
  );

  // Aktualizace barevného motivu pozadí podle aktuálního počasí. Motiv
  // ukládáme do localStorage a nastavujeme na <html>, aby ho preload v
  // index.html mohl aplikovat hned při dalším otevření (bez skoku barvy).
  useEffect(() => {
    if (!forecast) return;
    const theme = skyTheme(
      forecast.current.weatherCode,
      forecast.current.isDay
    );
    document.documentElement.dataset.sky = theme;
    try {
      localStorage.setItem("sky", theme);
    } catch {
      /* localStorage může být nedostupné (privátní režim) */
    }
  }, [forecast]);

  // Přidá místo na začátek historie (bez duplicit, omezeno na HISTORY_MAX).
  const pushHistory = useCallback(
    (loc: GeoLocation) =>
      setHistory(
        [loc, ...history.filter((h) => !sameLocation(h, loc))].slice(
          0,
          HISTORY_MAX
        )
      ),
    [history, setHistory]
  );

  // Ruční výběr místa (vyhledávání, oblíbené, mapa) → přestaneme sledovat polohu.
  const selectLocation = useCallback(
    (loc: GeoLocation) => {
      setFollowLocation(false);
      setGpsReady(true);
      setLocation(loc);
    },
    [setFollowLocation]
  );

  // Zjistí aktuální polohu z prohlížeče. Při ručním spuštění (tlačítko) hlásíme
  // chyby a logujeme událost; při automatickém (po startu appky) běží tiše.
  // UI ukazuje „Moje poloha"; do historie jde reverse-geocode (Praha, Berlín…).
  const runGeolocate = useCallback(
    (opts?: { auto?: boolean }) => {
      const finish = () => {
        setLocating(false);
        setGpsReady(true);
      };
      if (!navigator.geolocation) {
        if (!opts?.auto)
          setError(tr("Geolokace není v tomto prohlížeči dostupná."));
        finish();
        return;
      }
      if (!opts?.auto) posthog.capture("geolocation_used");
      setLocating(true);
      // Modál výběru místa hned zavřeme – poloha se dohledá na pozadí a lokace
      // se vybere, jakmile ji prohlížeč vrátí.
      setSearchOpen(false);
      navigator.geolocation.getCurrentPosition(
        async (pos) => {
          const { latitude, longitude } = pos.coords;
          // Nejdřív souřadnice + odemknutí UI – reverse-geocode nesmí blokovat
          // předpověď (fetch může viset a appka by zůstala na skeletonu).
          setFollowLocation(true);
          setLocation({
            name: `${latitude.toFixed(4)}, ${longitude.toFixed(4)}`,
            latitude,
            longitude,
          });
          finish();
          try {
            let name = await reverseGeocode(latitude, longitude);
            if (!name || name === "Moje poloha") {
              name = `${latitude.toFixed(4)}, ${longitude.toFixed(4)}`;
            }
            const loc: GeoLocation = { name, latitude, longitude };
            pushHistory(loc);
            setLocation(loc);
          } catch {
            pushHistory({
              name: `${latitude.toFixed(4)}, ${longitude.toFixed(4)}`,
              latitude,
              longitude,
            });
          }
        },
        () => {
          if (!opts?.auto) setError(tr("Polohu se nepodařilo zjistit."));
          // Bez GPS zůstanou naposledy uložené souřadnice (offline fallback).
          finish();
        },
        { enableHighAccuracy: true, timeout: 10000, maximumAge: 0 }
      );
    },
    [pushHistory, setFollowLocation]
  );

  const handleLocate = useCallback(() => runGeolocate(), [runGeolocate]);

  // Po startu appky obnovíme sledování polohy, pokud si ho uživatel zvolil.
  // Vlastní zápis lat/lon do URL nebereme jako deep-link (viz isExternalDeepLink).
  const autoLocatedRef = useRef(false);
  useEffect(() => {
    if (autoLocatedRef.current) return;
    autoLocatedRef.current = true;
    if (isExternalDeepLink()) {
      setFollowLocation(false);
      return;
    }
    if (followLocation) runGeolocate({ auto: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Pojistka: kdyby GPS callback nikdy nepřišel, nenecháme appku viset bez dat.
  useEffect(() => {
    if (gpsReady) return;
    const t = window.setTimeout(() => setGpsReady(true), 12000);
    return () => window.clearTimeout(t);
  }, [gpsReady]);

  // Po změně jazyka přejmenujeme aktuální místo přes stejné reverse-geocode API
  // (Tokio / Tokyo…), bez další služby. Historie/oblíbené necháme – ty se
  // přeloží až při novém výběru nebo GPS.
  const langBootRef = useRef(true);
  useEffect(() => {
    if (langBootRef.current) {
      langBootRef.current = false;
      return;
    }
    let cancelled = false;
    const { latitude, longitude } = location;
    reverseGeocode(latitude, longitude).then((name) => {
      if (cancelled || !name || name === "Moje poloha") return;
      if (/^-?\d+\.\d+,\s*-?\d+\.\d+$/.test(name)) return;
      setLocation((prev) =>
        prev.latitude === latitude && prev.longitude === longitude
          ? { ...prev, name }
          : prev
      );
      if (followLocation) {
        pushHistory({ name, latitude, longitude });
      }
    });
    return () => {
      cancelled = true;
    };
    // Jen při změně jazyka – ne při každém posunu GPS.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lang]);

  const placeDetail =
    followLocation &&
    location.name &&
    !/^-?\d+\.\d+,\s*-?\d+\.\d+$/.test(location.name)
      ? location.name
      : null;

  const elevationM =
    forecast?.elevation != null && Number.isFinite(forecast.elevation)
      ? Math.round(forecast.elevation)
      : null;

  const selectedDay =
    forecast?.daily.find((d) => d.time === selectedDate) ?? forecast?.daily[0];
  const viewDay =
    viewDate === selectedDate
      ? selectedDay
      : forecast?.daily.find((d) => d.time === viewDate) ?? selectedDay;

  const today = todayISO(forecast?.utcOffsetSeconds);
  const todayDayNum = today ? Number(today.slice(8, 10)) : new Date().getDate();

  // Odpověď na otázku z loga pro vybraný den a místo.
  const [rainSoon, setRainSoon] = useState<RainSoon>(null);
  const answer =
    forecast && viewDay
      ? rainAnswer(viewDay, forecast.hourly, forecast.utcOffsetSeconds, rainSoon)
      : null;

  // Rozbalovací výběr dnů přímo v hlavičce (toggle přes tb-day).
  const [dayPanelOpen, setDayPanelOpen] = useState(false);
  const [tab, setTab] = useState<"forecast" | "radar">("forecast");
  const [radarMounted, setRadarMounted] = useState(false);
  const radarOpen = tab === "radar";
  // Na iPhonu WebGL mapa + předpověď v paměti najednou končí jetsamem
  // (Safari tab zabije a „obnoví" appku). Mapu držíme jen když je radar otevřený.
  useEffect(() => {
    if (radarOpen) {
      setRadarMounted(true);
      return;
    }
    if (!isLowMemoryClient()) return;
    setRadarMounted(false);
  }, [radarOpen]);
  const [searchOpen, setSearchOpen] = useState(false);
  const [shared, setShared] = useState(false);
  const openSearch = useCallback(() => setSearchOpen(true), []);
  const openRadar = useCallback(() => setTab("radar"), []);
  const clearHistory = useCallback(() => setHistory([]), [setHistory]);

  // Motiv: "system" sleduje nastavení OS, "light"/"dark" je ruční volba.
  const [themeMode, setThemeMode] = useStoredState<ThemeMode>(
    "zmoknu.theme",
    "dark"
  );
  const [systemDark, setSystemDark] = useState(
    () =>
      typeof window === "undefined" ||
      !window.matchMedia ||
      window.matchMedia("(prefers-color-scheme: dark)").matches
  );
  useEffect(() => {
    if (!window.matchMedia) return;
    const mq = window.matchMedia("(prefers-color-scheme: dark)");
    const onChange = () => setSystemDark(mq.matches);
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, []);
  const resolvedTheme: "light" | "dark" =
    themeMode === "system" ? (systemDark ? "dark" : "light") : themeMode;
  // Nastavíme paletu barevných utilit synchronně během renderu, aby ji potomci
  // (tempColor/tierColor) při tomto renderu už četli správně.
  setThemePalette(resolvedTheme);
  useLayoutEffect(() => {
    document.documentElement.dataset.theme = resolvedTheme;
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta)
      meta.setAttribute(
        "content",
        resolvedTheme === "light" ? "#eef2f8" : "#05080f"
      );
  }, [resolvedTheme]);
  // Cyklus motivu (tlačítko): Systém → Světlý → Tmavý → Systém.
  const cycleTheme = () => {
    const order: ThemeMode[] = ["system", "light", "dark"];
    const next = order[(order.indexOf(themeMode) + 1) % order.length];
    setThemeMode(next);
  };
  // Rychlé přepnutí jen mezi světlým/tmavým (klávesa) – ignoruje „systém",
  // přepne na opak právě zobrazeného motivu.
  const toggleDarkLight = () => {
    setThemeMode(resolvedTheme === "dark" ? "light" : "dark");
  };

  // Klávesové zkratky: Opt/Alt+L přepíná modal lokace, Opt/Alt+D skočí na dnešek,
  // Opt/Alt+T přepíná světlý/tmavý (bez „systém").
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!e.altKey) return;
      if (e.key === "l" || e.key === "L" || e.code === "KeyL") {
        e.preventDefault();
        setSearchOpen((v) => !v);
      } else if (e.key === "d" || e.key === "D" || e.code === "KeyD") {
        e.preventDefault();
        setSelectedDate(todayISO());
      } else if (e.key === "t" || e.key === "T" || e.code === "KeyT") {
        e.preventDefault();
        toggleDarkLight();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [themeMode, setThemeMode, systemDark]);
  const dayBtnRef = useRef<HTMLButtonElement>(null);
  const dayPanelRef = useRef<HTMLDivElement>(null);
  const [dayArrowX, setDayArrowX] = useState<number | null>(null);

  // Šipka od panelu výběru dne míří na tlačítko s aktuálním dnem.
  useEffect(() => {
    if (!dayPanelOpen) return;
    const measure = () => {
      const btn = dayBtnRef.current;
      const panel = dayPanelRef.current;
      if (!btn || !panel) return;
      const b = btn.getBoundingClientRect();
      const p = panel.getBoundingClientRect();
      setDayArrowX(b.left + b.width / 2 - p.left);
    };
    measure();
    window.addEventListener("resize", measure);
    return () => {
      window.removeEventListener("resize", measure);
    };
    // Tlačítko dne je zarovnané vpravo, s výběrem se mění jeho šířka.
  }, [dayPanelOpen, selectedDate]);

  const shareLink = useCallback(async () => {
    const url = window.location.href;
    const title = location
      ? tr("Počasí – {name}", { name: location.name })
      : "Zmoknu?";
    try {
      if (navigator.share) {
        await navigator.share({ title, url });
        posthog.capture("link_shared", { method: "native_share" });
        return;
      }
      await navigator.clipboard.writeText(url);
      posthog.capture("link_shared", { method: "clipboard" });
      setShared(true);
      setTimeout(() => setShared(false), 1800);
    } catch {
      /* uživatel zrušil sdílení nebo schránka není dostupná */
    }
  }, [location]);

  // Tab radar nesmí lockovat body přes position:fixed – na iOS to posune
  // position:fixed taby jinam než na předpovědi. Stačí overflow:hidden.
  useEffect(() => {
    document.documentElement.classList.toggle("radar-open", radarOpen);
    return () => document.documentElement.classList.remove("radar-open");
  }, [radarOpen]);

  // Klávesa "r" přepíná tab radaru. Ignoruje psaní v inputech/textarea/contenteditable.
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key !== "r" && e.key !== "R") return;
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const t = e.target as HTMLElement | null;
      if (
        t &&
        (t.isContentEditable ||
          t.tagName === "INPUT" ||
          t.tagName === "TEXTAREA" ||
          t.tagName === "SELECT")
      )
        return;
      e.preventDefault();
      setTab((v) => {
        const next = v === "radar" ? "forecast" : "radar";
        if (next === "radar") posthog.capture("radar_opened");
        return next;
      });
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  useEffect(() => {
    if (!dayPanelOpen) return;
    function onClick(e: MouseEvent) {
      // Zavři jen když klik míří mimo tlačítko dnů i mimo samotný panel.
      if (!(e.target as Element).closest(".tb-daygroup")) {
        setDayPanelOpen(false);
      }
    }
    document.addEventListener("mousedown", onClick);
    return () => document.removeEventListener("mousedown", onClick);
  }, [dayPanelOpen]);

  // Navigace dnů v hlavičce: doleva lze i donačíst historii, doprava do konce dat.
  const dayDates = forecast?.daily.map((d) => d.time) ?? [];
  const dayIdx = dayDates.indexOf(selectedDate);
  const canPrev = dayIdx > 0 || pastDays < 92;
  const canNext = dayIdx >= 0 && dayIdx < dayDates.length - 1;
  canPrevRef.current = canPrev;
  canNextRef.current = canNext;

  // Pocitová teplota zobrazeného dne (pro doporučení oblečení).
  // viewDate je deferred – hlavička se přepne hned, těžké karty doběhnou vzápětí.
  const dayHours =
    forecast?.hourly.filter((h) => h.time.slice(0, 10) === viewDate) ?? [];
  const feelsMax = dayHours.length
    ? Math.max(...dayHours.map((h) => h.apparentTemperature))
    : viewDay?.tempMax ?? 0;
  const feelsMin = dayHours.length
    ? Math.min(...dayHours.map((h) => h.apparentTemperature))
    : viewDay?.tempMin ?? 0;

  // Srážky přes den (6–22 h) – brzká rána (0–6 h) a pozdní noc (22–24 h)
  // deštník neřeší (kromě extrémů, ty řeší WhatToWear přes celodenní úhrn).
  const wakeHours = dayHours.filter((h) => {
    const hr = locDate(h.time).getHours();
    return hr >= 6 && hr < 22;
  });
  const wakeRainSum = wakeHours.length
    ? wakeHours.reduce((s, h) => s + h.precipitation, 0)
    : viewDay?.precipitationSum ?? 0;
  const wakeRainProb = wakeHours.length
    ? Math.max(...wakeHours.map((h) => h.precipitationProbability))
    : viewDay?.precipitationProbabilityMax ?? 0;

  // Má vybraný den vůbec data? Krátkodobé/regionální modely (např. ČHMÚ) je
  // nemají pro vzdálené dny → skryjeme denní widgety a nabídneme jiný model.
  const dayHasData =
    (viewDay != null && Number.isFinite(viewDay.weatherCode)) ||
    dayHours.some((h) => Number.isFinite(h.temperature));
  const selectedHasData =
    (selectedDay != null && Number.isFinite(selectedDay.weatherCode)) ||
    (forecast?.hourly.some(
      (h) =>
        h.time.slice(0, 10) === selectedDate && Number.isFinite(h.temperature)
    ) ??
      false);

  if (showBoot) return null;

  return (
    <div
      className="app"
      style={
        headerH
          ? ({
              paddingTop: `${headerH + 16}px`,
              ["--header-h" as string]: `${headerH}px`,
            } as CSSProperties)
          : undefined
      }
    >
      <div
        ref={ptrRef}
        className={`ptr${refreshing ? " refreshing" : ""}`}
        aria-hidden={!refreshing}
      >
        <span className="ptr-spinner">
          <RefreshGlyph />
        </span>
        <span className="ptr-label">
          {refreshing ? (
            tr("Obnovuji…")
          ) : fetchedAt != null ? (
            <>
              {tr("Aktualizováno")} <RelUpdated from={fetchedAt} />
            </>
          ) : (
            ""
          )}
        </span>
      </div>
      <div ref={swipeHintRef} className="swipe-hint is-off" aria-hidden="true">
        <span className="swipe-hint-circle">
          <svg
            width="22"
            height="22"
            viewBox="0 0 24 24"
            fill="none"
            aria-hidden="true"
          >
            <path
              ref={swipeArrowRef}
              d="M9 6l6 6-6 6"
              stroke="currentColor"
              strokeWidth="2.4"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
        </span>
        <span className="swipe-hint-day" ref={swipeDayRef} />
      </div>
      {fetchedAt != null && (
        <div
          className="last-refresh"
          style={{ top: `${headerH}px` } as CSSProperties}
          aria-hidden="true"
        >
          {tr("Aktualizováno")} <RelUpdated from={fetchedAt} />
        </div>
      )}
      <header className="topbar" ref={headerRef}>
        <div className="hb-main">
          <span className="hb-brand" aria-hidden="true">
            <img
              src={resolvedTheme === "light" ? "/logo-light.svg" : "/logo.svg"}
              alt=""
              className="hb-logo-img"
            />
          </span>
          <div className="hb-title">
            <span className="hb-brandname">
              zmoknu<span className="hb-q">?</span>
            </span>
            {answer && (
              <span className={`hb-answer ${answer.level}`}>{answer.text}</span>
            )}
          </div>
          <div className="hb-side">
            {/* Vypnutá poloha má vlastní tlačítko vpravo od místa; zapnutá je jen
                ikonkou uvnitř něj. Stejně funguje „dnes“ u dne pod tím. */}
            <div className="hb-controls">
              <button
                type="button"
                className="hb-pick hb-place"
                onClick={() => setSearchOpen(true)}
                title={
                  followLocation
                    ? `${placeDetail ?? location.name} (${tr("Moje poloha")})`
                    : tr("Vybrat místo")
                }
              >
                <span className="hb-pick-label">
                  {followLocation
                    ? placeDetail ?? location.name
                    : location.name}
                </span>
                {followLocation &&
                  (locating ? (
                    <span className="spinner hb-locate-spin" />
                  ) : (
                    <LocationArrowGlyph size={16} className="hb-pick-icon" />
                  ))}
              </button>
              {!followLocation && !radarOpen && (
                <button
                  type="button"
                  className="hb-pick hb-place hb-icon"
                  onClick={handleLocate}
                  disabled={locating}
                  title={tr("Použít moji polohu")}
                  aria-label={tr("Použít moji polohu")}
                >
                  {locating ? (
                    <span className="spinner hb-locate-spin" />
                  ) : (
                    <LocationArrowGlyph size={16} />
                  )}
                </button>
              )}
            </div>
            <div className="hb-controls hb-row2">
              {forecast ? (
                <button
                  ref={dayBtnRef}
                  type="button"
                  className={`hb-pick hb-day tb-daygroup ${
                    dayPanelOpen ? "open" : ""
                  }`}
                  onClick={() => setDayPanelOpen((o) => !o)}
                  aria-expanded={dayPanelOpen}
                  title={tr("Vybrat den")}
                >
                  <span className="hb-pick-label">
                    {dayHeader(selectedDate || today)}
                  </span>
                  {(!selectedDate || selectedDate === today) && (
                    <CalendarDayGlyph day={todayDayNum} />
                  )}
                </button>
              ) : (
                <span className="hb-pick hb-day-static" aria-hidden="true">
                  <span className="hb-pick-label">{dayHeader(today)}</span>
                  <CalendarDayGlyph day={todayDayNum} />
                </span>
              )}
              {forecast && selectedDate && selectedDate !== today && (
                <button
                  type="button"
                  className="hb-pick hb-day hb-icon"
                  onClick={() => setSelectedDate(today)}
                  title={tr("Přejít na dnešek")}
                  aria-label={tr("Přejít na dnešek")}
                >
                  <CalendarDayGlyph day={todayDayNum} />
                </button>
              )}
            </div>
          </div>
        </div>
        {forecast && dayPanelOpen && (
          <div
            ref={dayPanelRef}
            className="tb-daypanel tb-daygroup"
            style={
              {
                "--arrow-x": dayArrowX != null ? `${dayArrowX}px` : "50%",
              } as CSSProperties
            }
          >
            <span className="tb-daypanel-arrow" aria-hidden="true" />
            <DaySelector
              days={forecast.daily}
              selected={selectedDate}
              onSelect={(d) => setSelectedDate(d)}
              onLoadPast={loadMoreHistory}
              canLoadPast={pastDays < 92}
              utcOffset={forecast.utcOffsetSeconds}
            />
          </div>
        )}
      </header>

      {notifyOpen && <NotifySettings onClose={() => setNotifyOpen(false)} />}

      {savedOpen && (
        <Modal
          className="saved-sheet"
          title={tr("Uložené předpovědi")}
          onClose={() => setSavedOpen(false)}
        >
          <p className="load-failed-text">
            {tr(
              "Ukládají se samy pro oblíbená a naposledy otevřená místa. Hodí se bez připojení nebo při výpadku."
            )}
          </p>
          <SavedForecasts location={location} onOpen={openSaved} />
        </Modal>
      )}

      {customizeOpen && (
        <CustomizeContent
          defs={WIDGET_DEFS}
          enabled={enabledOrder}
          hidden={hiddenOrder}
          onChange={(en, hi) => {
            setWidgetEnabled(en);
            setWidgetHidden(hi);
          }}
          onClose={() => setCustomizeOpen(false)}
        />
      )}

      <SearchBar
        open={searchOpen}
        onClose={() => setSearchOpen(false)}
        current={location}
        followLocation={followLocation}
        elevation={elevationM}
        onSelect={selectLocation}
        onLocate={handleLocate}
        locating={locating}
        favorites={favorites}
        isCurrentFav={isCurrentFav}
        onToggleCurrent={toggleFavorite}
        onToggleFavorite={toggleFavoriteFor}
        onRemove={removeFavorite}
        onRename={renameFavorite}
        history={history}
        onPushHistory={pushHistory}
        onClearHistory={clearHistory}
      />

      {notice && forecast && <div className="banner notice">{notice}</div>}
      {savedView && forecast && fetchedAt != null && (
        <div className="banner offline nodata-notice">
          <span>
            {tr(
              savedView === "offline"
                ? "Jste offline – zobrazuji uloženou předpověď z {when} ({rel})."
                : "Uložená předpověď z {when} ({rel}).",
              {
                when: savedAtLabel(fetchedAt),
                rel: relUpdated(fetchedAt, Date.now()),
              }
            )}
          </span>
          <button
            type="button"
            className="nodata-switch"
            disabled={loading}
            onClick={() => setReloadTick((t) => t + 1)}
          >
            {loading ? tr("Načítám…") : tr("Načíst čerstvou")}
          </button>
        </div>
      )}
      {error && !loading && !forecast && !radarOpen && (
        <LoadFailed
          message={error}
          location={location}
          onRetry={() => setReloadTick((t) => t + 1)}
          onOpen={openSaved}
          onAutoModel={
            model !== DEFAULT_MODEL ? () => setModel(DEFAULT_MODEL) : undefined
          }
        />
      )}
      {loading && !forecast ? (
        <>
          {slowSaved && (
            <div className="banner notice nodata-notice">
              <span>
                {tr(
                  "Načítání trvá dlouho. Máme pro toto místo uloženou předpověď z {when} ({rel}).",
                  {
                    when: savedAtLabel(slowSaved.at),
                    rel: relUpdated(slowSaved.at, Date.now()),
                  }
                )}
              </span>
              <button
                type="button"
                className="nodata-switch"
                onClick={() => showSaved(slowSaved)}
              >
                {tr("Zobrazit uloženou předpověď")}
              </button>
            </div>
          )}
          <Skeleton />
        </>
      ) : forecast && !radarOpen ? (
        <main className="content">
          <div className="col-main">
            {!selectedHasData && (
              <div className="banner notice nodata-notice">
                <span>
                  {tr(
                    "Pro tento den nemá model {model} předpověď – nejde dál než jeho horizont.",
                    { model: modelLabel(model) }
                  )}
                </span>
                {model !== DEFAULT_MODEL && (
                  <button
                    type="button"
                    className="nodata-switch"
                    onClick={() => setModel(DEFAULT_MODEL)}
                  >
                    {tr("Přepnout na Automaticky")}
                  </button>
                )}
              </div>
            )}
            {(() => {
              const els: Record<string, ReactNode> = {
                alerts: (
                  <WeatherAlertsMemo
                    lat={location.latitude}
                    lon={location.longitude}
                  />
                ),
                climate: (
                  <ClimateMemo
                    location={location}
                    favorites={favorites}
                    history={history}
                    isCurrentFav={isCurrentFav}
                    onToggleCurrent={toggleFavorite}
                    onToggleFavorite={toggleFavoriteFor}
                    onRemove={removeFavorite}
                    onRename={renameFavorite}
                    onPushHistory={pushHistory}
                    onClearHistory={clearHistory}
                    onChangeLocation={openSearch}
                  />
                ),
                summary:
                  viewDay && dayHasData ? (
                    <SmartSummaryMemo
                      day={viewDay}
                      hourly={forecast.hourly}
                      date={viewDate}
                      isToday={viewDate === today}
                      isPast={viewDate < today}
                      minutely={forecast.minutely15}
                      current={forecast.current}
                      lat={location.latitude}
                      lon={location.longitude}
                      utcOffset={forecast.utcOffsetSeconds}
                      feelsMax={feelsMax}
                      feelsMin={feelsMin}
                      onOpenRadar={openRadar}
                      onRainSoon={setRainSoon}
                    />
                  ) : null,
                bio: dayHasData ? (
                  <BioForecastMemo
                    hourly={forecast.hourly}
                    date={viewDate}
                    air={air[viewDate] ?? null}
                    lat={location.latitude}
                    lon={location.longitude}
                  />
                ) : null,
                meteogram: dayHasData ? (
                  <MeteogramMemo
                    hourly={forecast.hourly}
                    activeDate={viewDate}
                    lat={location.latitude}
                    lon={location.longitude}
                    model={model}
                    theme={resolvedTheme}
                    utcOffset={forecast.utcOffsetSeconds}
                    onSelectDay={setSelectedDate}
                    onLoadPast={loadMoreHistory}
                  />
                ) : null,
                wear:
                  viewDay && dayHasData ? (
                    <WhatToWearMemo
                      day={viewDay}
                      feelsMax={feelsMax}
                      feelsMin={feelsMin}
                      wakeRainSum={wakeRainSum}
                      wakeRainProb={wakeRainProb}
                      hourly={forecast.hourly}
                      date={viewDate}
                    />
                  ) : null,
                snow: dayHasData ? (
                  <SnowCardMemo
                    hourly={forecast.hourly}
                    date={viewDate}
                    utcOffset={forecast.utcOffsetSeconds}
                    elevation={forecast.elevation}
                  />
                ) : null,
                outlook: (
                  <HourlyForecastMemo
                    hourly={forecast.hourly}
                    activeDate={viewDate}
                    utcOffset={forecast.utcOffsetSeconds}
                    onSelectDay={setSelectedDate}
                  />
                ),
                webcams: (
                  <WebcamsMemo
                    lat={location.latitude}
                    lon={location.longitude}
                  />
                ),
                details:
                  viewDay && dayHasData ? (
                    <DayDetailsMemo
                      timezone={forecast.timezone}
                      day={viewDay}
                      air={air[viewDate] ?? null}
                      date={viewDate}
                      lat={location.latitude}
                      lon={location.longitude}
                      hourly={forecast.hourly}
                    />
                  ) : null,
              };
              return enabledOrder.map((id) => (
                <Fragment key={id}>{els[id]}</Fragment>
              ));
            })()}
          </div>
        </main>
      ) : null}

      {radarOpen && (
        <div className="radar-fullscreen radar-tab-bg" aria-hidden="true" />
      )}
      {radarMounted && (
        <Suspense fallback={null}>
          <RadarErrorBoundary>
            <RadarMap
              location={location}
              radar={radar}
              radarStatus={radarStatus}
              favorites={favorites}
              onSelect={selectLocation}
              onLocate={handleLocate}
              followLocation={followLocation}
              locating={locating}
              modal
              visible={radarOpen}
              onClose={() => setTab("forecast")}
            />
          </RadarErrorBoundary>
        </Suspense>
      )}

      {!radarOpen && (
        <footer className="footer">
          <div className="footer-top">
            <div className="footer-about">
              <div className="footer-brand">
                <img
                  src={
                    resolvedTheme === "light" ? "/logo-light.svg" : "/logo.svg"
                  }
                  alt=""
                  className="footer-logo"
                  aria-hidden="true"
                />
                <span className="footer-brandname">
                  zmoknu<span className="footer-brand-q">?</span>
                </span>
              </div>
              <p className="footer-note">
                {tr(
                  "Vzniklo z frustrace, že chybělo počasí s intuitivním UX a přehledným zobrazením dat bez paywallu a reklam."
                )}
              </p>
              <p className="footer-contact">
                — <span className="footer-name">Jan Václavík</span>
                {" · "}
                <a href="mailto:jvaclavik@gmail.com">{tr("Dejte mi vědět")}</a>
                {tr(", jak se vám líbí.")}
              </p>
            </div>

            <div className="footer-actions">
              <InstallHint />

              <button
                type="button"
                className="footer-icon-btn"
                onClick={() => {
                  posthog.capture("notification_settings_opened");
                  setNotifyOpen(true);
                }}
                title={tr("Upozornění na počasí")}
                aria-label={tr("Upozornění na počasí")}
              >
                <BellGlyph />
              </button>

              <button
                type="button"
                className="footer-icon-btn"
                onClick={shareLink}
                title={shared ? tr("Odkaz zkopírován") : tr("Sdílet odkaz")}
                aria-label={
                  shared ? tr("Odkaz zkopírován") : tr("Sdílet odkaz")
                }
              >
                {shared ? <CheckGlyph /> : <ShareGlyph />}
              </button>

              <Donate />
            </div>
          </div>

          <div className="footer-settings">
            <span className="footer-settings-kicker">{tr("Nastavení")}</span>
            <label className="settings-model">
              <span className="settings-model-label">
                {tr("Zdroj dat (model)")}
              </span>
              <select
                className="settings-model-select"
                value={model}
                onChange={(e) => {
                  posthog.capture("weather_model_changed", {
                    model: e.target.value,
                  });
                  setModel(e.target.value);
                }}
              >
                {WEATHER_MODELS.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.flag} {tr(m.label)}
                  </option>
                ))}
              </select>
            </label>
            <div className="footer-settings-right">
              <button
                type="button"
                className="footer-customize"
                onClick={() => setSavedOpen(true)}
              >
                <SavedGlyph />
                {tr("Uložené předpovědi")}
              </button>
              <button
                type="button"
                className="footer-customize"
                onClick={() => {
                  posthog.capture("customize_opened");
                  setCustomizeOpen(true);
                }}
              >
                <GearGlyph />
                {tr("Přizpůsobit obsah")}
              </button>
              <div
                className="lang-switch"
                role="group"
                aria-label={tr("jazyk")}
              >
                <button
                  type="button"
                  className={`lang-btn ${lang === "cs" ? "active" : ""}`}
                  onClick={() => {
                    posthog.capture("language_changed", { language: "cs" });
                    setLang("cs");
                  }}
                  aria-pressed={lang === "cs"}
                  title="Čeština"
                >
                  <FlagCZ />
                </button>
                <button
                  type="button"
                  className={`lang-btn ${lang === "en" ? "active" : ""}`}
                  onClick={() => {
                    posthog.capture("language_changed", { language: "en" });
                    setLang("en");
                  }}
                  aria-pressed={lang === "en"}
                  title="English"
                >
                  <FlagEN />
                </button>
              </div>
              <button
                type="button"
                className="footer-icon-btn"
                onClick={() => {
                  posthog.capture("theme_toggled", { from: themeMode });
                  cycleTheme();
                }}
                aria-label={
                  themeMode === "system"
                    ? tr("Podle systému")
                    : themeMode === "light"
                    ? tr("Světlý režim")
                    : tr("Tmavý režim")
                }
                title={
                  themeMode === "system"
                    ? tr("Podle systému")
                    : themeMode === "light"
                    ? tr("Světlý režim")
                    : tr("Tmavý režim")
                }
              >
                {themeMode === "system" ? (
                  <SystemGlyph />
                ) : themeMode === "light" ? (
                  <SunGlyph />
                ) : (
                  <MoonGlyph />
                )}
              </button>
            </div>
          </div>

          <div className="footer-bottom">
            <div className="footer-links">
              <a href="https://open-meteo.com" target="_blank" rel="noreferrer">
                Data: Open-Meteo (CC BY 4.0)
              </a>
              <span className="footer-sep">·</span>
              <a
                href="https://github.com/jvaclavik/zmoknu"
                target="_blank"
                rel="noreferrer"
              >
                GitHub
              </a>
              <span className="footer-sep">·</span>
              <a
                href="https://github.com/jvaclavik/zmoknu/blob/main/LICENSE"
                target="_blank"
                rel="noreferrer"
              >
                AGPL-3.0
              </a>
            </div>

            <div className="footer-meta">
              {fetchedAt != null && (
                <p
                  className="footer-updated"
                  title={new Date(fetchedAt).toLocaleString(
                    lang === "en" ? "en-GB" : "cs-CZ"
                  )}
                >
                  {tr("Aktualizováno")} <RelUpdated from={fetchedAt} />
                </p>
              )}
              <ReloadPrompt />
            </div>
          </div>
        </footer>
      )}

      <nav className="app-tabs" aria-label={tr("Zobrazení")}>
        <div className="app-tabs-inner" role="tablist">
          <button
            type="button"
            role="tab"
            className={`app-tab${tab === "forecast" ? " active" : ""}`}
            aria-selected={tab === "forecast"}
            onClick={() => setTab("forecast")}
          >
            <ForecastGlyph />
            <span>{tr("Předpověď")}</span>
          </button>
          <button
            type="button"
            role="tab"
            className={`app-tab${tab === "radar" ? " active" : ""}`}
            aria-selected={tab === "radar"}
            onClick={() => {
              if (tab !== "radar") posthog.capture("radar_opened");
              setTab("radar");
            }}
          >
            <RadarGlyph />
            <span>{tr("Radar")}</span>
          </button>
        </div>
      </nav>
    </div>
  );
}

function skyTheme(code: number, isDay: boolean): string {
  if (!isDay) return "night";
  const icon = describeWeather(code).icon;
  if (icon === "clear" || icon === "partly") return "clear";
  if (icon === "rain" || icon === "drizzle" || icon === "thunder")
    return "rain";
  if (icon === "snow" || icon === "sleet") return "snow";
  return "cloud";
}

function BellGlyph() {
  return (
    <svg
      width="18"
      height="18"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M6 9a6 6 0 0 1 12 0c0 5 2 6 2 6H4s2-1 2-6" />
      <path d="M10 20a2 2 0 0 0 4 0" />
    </svg>
  );
}

function ShareGlyph() {
  return (
    <svg
      width="18"
      height="18"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <circle cx="18" cy="5" r="2.6" />
      <circle cx="6" cy="12" r="2.6" />
      <circle cx="18" cy="19" r="2.6" />
      <path d="M8.3 10.8 15.7 6.4M8.3 13.2l7.4 4.4" />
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
      stroke="currentColor"
      strokeWidth="2.2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M20 6 9 17l-5-5" />
    </svg>
  );
}

function SunGlyph() {
  return (
    <svg
      width="17"
      height="17"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <circle cx="12" cy="12" r="4" />
      <path d="M12 2v2.5M12 19.5V22M4.9 4.9l1.8 1.8M17.3 17.3l1.8 1.8M2 12h2.5M19.5 12H22M4.9 19.1l1.8-1.8M17.3 6.7l1.8-1.8" />
    </svg>
  );
}

function MoonGlyph() {
  return (
    <svg
      width="17"
      height="17"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5z" />
    </svg>
  );
}

function SystemGlyph() {
  // „Auto" motiv – kruh s vyplněnou levou polovinou (kontrast světlo/tma).
  return (
    <svg width="17" height="17" viewBox="0 0 24 24" aria-hidden="true">
      <circle
        cx="12"
        cy="12"
        r="9"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.8"
      />
      <path d="M12 3a9 9 0 0 0 0 18z" fill="currentColor" />
    </svg>
  );
}

function GearGlyph() {
  return (
    <svg
      width="17"
      height="17"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <circle cx="12" cy="12" r="3.2" />
      <path d="M19.4 13a1.7 1.7 0 0 0 .34 1.87l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.7 1.7 0 0 0-1.87-.34 1.7 1.7 0 0 0-1 1.56V21a2 2 0 1 1-4 0v-.09A1.7 1.7 0 0 0 8.5 19.3a1.7 1.7 0 0 0-1.87.34l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.7 1.7 0 0 0 .34-1.87 1.7 1.7 0 0 0-1.56-1H3a2 2 0 1 1 0-4h.09A1.7 1.7 0 0 0 4.7 8.5a1.7 1.7 0 0 0-.34-1.87l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.7 1.7 0 0 0 1.87.34H9a1.7 1.7 0 0 0 1-1.56V3a2 2 0 1 1 4 0v.09a1.7 1.7 0 0 0 1 1.56 1.7 1.7 0 0 0 1.87-.34l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.7 1.7 0 0 0-.34 1.87V9a1.7 1.7 0 0 0 1.56 1H21a2 2 0 1 1 0 4h-.09a1.7 1.7 0 0 0-1.51 1z" />
    </svg>
  );
}

function ForecastGlyph() {
  return (
    <svg
      width="22"
      height="22"
      viewBox="0 0 24 24"
      fill="none"
      aria-hidden="true"
    >
      <path
        d="M7.2 15.2h9.4a3.2 3.2 0 0 0 .3-6.4 4.5 4.5 0 0 0-8.5-1.2 3.4 3.4 0 0 0-1.2 7.6z"
        stroke="currentColor"
        strokeWidth="1.7"
        strokeLinejoin="round"
      />
      <path
        d="M8.4 18.2 7.6 21M12 17.8 11.2 20.6M15.6 18.2 14.8 21"
        stroke="currentColor"
        strokeWidth="1.7"
        strokeLinecap="round"
      />
    </svg>
  );
}

function RadarGlyph() {
  return (
    <svg
      width="22"
      height="22"
      viewBox="0 0 24 24"
      fill="none"
      aria-hidden="true"
    >
      <circle cx="12" cy="12" r="9" stroke="currentColor" strokeWidth="1.8" />
      <circle
        cx="12"
        cy="12"
        r="5"
        stroke="currentColor"
        strokeWidth="1.5"
        opacity="0.6"
      />
      <circle cx="12" cy="12" r="1.6" fill="currentColor" />
      <path
        d="M12 12L19 7"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
      />
    </svg>
  );
}

function RefreshGlyph() {
  return (
    <svg
      width="18"
      height="18"
      viewBox="0 0 24 24"
      fill="none"
      aria-hidden="true"
    >
      <path
        d="M20 11a8 8 0 1 0-.9 4.5"
        stroke="currentColor"
        strokeWidth="2.2"
        strokeLinecap="round"
      />
      <path
        d="M20 4v6h-6"
        stroke="currentColor"
        strokeWidth="2.2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function FlagCZ() {
  return (
    <svg width="22" height="16" viewBox="0 0 6 4" aria-hidden="true">
      <rect width="6" height="2" y="0" fill="#fff" />
      <rect width="6" height="2" y="2" fill="#d7141a" />
      <path d="M0 0l3 2-3 2z" fill="#11457e" />
    </svg>
  );
}

function FlagEN() {
  return (
    <svg width="22" height="16" viewBox="0 0 60 40" aria-hidden="true">
      <rect width="60" height="40" fill="#012169" />
      <path d="M0 0l60 40M60 0L0 40" stroke="#fff" strokeWidth="8" />
      <path d="M0 0l60 40M60 0L0 40" stroke="#c8102e" strokeWidth="4" />
      <path d="M30 0v40M0 20h60" stroke="#fff" strokeWidth="12" />
      <path d="M30 0v40M0 20h60" stroke="#c8102e" strokeWidth="7" />
    </svg>
  );
}

function SavedGlyph() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path
        d="M12 4v10M8 10.5l4 4 4-4M4.5 16v2.5A1.5 1.5 0 0 0 6 20h12a1.5 1.5 0 0 0 1.5-1.5V16"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function CalendarDayGlyph({ day }: { day: number }) {
  return (
    <svg
      width="18"
      height="18"
      viewBox="0 0 24 24"
      fill="none"
      aria-hidden="true"
    >
      <rect
        x="3"
        y="5"
        width="18"
        height="16"
        rx="2"
        stroke="currentColor"
        strokeWidth="2"
      />
      <path d="M3 9h18" stroke="currentColor" strokeWidth="2" />
      <path
        d="M8 3v4M16 3v4"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
      />
      <text
        x="12"
        y="17.5"
        textAnchor="middle"
        fill="currentColor"
        fontSize="9"
        fontWeight="700"
        fontFamily="system-ui, -apple-system, sans-serif"
      >
        {day}
      </text>
    </svg>
  );
}
