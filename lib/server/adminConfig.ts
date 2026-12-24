import { RADAR_ZOOM } from "../radar";
import fs from "fs";
import { DateTime } from "luxon";
import type { AdminConfig, HouseTileKind } from "../types";
import { HOLIDAYS } from "../holidays";
import { CONFIG_PATH, DEFAULT_ALERT_STATES, loadConfig, type DenBoardConfig, batteryOf, isVehicle } from "./config";

/** What the settings page may see: everything except calendar links and the Wi-Fi password, which are private. */
export function toAdminConfig(c: DenBoardConfig): AdminConfig {
  return {
    location: c.location,
    calendars: c.calendars.map((x) => ({
      id: x.id,
      name: x.name,
      color: x.color,
      url: "",
      hasUrl: !!x.url,
      enabled: x.enabled !== false,
      guestVisible: !!x.guestVisible
    })),
    weekStartsOn: c.calendar.weekStartsOn,
    homeAssistant: {
      url: c.homeAssistant.url,
      guestModeEntity: c.homeAssistant.guestModeEntity,
      people: c.homeAssistant.people.map((p) => ({ entity: p.entity, name: p.name, vehicle: isVehicle(p), battery: batteryOf(p) })),
      tiles: c.homeAssistant.tiles.map((t) => ({
        entity: t.entity,
        name: t.name,
        kind: t.kind,
        alertAfterMinutes: t.alertAfterMinutes ?? (t.kind === "lock" ? 10 : 0),
        guestVisible: !!t.guestVisible
      })),
      hideMediaPlayers: c.homeAssistant.hideMediaPlayers,
      cameras: c.homeAssistant.cameras.map((x) => ({ entity: x.entity, name: x.name, trigger: x.trigger ?? "", ring: x.ring ?? "", still: !!x.still, guestVisible: !!x.guestVisible })),
      cameraSeconds: c.homeAssistant.cameraSeconds,
      ringSeconds: c.homeAssistant.ringSeconds
    },
    display: c.display,
    background: c.background,
    wifi: { ...c.wifi, password: "", hasPassword: !!c.wifi.password }
  };
}

class Invalid extends Error {}
const fail = (msg: string): never => {
  throw new Invalid(msg);
};

const text = (v: unknown, what: string, max = 80) => {
  const s = typeof v === "string" ? v.trim() : "";
  if (!s) fail(`${what} is missing.`);
  return s.slice(0, max);
};
const number = (v: unknown, what: string, min: number, max: number) => {
  const n = typeof v === "number" ? v : typeof v === "string" && v.trim() ? Number(v) : NaN;
  if (!Number.isFinite(n) || n < min || n > max) fail(`${what} must be between ${min} and ${max}.`);
  return n;
};
const entity = (v: unknown, what: string) => {
  const s = text(v, what, 200);
  if (!/^[a-z_]+\.[a-z0-9_]+$/.test(s)) fail(`${what}: "${s}" isn't a Home Assistant entity, like lock.front_door.`);
  return s;
};
const clock = (v: unknown, what: string) => {
  const s = text(v, what);
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(s)) fail(`${what} isn't a valid time.`);
  return s;
};
const list = (v: unknown): any[] => (Array.isArray(v) ? v.slice(0, 100) : []);

function wifi(w: AdminConfig["wifi"] | undefined, old: DenBoardConfig["wifi"]): DenBoardConfig["wifi"] {
  if (!w) return old;
  // Not trimmed: spaces can be part of a name or password
  const name = typeof w.name === "string" ? w.name : "";
  if (!name.trim()) return { show: !!w.show, name: "", password: "", open: false };
  if (new TextEncoder().encode(name).length > 32) fail("The Wi-Fi name is too long. Networks allow 32 characters.");
  if (w.open) return { show: !!w.show, name, password: "", open: true };
  // A blank password means "keep the saved one"; with none saved yet, the code waits for it
  const password = (typeof w.password === "string" && w.password) || old.password;
  if (password && (password.length < 8 || password.length > 64)) fail("The Wi-Fi password should be 8 to 63 characters.");
  return { show: !!w.show, name, password, open: false };
}

