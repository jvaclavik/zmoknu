import {
  forwardRef,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useRef,
  useState,
  type ForwardedRef,
  type RefObject,
} from "react";
import maplibregl from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
import { tr } from "../lib/i18n";
import { useBodyScrollLock } from "../lib/scrollLock";
import { darkStyle, loadTouristStyle } from "../lib/mapStyle";

interface MapCenter {
  lat: number;
  lon: number;
}

const PREVIEW_ZOOM = 8;
const WHEEL_PIXELS_PER_ZOOM_LEVEL = 300;

interface PreviewProps extends MapCenter {
  locationKey: string;
  wheelTarget: RefObject<HTMLDivElement>;
}

export interface MapPreviewHandle {
  getZoom: () => number | undefined;
}

interface Props {
  open: boolean;
  initial: MapCenter;
  fromPreview?: boolean;
  initialZoom?: number;
  onCancel: () => void;
  onConfirm: (lat: number, lon: number, atInitialCenter: boolean) => void;
}

function createPickerMap(
  container: HTMLDivElement,
  center: MapCenter,
  zoom: number,
  interactive: boolean
) {
  const map = new maplibregl.Map({
    container,
    style: darkStyle,
    center: [center.lon, center.lat],
    zoom,
    interactive,
    attributionControl: interactive ? false : { compact: true },
  });
  let removed = false;
  map.once("remove", () => {
    removed = true;
  });
  loadTouristStyle()
    .then((style) => {
      if (!removed) map.setStyle(style);
    })
    .catch(() => {
      /* fallback zůstane tmavý CARTO podklad */
    });
  return map;
}

export const MapPreview = forwardRef(function MapPreview(
  { lat, lon, locationKey, wheelTarget }: PreviewProps,
  ref: ForwardedRef<MapPreviewHandle>
) {
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const [initial] = useState({ lat, lon });

  useImperativeHandle(ref, () => ({ getZoom: () => mapRef.current?.getZoom() }), []);

  useLayoutEffect(() => {
    if (!containerRef.current) return;
    let map: maplibregl.Map;
    try {
      map = createPickerMap(
        containerRef.current,
        initial,
        PREVIEW_ZOOM,
        false
      );
    } catch {
      // Pokud WebGL není dostupné, zůstane přístupné tlačítko náhledu.
      return;
    }
    mapRef.current = map;
    map.getCanvas().setAttribute("aria-hidden", "true");
    return () => {
      mapRef.current = null;
      map.remove();
    };
  }, [initial]);

  useLayoutEffect(() => {
    mapRef.current?.jumpTo({ center: [lon, lat], zoom: PREVIEW_ZOOM });
  }, [lat, lon, locationKey]);

  useEffect(() => {
    const target = wheelTarget.current;
    if (!target) return;

    const zoomOnWheel = (event: WheelEvent) => {
      const map = mapRef.current;
      const mode = event.deltaMode;
      let pixels = event.deltaY;
      if (!map || pixels === 0) return;

      event.preventDefault();
      if (mode === WheelEvent.DOM_DELTA_LINE) pixels *= 40;
      if (mode === WheelEvent.DOM_DELTA_PAGE) pixels *= target.clientHeight;
      map.setZoom(map.getZoom() - pixels / WHEEL_PIXELS_PER_ZOOM_LEVEL);
    };

    target.addEventListener("wheel", zoomOnWheel, { passive: false });
    return () => target.removeEventListener("wheel", zoomOnWheel);
  }, [wheelTarget]);

  return <div className="locpick-preview-map" ref={containerRef} />;
});

// Výběr místa na mapě: MapLibre s pevným křížem uprostřed. Uživatel posouvá
// mapou a potvrzením vezmeme střed (map.getCenter()).
export default function MapPicker({
  open,
  initial,
  fromPreview,
  initialZoom,
  onCancel,
  onConfirm,
}: Props) {
  const containerRef = useRef<HTMLDivElement>(null);
  const backRef = useRef<HTMLButtonElement>(null);
  const initialCenter = useRef<maplibregl.LngLat | null>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const [center, setCenter] = useState(initial);

  useEffect(() => {
    if (!open || !containerRef.current) return;
    const map = createPickerMap(
      containerRef.current,
      initial,
      initialZoom ?? PREVIEW_ZOOM,
      true
    );
    mapRef.current = map;
    initialCenter.current = map.getCenter().wrap();
    map.addControl(new maplibregl.NavigationControl({ showCompass: false }), "top-left");

    const onMove = () => {
      const c = map.getCenter();
      setCenter({ lat: c.lat, lon: c.lng });
    };
    map.on("move", onMove);
    onMove();

    return () => {
      map.off("move", onMove);
      map.remove();
      mapRef.current = null;
    };
  }, [open, initial, fromPreview, initialZoom]);

  useBodyScrollLock(open);
  useEffect(() => {
    if (open) backRef.current?.focus({ preventScroll: true });
  }, [open]);

  if (!open) return null;

  function confirm() {
    const position = mapRef.current?.getCenter();
    const start = initialCenter.current;
    if (!position || !start) return;
    const longitudeDelta = Math.abs(position.wrap().lng - start.lng);
    const atInitialCenter =
      Math.abs(position.lat - start.lat) < 1e-7 &&
      Math.min(longitudeDelta, Math.abs(360 - longitudeDelta)) < 1e-7;
    onConfirm(position.lat, position.lng, atInitialCenter);
  }

  return (
    <div
      className="mappick"
      role="dialog"
      aria-modal="true"
      aria-label={tr("Vybrat na mapě")}
    >
      <div className="mappick-head">
        <button
          ref={backRef}
          type="button"
          className="mappick-back"
          onClick={onCancel}
          aria-label={tr("Zpět")}
        >
          <BackGlyph />
          <span>{tr("Zpět")}</span>
        </button>
        <span className="mappick-coords">
          {center.lat.toFixed(4)}, {center.lon.toFixed(4)}
        </span>
      </div>

      <div className="mappick-map" ref={containerRef}>
        <span className="mappick-crosshair" aria-hidden="true">
          <PinGlyph />
        </span>
      </div>

      <div className="mappick-foot">
        <button
          type="button"
          className="mappick-confirm"
          onClick={confirm}
        >
          {tr("Vybrat toto místo")}
        </button>
      </div>
    </div>
  );
}

function BackGlyph() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path d="M15 6l-6 6 6 6" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function PinGlyph() {
  return (
    <svg width="34" height="34" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path
        d="M12 22s7-6.2 7-11a7 7 0 1 0-14 0c0 4.8 7 11 7 11z"
        fill="var(--accent)"
        stroke="#05203a"
        strokeWidth="1.5"
        strokeLinejoin="round"
      />
      <circle cx="12" cy="11" r="2.5" fill="#fff" />
    </svg>
  );
}
