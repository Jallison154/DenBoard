"use client";

import { useEffect, useState } from "react";
import { DateTime } from "luxon";
import type { BackgroundPhoto, BackgroundSlice, WeatherSlice } from "@/lib/types";
import { sunState } from "@/lib/sun";

/** Perceived brightness of the photo's main color, 0–1. */
function luminance(hex: string) {
  const n = parseInt(hex.slice(1), 16);
  return (0.299 * (n >> 16) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255)) / 255;
}

function sized(url: string) {
  const dpr = window.devicePixelRatio || 1;
  // Round up to 4K at most, in a few fixed sizes so Unsplash can serve cached copies
  const step = (v: number) => Math.min(3840, Math.ceil((v * dpr) / 480) * 480);
  return `${url}${url.includes("?") ? "&" : "?"}w=${step(window.innerWidth)}&h=${step(window.innerHeight)}&fit=crop&crop=entropy&q=75&auto=format`;
}

/** Full-screen photo, kept dark enough to read over and dimmed with the light outside. */
export function Backdrop({ bg, now, weather, dim, onReady }: { bg: BackgroundSlice | null; now: DateTime; weather: WeatherSlice | null; dim: number; onReady: (v: boolean) => void }) {
  const [tall, setTall] = useState(() => window.innerHeight > window.innerWidth);
  useEffect(() => {
    const f = () => setTall(window.innerHeight > window.innerWidth);
    window.addEventListener("resize", f);
    return () => window.removeEventListener("resize", f);
  }, []);

  const photo = (tall ? bg?.portrait : bg?.landscape) ?? null;
  const [layers, setLayers] = useState<{ photo: BackgroundPhoto; src: string }[]>([]);
  useEffect(() => {
    if (!photo) {
      setLayers([]);
      onReady(false);
      return;
    }
    // Load fully before showing, so the wall never flashes a half-drawn picture
    let live = true;
    const src = sized(photo.url);
    const img = new Image();
    img.src = src;
    img
      .decode()
      .then(() => {
        if (!live) return;
        setLayers((l) => [...l.filter((x) => x.src !== src).slice(-1), { photo, src }]);
        onReady(true);
      })
      .catch(() => {}); // keep whatever is up now
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [photo?.id, tall]);

  // Once the new photo has faded in, let the 4K one underneath go
  useEffect(() => {
    if (layers.length < 2) return;
    const t = setTimeout(() => setLayers((l) => l.slice(-1)), 5000);
    return () => clearTimeout(t);
  }, [layers]);

  const top = layers[layers.length - 1];
  if (!bg || !top) return null;

  const sun = bg.followSun ? sunState(now, weather) : { light: 1, warmth: 0 };
  const grey = ["cloudy", "rain", "drizzle", "snow", "storm", "fog"].includes(weather?.current.kind ?? "") && bg.followSun ? 0.94 : 1;
  // Pale photos (snow, sky) are held back further than dark ones
  const tone = Math.min(1.15, Math.max(0.66, 0.5 / Math.max(0.2, luminance(top.photo.color))));
  const level = bg.brightness * tone * grey * (0.82 + 0.38 * sun.light) * (1 - dim);

  return (
    <div className="backdrop">
      {layers.map((l) => (
        <img key={l.src} src={l.src} alt="" />
      ))}
      <div className="backdrop-warm" style={{ opacity: sun.warmth * 0.16 }} />
      <div className="backdrop-dark" style={{ opacity: 1 - Math.min(0.9, level) }} />
      <div className="backdrop-credit">
        Photo by <a href={`${top.photo.link}?utm_source=denboard&utm_medium=referral`}>{top.photo.by}</a> on <a href="https://unsplash.com/?utm_source=denboard&utm_medium=referral">Unsplash</a>
      </div>
    </div>
  );
}
