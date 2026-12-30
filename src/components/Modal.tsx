import { useEffect, useRef, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { tr } from "../lib/i18n";
import { useBodyScrollLock } from "../lib/scrollLock";

/** Zavírací křížek – stejný ve všech modalech, 44×44 px kvůli dotyku. */
export function ModalClose({ onClose }: { onClose: () => void }) {
  return (
    <button
      type="button"
      className="modal-close"
      onClick={onClose}
      aria-label={tr("Zavřít")}
    >
      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" aria-hidden="true">
        <path
          d="M6 6l12 12M18 6L6 18"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
        />
      </svg>
    </button>
  );
}

interface Props {
  title: string;
  onClose: () => void;
  /** Třída panelu (šířka apod.). */
  className?: string;
  children: ReactNode;
}

/**
 * Společný modal: zamkne scroll stránky, zavře se křížkem, klepnutím mimo panel
 * i klávesou Escape a po zavření vrátí focus tam, odkud se otevřel.
 */
export default function Modal({ title, onClose, className, children }: Props) {
  const sheetRef = useRef<HTMLDivElement>(null);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;

  useBodyScrollLock(true);

  useEffect(() => {
    const opener = document.activeElement;
    sheetRef.current?.focus({ preventScroll: true });
    return () => {
      if (opener instanceof HTMLElement) opener.focus({ preventScroll: true });
    };
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      // Zavřít jen modal, ne i to, co je pod ním (např. radar na celou obrazovku).
      e.stopPropagation();
      closeRef.current();
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, []);

  return createPortal(
    <div className="dbg-modal" role="dialog" aria-modal="true" aria-label={title}>
      <div className="dbg-backdrop" onClick={onClose} />
      <div
        ref={sheetRef}
        tabIndex={-1}
        className={`dbg-sheet${className ? ` ${className}` : ""}`}
      >
        <div className="dbg-head">
          <h2>{title}</h2>
          <ModalClose onClose={onClose} />
        </div>
        {children}
      </div>
    </div>,
    document.body,
  );
}
