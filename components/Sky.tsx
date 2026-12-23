"use client";

import { DateTime } from "luxon";
import type { WeatherSlice } from "@/lib/types";
import { sunState, type SunPhase } from "@/lib/sun";

/**
 * A quiet background: near-black with one soft wash of color that follows the sun.
 * Overcast/precip mutes it. Changes over minutes, never animates on its own.
 */
const GLOW: Record<SunPhase, string> = {
  night: "rgba(70, 90, 160, 0.16)",
  sunrise: "rgba(236, 150, 110, 0.20)",
  day: "rgba(110, 160, 230, 0.18)",
  sunset: "rgba(210, 120, 150, 0.18)"
};

export function Sky({ now, weather }: { now: DateTime; weather: WeatherSlice | null }) {
  const { phase } = sunState(now, weather);
  const kind = weather?.current.kind ?? "clear";
  const muted = ["cloudy", "rain", "drizzle", "snow", "storm", "fog"].includes(kind);
  const glow = muted ? "rgba(150, 160, 180, 0.10)" : GLOW[phase];
  return (
    <div className="sky" aria-hidden>
      <div
        className="sky-wash"
        style={{ background: `radial-gradient(120% 60% at 85% 0%, ${glow} 0%, transparent 70%), radial-gradient(90% 50% at 0% 100%, rgba(255,255,255,0.025) 0%, transparent 70%)` }}
      />
    </div>
  );
}
