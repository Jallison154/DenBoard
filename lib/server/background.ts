import { DateTime } from "luxon";
import type { BackgroundPhoto, BackgroundSlice, WeatherSlice } from "../types";
import { currentHoliday } from "../holidays";
import { sunState } from "../sun";
import type { DenBoardConfig } from "./config";

/**
 * Unsplash backgrounds. One batch of 30 photos per search and orientation lasts half a day, so
 * even several keywords stay far below the free limit of 50 requests an hour. Per Unsplash's
 * rules, photos load from their servers, are credited on screen, and each use is reported.
 */
type Orientation = "portrait" | "landscape";
type Photo = BackgroundPhoto & { ping?: string };
type Batch = { photos: Photo[]; until: number; error?: string };

const FRESH = 12 * 3600_000;
const RETRY = 10 * 60_000;
const batches = new Map<string, Batch>();
const reported = new Map<Orientation, string>();
const headers = () => ({ Authorization: `Client-ID ${process.env.UNSPLASH_ACCESS_KEY?.trim()}`, "Accept-Version": "v1" });

export const hasUnsplashKey = () => !!process.env.UNSPLASH_ACCESS_KEY?.trim();

async function batch(query: string, orientation: Orientation): Promise<Batch> {
  const key = `${orientation}|${query}`;
  const old = batches.get(key);
  if (old && old.until > Date.now()) return old;
  let next: Batch;
  try {
    const url = `https://api.unsplash.com/photos/random?${new URLSearchParams({ query, orientation, count: "30", content_filter: "high" })}`;
    const res = await fetch(url, { headers: headers(), signal: AbortSignal.timeout(15000), cache: "no-store" });
    if (res.status === 401) throw new Error("Unsplash didn't accept the access key.");
    if (res.status === 403) throw new Error("Unsplash's hourly limit was reached. Trying again soon.");
    if (res.status === 404) throw new Error(`Unsplash has no photos for "${query}".`);
    if (!res.ok) throw new Error(`Unsplash answered with an error (${res.status}).`);
    const photos: Photo[] = ((await res.json()) as any[])
      .filter((p) => /^https:\/\//.test(p?.urls?.raw))
      .map((p) => ({
        id: String(p.id),
        url: p.urls.raw,
        color: /^#[0-9a-f]{6}$/i.test(p.color) ? p.color : "#808080",
        by: String(p.user?.name ?? "Unknown"),
        link: /^https:\/\/unsplash\.com\//.test(p.user?.links?.html) ? p.user.links.html : "https://unsplash.com",
        ping: /^https:\/\/api\.unsplash\.com\//.test(p.links?.download_location) ? p.links.download_location : undefined
      }));
    if (!photos.length) throw new Error(`Unsplash has no photos for "${query}".`);
    next = { photos, until: Date.now() + FRESH };
  } catch (err) {
    const error = err instanceof Error && err.message.startsWith("Unsplash") ? err.message : "Couldn't reach Unsplash.";
    console.warn(`[denboard] background "${query}":`, String(err));
    next = { photos: old?.photos ?? [], until: Date.now() + RETRY, error };
  }
  batches.set(key, next);
  for (const [k, b] of batches) if (b.until < Date.now() - FRESH) batches.delete(k);
  return next;
}

export async function loadBackground(config: DenBoardConfig, weather: WeatherSlice | null): Promise<BackgroundSlice | null> {
  const bg = config.background;
  if (!bg.enabled || !hasUnsplashKey()) return null;
  const now = DateTime.now().setZone(config.location.timezone);
  const slot = Math.floor(Date.now() / (bg.minutes * 60_000));
  const holiday = bg.holidays ? currentHoliday(now, bg.skipHolidays) : null;
  const words = bg.keywords.length ? bg.keywords : ["mountains"];
  const word = words[slot % words.length];
  const phase = sunState(now, weather).phase;
  const query = holiday ? holiday.query : bg.followSun && phase !== "day" ? `${word} ${phase}` : word;
  const turn = holiday ? slot : Math.floor(slot / words.length);

  const pick = async (o: Orientation) => {
    const b = await batch(query, o);
    const photo = b.photos[turn % Math.max(1, b.photos.length)];
    if (photo?.ping && reported.get(o) !== photo.id) {
      reported.set(o, photo.id);
      void fetch(photo.ping, { headers: headers(), signal: AbortSignal.timeout(10000) }).catch(() => {});
    }
    if (!photo) return { photo: null, error: b.error };
    const { ping: _ping, ...pub } = photo;
    return { photo: pub, error: b.error };
  };
  const [portrait, landscape] = await Promise.all([pick("portrait"), pick("landscape")]);
  return {
    theme: holiday ? holiday.name : query,
    portrait: portrait.photo,
    landscape: landscape.photo,
    brightness: bg.brightness,
    followSun: bg.followSun,
    error: portrait.error ?? landscape.error
  };
}
