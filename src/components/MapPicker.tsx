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

interface PreviewProps extends MapCenter {
  locationKey: string;
  /** Špendlík kreslí rodič (vidět je i bez WebGL), mapa jím jen hýbe. */
  pinRef: RefObject<HTMLElement>;
  /** Klepnutí do mapy bez tažení. */
  onOpen: () => void;
}

export interface MapPreviewHandle {
  /** `moved` = uživatel náhled posunul mimo původní místo. */
  getView: () => { center: MapCenter; zoom: number; moved: boolean } | null;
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
  options: Partial<maplibregl.MapOptions>
) {
  const map = new maplibregl.Map({
    container,
    style: darkStyle,
    center: [center.lon, center.lat],
    zoom,
    ...options,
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
  { lat, lon, locationKey, pinRef, onOpen }: PreviewProps,
  ref: ForwardedRef<MapPreviewHandle>
) {
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const [initial] = useState({ lat, lon });

  const place = useRef({ lat, lon });
  place.current = { lat, lon };
  const onOpenRef = useRef(onOpen);
  onOpenRef.current = onOpen;

  useImperativeHandle(
    ref,
    () => ({
      getView: () => {
        const map = mapRef.current;
        if (!map) return null;
        const c = map.getCenter().wrap();
        const p = map.project([place.current.lon, place.current.lat]);
        const mid = map.project(map.getCenter());
        return {
          center: { lat: c.lat, lon: c.lng },
          zoom: map.getZoom(),
          moved: Math.hypot(p.x - mid.x, p.y - mid.y) > 1,
        };
      },
    }),
    []
  );

  useLayoutEffect(() => {
    if (!containerRef.current) return;
    let map: maplibregl.Map;
    try {
      map = createPickerMap(
        containerRef.current,
        initial,
        PREVIEW_ZOOM,
        {
          attributionControl: { compact: true },
          // Zoom kolem středu, ať místo při přiblížení neuteče z náhledu.
          scrollZoom: { around: "center" },
          touchZoomRotate: { around: "center" },
          doubleClickZoom: false,
          dragRotate: false,
          touchPitch: false,
          keyboard: false,
        }
      );
    } catch {
      // Pokud WebGL není dostupné, zůstane přístupné tlačítko náhledu.
      return;
    }
    mapRef.current = map;
    map.touchZoomRotate.disableRotation();
    // Klávesnice a čtečky používají tlačítko náhledu, ne plátno.
    map.getCanvas().setAttribute("aria-hidden", "true");
    map.getCanvas().tabIndex = -1;
    const pin = pinRef.current;
    const placePin = () => {
      if (!pin) return;
      const p = map.project([place.current.lon, place.current.lat]);
      pin.style.left = `${p.x}px`;
      pin.style.top = `${p.y}px`;
    };
    map.on("move", placePin);
    map.on("resize", placePin);
    map.on("click", () => onOpenRef.current());
    return () => {
      if (pin) pin.style.left = pin.style.top = "";
      mapRef.current = null;
      map.remove();
    };
  }, [initial, pinRef]);

  useLayoutEffect(() => {
    mapRef.current?.jumpTo({ center: [lon, lat], zoom: PREVIEW_ZOOM });
  }, [lat, lon, locationKey]);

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
      { attributionControl: false }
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

      <div className="mappick-map">
        {/* MapLibre si kontejner spravuje sám – pin proto leží vedle, ne uvnitř. */}
        <div className="mappick-canvas" ref={containerRef} />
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
