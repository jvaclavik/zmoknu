import type { Webcam } from "../lib/webcams";
import { tr } from "../lib/i18n";
import Modal from "./Modal";

// Povinná atribuce Windy (Terms of Use → Courtesy). Nesmí chybět tam, kde se
// webkamery zobrazují. Znění a odkazy dle specifikace Windy.
export function WindyCourtesy() {
  return (
    <span className="windy-courtesy">
      {tr("Webkamery poskytuje")}{" "}
      <a href="https://www.windy.com/" target="_blank" rel="noopener noreferrer">
        windy.com
      </a>
    </span>
  );
}

interface Props {
  webcam: Webcam;
  onClose: () => void;
}

export default function WebcamModal({ webcam, onClose }: Props) {
  // Embed (timelapse přehrávač) splňuje podmínku „link every image“, takže
  // uživatele nikam neposíláme. Když embed není, ukážeme aspoň náhled.
  const embed = webcam.dayEmbed || webcam.liveEmbed;
  const bits = [
    webcam.city,
    webcam.distanceKm != null ? `${webcam.distanceKm} km` : "",
  ].filter(Boolean);

  return (
    <Modal className="webcam-sheet" title={webcam.title} onClose={onClose}>
      <div className="webcam-modal-view">
        {embed ? (
          <iframe
            src={embed}
            title={webcam.title}
            loading="lazy"
            allow="autoplay; fullscreen"
            allowFullScreen
          />
        ) : webcam.preview ? (
          <img src={webcam.preview} alt={webcam.title} loading="lazy" />
        ) : null}
      </div>
      <div className="webcam-modal-info">
        {bits.length > 0 && (
          <div className="webcam-modal-meta">{bits.join(" · ")}</div>
        )}
        <WindyCourtesy />
      </div>
    </Modal>
  );
}
