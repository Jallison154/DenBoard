"use client";

import { memo } from "react";
import type { WeatherKind } from "@/lib/types";

/** Repeatable scatter, so nothing jumps when the dashboard re-renders. */
const rand = (i: number, salt: number) => {
  const x = Math.sin(i * 127.1 + salt * 311.7) * 43758.5453;
  return x - Math.floor(x);
};
const many = (n: number, f: (i: number) => React.CSSProperties) => Array.from({ length: n }, (_, i) => <i key={i} style={f(i)} />);

/** One soft, lumpy cloud drawn from a few overlapping puffs. */
const puff = (size: string, at: string, strength: number) => `radial-gradient(${size} at ${at}, rgba(223, 231, 245, ${strength}), transparent)`;
const CLOUD = [puff("30% 46%", "32% 54%", 0.9), puff("26% 44%", "52% 46%", 1), puff("24% 38%", "70% 58%", 0.85), puff("46% 26%", "50% 70%", 0.7)].join(", ");

/** Clouds from top to bottom: full strength up by the clock, fainter behind the calendar and lists */
const CALM = [1, 0.75, 0.5, 0.5, 0.5];

/**
 * The weather right now, across the whole screen behind the text: falling snow or rain, drifting
 * cloud or fog, stars, sun glow.
 * Only transforms and opacity move, and counts stay low, to be easy on TV browsers.
 */
export const WeatherFx = memo(function WeatherFx({ kind, isDay, on = true }: { kind: WeatherKind; isDay: boolean; /** false while the sky is changing */ on?: boolean }) {
  const wet = kind === "rain" || kind === "storm" || kind === "drizzle";
  return (
    <div className={`fx ${on ? "" : "off"}`} aria-hidden>
      {kind === "snow" &&
        many(60, (i) => {
          const size = 0.35 + rand(i, 1) ** 2 * 0.95;
          const time = 16 + rand(i, 2) * 16;
          return { left: `${rand(i, 3) * 100}%`, width: `${size}vmin`, height: `${size}vmin`, opacity: 0.3 + rand(i, 4) * 0.45, borderRadius: "50%", background: "#fff", animation: `fx-snow ${time}s linear ${-rand(i, 5) * time}s infinite` };
        })}
      {wet &&
        many(kind === "drizzle" ? 30 : 60, (i) => {
          const time = (kind === "drizzle" ? 2 : 1.1) + rand(i, 2) * 0.8;
          return { left: `${rand(i, 3) * 106}%`, width: "0.2vmin", height: `${5 + rand(i, 1) * 5}vmin`, opacity: 0.25 + rand(i, 4) * 0.35, background: "linear-gradient(transparent, #cfe4ff)", animation: `fx-rain ${time}s linear ${-rand(i, 5) * time}s infinite` };
        })}
      {kind === "storm" && <b className="fx-flash" />}
      {(kind === "cloudy" || kind === "partly" || kind === "fog") &&
        many(kind === "partly" ? 3 : 5, (i) => {
          const time = 75 + rand(i, 2) * 50;
          return {
            left: 0,
            top: kind === "fog" ? `${8 + i * 18}%` : `${-6 + i * 19 + rand(i, 1) * 8}%`,
            width: kind === "fog" ? "150vmax" : `${60 + rand(i, 3) * 35}vmax`,
            height: kind === "fog" ? "34vmin" : `${34 + rand(i, 4) * 14}vmin`,
            opacity: (kind === "fog" ? 0.34 : kind === "cloudy" ? 0.27 : 0.2) * (CALM[i] ?? 0.5),
            background: kind === "fog" ? "radial-gradient(closest-side, #dfe7f5, transparent)" : CLOUD,
            // Evenly staggered, so some are always crossing the screen
            animation: `fx-drift ${time}s linear ${-((i * 0.618 + 0.35) % 1) * time}s infinite`
          };
        })}
      {(kind === "clear" || kind === "partly") &&
        !isDay &&
        many(kind === "clear" ? 55 : 24, (i) => ({
          left: `${rand(i, 3) * 100}%`,
          top: `${rand(i, 1) * 70}%`,
          width: `${0.22 + rand(i, 6) * 0.24}vmin`,
          aspectRatio: "1",
          borderRadius: "50%",
          background: "#fff",
          animation: `fx-star ${4 + rand(i, 2) * 5}s ease-in-out ${-rand(i, 5) * 9}s infinite`
        }))}
      {kind === "clear" && isDay && <b className="fx-sun" />}
    </div>
  );
});
