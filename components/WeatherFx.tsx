"use client";

import { memo } from "react";
import type { WeatherKind } from "@/lib/types";

/** Repeatable scatter, so nothing jumps when the dashboard re-renders. */
const rand = (i: number, salt: number) => {
  const x = Math.sin(i * 127.1 + salt * 311.7) * 43758.5453;
  return x - Math.floor(x);
};
const many = (n: number, f: (i: number) => React.CSSProperties) => Array.from({ length: n }, (_, i) => <i key={i} style={f(i)} />);

/**
 * Faint weather behind the text: falling snow or rain, drifting cloud or fog, stars, sun glow.
 * Only transforms and opacity move, and counts stay low, to be easy on TV browsers.
 */
export const WeatherFx = memo(function WeatherFx({ kind, isDay }: { kind: WeatherKind; isDay: boolean }) {
  const wet = kind === "rain" || kind === "storm" || kind === "drizzle";
  return (
    <div className="fx" aria-hidden>
      {kind === "snow" &&
        many(34, (i) => {
          const size = 0.3 + rand(i, 1) * 0.45;
          const time = 16 + rand(i, 2) * 16;
          return { left: `${rand(i, 3) * 100}%`, width: `${size}vmin`, height: `${size}vmin`, opacity: 0.12 + rand(i, 4) * 0.24, borderRadius: "50%", background: "#fff", animation: `fx-snow ${time}s linear ${-rand(i, 5) * time}s infinite` };
        })}
      {wet &&
        many(kind === "drizzle" ? 16 : 30, (i) => {
          const time = (kind === "drizzle" ? 2 : 1.1) + rand(i, 2) * 0.8;
          return { left: `${rand(i, 3) * 106}%`, width: "0.16vmin", height: `${5 + rand(i, 1) * 5}vmin`, opacity: 0.12 + rand(i, 4) * 0.16, background: "linear-gradient(transparent, #cfe4ff)", animation: `fx-rain ${time}s linear ${-rand(i, 5) * time}s infinite` };
        })}
      {kind === "storm" && <b className="fx-flash" />}
      {(kind === "cloudy" || kind === "partly" || kind === "fog") &&
        many(kind === "partly" ? 2 : 3, (i) => ({
          left: 0,
          top: kind === "fog" ? `${30 + i * 22}%` : `${-12 + i * 16}%`,
          width: "120vmax",
          height: "46vmin",
          opacity: kind === "fog" ? 0.16 : kind === "cloudy" ? 0.1 : 0.07,
          background: "radial-gradient(closest-side, #dfe7f5, transparent)",
          animation: `fx-drift ${110 + i * 45}s linear ${-(30 + i * 70)}s infinite`
        }))}
      {(kind === "clear" || kind === "partly") &&
        !isDay &&
        many(kind === "clear" ? 26 : 12, (i) => ({
          left: `${rand(i, 3) * 100}%`,
          top: `${rand(i, 1) * 32}%`,
          width: "0.28vmin",
          height: "0.28vmin",
          borderRadius: "50%",
          background: "#fff",
          animation: `fx-star ${4 + rand(i, 2) * 5}s ease-in-out ${-rand(i, 5) * 9}s infinite`
        }))}
      {kind === "clear" && isDay && <b className="fx-sun" />}
    </div>
  );
});
