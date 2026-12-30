// Sdílené vizuální stupnice pro srážky a vítr (meteogram, hodinový výhled,
// karta oblečení), ať stejná hodnota vypadá všude stejně.

// Průhlednost textu srážek podle pravděpodobnosti deště (vyšší šance = sytější).
export function precipOpacity(prob: number): number {
  if (!(prob > 0)) return 0.6;
  return 0.3 + 0.7 * (Math.min(100, prob) / 100);
}

// Barva větru podle síly (m/s) – stejné prahy jako WIND_BANDS v meteogramu.
export function windBandColor(ms: number): string {
  if (!Number.isFinite(ms)) return "#5bd99a";
  if (ms >= 15) return "#d94ea6";
  if (ms >= 10) return "#ff6b6b";
  if (ms >= 5) return "#f0a33c";
  return "#5bd99a";
}