/** Checks what the settings page sent and folds it into the current config. */
export function mergeAdminConfig(input: AdminConfig, current: DenBoardConfig): DenBoardConfig {
  const loc = input?.location ?? fail("Location is missing.");
  const timezone = text(loc.timezone, "Time zone");
  if (!DateTime.now().setZone(timezone).isValid) fail(`"${timezone}" isn't a time zone, like America/Denver.`);

  const ids = new Set<string>();
  const calendars = list(input.calendars).map((c) => {
    const name = text(c.name, "A calendar name");
    const id = text(c.id, `${name}'s id`);
    if (ids.has(id)) fail(`${name} is listed twice.`);
    ids.add(id);
    const typed = typeof c.url === "string" ? c.url.trim() : "";
    // A blank link means "keep the saved one"
    const url = typed || current.calendars.find((x) => x.id === id)?.url || fail(`${name} needs a calendar link.`);
    if (typed && (!/^(https?|webcal):\/\//i.test(url) || !URL.canParse(url))) fail(`${name}'s link should start with https:// or webcal://.`);
    if (!/^#[0-9a-f]{6}$/i.test(c.color)) fail(`${name} needs a color.`);
    return { id, name, color: c.color as string, url, enabled: c.enabled !== false, guestVisible: !!c.guestVisible };
  });

  const ha = input.homeAssistant ?? fail("Home Assistant settings are missing.");
  if (input.background?.enabled && !list(input.background.keywords).some((k) => typeof k === "string" && k.trim())) fail("Add at least one photo keyword, like mountains.");
  const old = current.homeAssistant;
  const bg = input.background ?? fail("Background settings are missing.");
  const d = input.display ?? fail("Display settings are missing.");

  return {
    location: {
      name: text(loc.name, "Location name"),
      lat: number(loc.lat, "Latitude", -85, 85),
      lon: number(loc.lon, "Longitude", -180, 180),
      timezone,
      units: loc.units === "metric" ? "metric" : "imperial"
    },
    calendars,
    calendar: { ...current.calendar, weekStartsOn: input.weekStartsOn === 1 ? 1 : 0 },
    homeAssistant: {
      // The address is not editable here: the access token is sent to it, and this page has no login
      ...old,
      guestModeEntity: ha.guestModeEntity ? entity(ha.guestModeEntity, "Guest mode switch") : "",
      people: list(ha.people).map((p) => {
        const id = entity(p.entity, "A person's device");
        // Keep anything only the file can set, like a custom picture
        return { ...old.people.find((x) => x.entity === id), entity: id, name: text(p.name, `The name for ${id}`), vehicle: isVehicle({ entity: id, vehicle: typeof p.vehicle === "boolean" ? p.vehicle : undefined }), battery: p.battery ? entity(p.battery, `The battery sensor for ${id}`) : "" };
      }),
      tiles: list(ha.tiles).map((t) => {
        const id = entity(t.entity, "A door or lock");
        if (!Object.hasOwn(DEFAULT_ALERT_STATES, t.kind)) fail(`${id} needs a type.`);
        const before = old.tiles.find((x) => x.entity === id && x.kind === t.kind);
        return {
          ...before,
          entity: id,
          name: text(t.name, `The name for ${id}`),
          kind: t.kind as HouseTileKind,
          alertAfterMinutes: number(t.alertAfterMinutes, `Alert delay for ${id}`, 0, 1440),
          guestVisible: !!t.guestVisible
        };
      }),
      hideMediaPlayers: list(ha.hideMediaPlayers).map((m) => entity(m, "Hidden media player")),
      cameras: list(ha.cameras).map((x) => {
        const id = entity(x.entity, "A camera");
        if (!id.startsWith("camera.")) fail(`${id} isn't a camera. Pick one that starts with "camera.".`);
        return { entity: id, name: text(x.name, `The name for ${id}`), trigger: x.trigger ? entity(x.trigger, `The motion sensor for ${id}`) : "", ring: x.ring ? entity(x.ring, `The doorbell button for ${id}`) : "", still: !!x.still, guestVisible: !!x.guestVisible };
      }),
      cameraSeconds: number(ha.cameraSeconds, "Seconds up after motion", 5, 600),
      ringSeconds: number(ha.ringSeconds ?? current.homeAssistant.ringSeconds, "Seconds up after a ring", 5, 600)
    },
    display: {
      clock24h: !!d.clock24h,
      weatherMotion: !!d.weatherMotion,
      radarZoom: number(d.radarZoom ?? current.display.radarZoom, "Radar zoom", RADAR_ZOOM.min, RADAR_ZOOM.max),
      guestWelcome: text(d.guestWelcome, "Guest welcome message", 120),
      nightDim: d.nightDim
        ? { start: clock(d.nightDim.start, "Dim start"), end: clock(d.nightDim.end, "Dim end"), level: number(d.nightDim.level, "Night brightness", 0.15, 1) }
        : null,
      funRotateSeconds: number(d.funRotateSeconds, "Seconds per joke", 15, 3600),
      fun: { jokes: !!d.fun?.jokes, facts: !!d.fun?.facts, history: !!d.fun?.history }
    },
    background: {
      enabled: !!bg.enabled,
      keywords: list(bg.keywords).map((k) => (typeof k === "string" ? k.trim().slice(0, 60) : "")).filter(Boolean).slice(0, 10),
      holidays: !!bg.holidays,
      skipHolidays: list(bg.skipHolidays).filter((h) => HOLIDAYS.some((x) => x.id === h)),
      followSun: !!bg.followSun,
      minutes: number(bg.minutes, "Minutes per photo", 5, 1440),
      brightness: number(bg.brightness, "Photo brightness", 0.2, 0.8)
    },
    wifi: wifi(input.wifi, current.wifi)
  };
}

export function saveAdminConfig(input: AdminConfig): { error: string; status: number } | { ok: true } {
  let next: DenBoardConfig;
  try {
    next = mergeAdminConfig(input, loadConfig());
  } catch (err) {
    if (err instanceof Invalid) return { error: err.message, status: 400 };
    return { error: "Those settings couldn't be read.", status: 400 };
  }
  try {
    // Write beside the file, then swap, so a power cut can't leave half a config
    const tmp = `${CONFIG_PATH}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(next, null, 2));
    fs.renameSync(tmp, CONFIG_PATH);
    return { ok: true };
  } catch (err) {
    console.error("[denboard] could not save config:", String(err));
    return { error: "Couldn't save. Check that the data folder is writable.", status: 500 };
  }
}
