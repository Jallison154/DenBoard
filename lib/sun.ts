import { DateTime } from "luxon";
import type { WeatherSlice } from "./types";

export type SunPhase = "night" | "sunrise" | "day" | "sunset";

/** Where the sun is: a named phase, how light it is (0–1), and how warm the light is (0–1). */
export function sunState(now: DateTime, weather: WeatherSlice | null): { phase: SunPhase; light: number; warmth: number } {
  const today = weather?.daily.find((d) => d.date === now.toISODate()) ?? weather?.daily[0];
  const at = (iso: string | undefined, hour: number) => (iso ? DateTime.fromISO(iso, { zone: now.zone }) : now.startOf("day").set({ hour }));
  const sinceRise = now.diff(at(today?.sunrise, 7), "minutes").minutes;
  const untilSet = at(today?.sunset, 19).diff(now, "minutes").minutes;

  // Twilight starts ~35 min before sunrise; full daylight ~60 min after. Mirrored at sunset.
  const ramp = Math.min(1, Math.max(0, (Math.min(sinceRise, untilSet) + 35) / 95));
  const light = ramp * ramp * (3 - 2 * ramp);
  const nearest = Math.min(Math.abs(sinceRise), Math.abs(untilSet));
  const warmth = Math.max(0, 1 - nearest / 60);
  const phase: SunPhase = Math.abs(sinceRise) < 50 ? "sunrise" : Math.abs(untilSet) < 50 ? "sunset" : sinceRise > 0 && untilSet > 0 ? "day" : "night";
  return { phase, light, warmth };
}
