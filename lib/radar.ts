/** The zoom setting, 1 (widest) to 9 (closest). 5 is about 600 miles across the portrait map. */
export const RADAR_ZOOM = { min: 1, max: 9, normal: 5 };

/** Which map tiles to load, and how much to enlarge them. `shrink` fits the same area in a smaller map. The free radar stops at level 7. */
export function radarView(zoom: number, shrink = 1): { z: number; scale: number } {
  const n = Number.isFinite(zoom) ? Math.min(RADAR_ZOOM.max, Math.max(RADAR_ZOOM.min, zoom)) : RADAR_ZOOM.normal;
  const at6 = 1.6 * 2 ** ((n - RADAR_ZOOM.normal) * 0.375) * shrink;
  const z = Math.min(7, 6 + Math.floor(Math.log2(at6)));
  return { z, scale: at6 * 2 ** (6 - z) };
}

/** Miles covered by the full width of the portrait map. */
export function radarMiles(zoom: number, lat: number, width = 972): number {
  const { z, scale } = radarView(zoom);
  const metersPerPixel = (156543 * Math.cos((lat * Math.PI) / 180)) / 2 ** z;
  return ((width / scale) * metersPerPixel) / 1609.34;
}
