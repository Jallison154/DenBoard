import type { HaEntity, ScreenSetup, Snapshot, StreamMessage } from "../types";
import { configMtime, isDemo, loadConfig, toPublicConfig, type DenBoardConfig } from "./config";
import { loadCalendars } from "./calendar";
import { loadWeather, loadRadar } from "./weather";
import { loadBackground } from "./background";
import { loadFun } from "./fun";
import { Screens } from "./screens";
import { HaClient } from "./homeassistant";
import { demoCalendar, demoEntities, demoHouseConfig } from "./demo";

/**
 * The hub is the single source of truth on the server. It refreshes calendar / weather /
 * radar / fun content on timers, holds the live HA connection, and fans every change out to
 * connected screens over Server-Sent Events. Screens never call third-party APIs directly.
 */

type Listener = (msg: StreamMessage) => void;

const MIN = 60_000;

class Hub {
  readonly screens = new Screens();
  private listeners = new Set<Listener>();
  private timers: NodeJS.Timeout[] = [];
  private ha: HaClient | null = null;
  private haKey = "";
  private mtime = 0;
  private watched = new Set<string>();
  snapshot: Snapshot;

  constructor() {
    const config = this.config();
    this.snapshot = {
      config: toPublicConfig(config),
      calendar: null,
      weather: null,
      radar: null,
      fun: null,
      background: null,
      ha: { connected: false, configured: false, entities: {} },
      epoch: Date.now()
    };
    this.mtime = configMtime();
    this.applyConfig(config);
    this.start();
  }

  private config(): DenBoardConfig {
    const c = loadConfig();
    return isDemo() ? demoHouseConfig(c) : c;
  }

  subscribe(fn: Listener) {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  private emit(msg: StreamMessage) {
    for (const fn of this.listeners) {
      try {
        fn(msg);
      } catch {
        /* a dead stream is cleaned up by its own abort handler */
      }
    }
  }

  setScreen(id: string, patch: Partial<ScreenSetup>) {
    this.emit({ type: "screen", id, data: this.screens.update(id, patch) });
  }

  forgetScreen(id: string) {
    this.screens.forget(id);
    this.emit({ type: "screen", id, data: this.screens.setup(id) });
  }

  identifyScreen(id: string) {
    this.emit({ type: "identify", id, name: this.screens.setup(id).name || "This one" });
  }

  camera(entity: string) {
    return this.config().homeAssistant.cameras.find((c) => c.entity === entity);
  }

  /** Put a camera on one screen, or take it down with null. */
  showCamera(id: string, entity: string | null) {
    const c = entity ? this.camera(entity) : null;
    if (entity && !c) return false;
    this.emit({ type: "camera", id, data: c ? { entity: c.entity, name: c.name, seconds: 300, guestVisible: !!c.guestVisible, still: !!c.still, auto: false } : null });
    return true;
  }

  private cameraTriggers(prev: HaEntity, next: HaEntity) {
    if (/^(event|button|input_button)\./.test(next.id)) {
      // The state is the time of the last press. An old one is just the device coming back online.
      if (!(Math.abs(Date.now() - Date.parse(next.state)) < 60_000)) return;
    } else if (next.state !== "on" || prev.state === "unavailable" || prev.state === "unknown") return;
    const { cameras, cameraSeconds, ringSeconds } = this.config().homeAssistant;
    const rung = cameras.find((x) => x.ring === next.id);
    const c = rung ?? cameras.find((x) => x.trigger === next.id);
    if (c) this.emit({ type: "camera", data: { entity: c.entity, name: c.name, seconds: rung ? ringSeconds : cameraSeconds, guestVisible: !!c.guestVisible, still: !!c.still, auto: true } });
  }

  private every(ms: number, fn: () => Promise<void> | void) {
    const run = async () => {
      try {
        await fn();
      } catch (err) {
        console.warn("[denboard] refresh failed:", String(err));
      }
    };
    void run();
    this.timers.push(setInterval(run, ms));
  }

  private start() {
    this.every(this.config().calendar.refreshMinutes * MIN, () => this.refreshCalendar());
    this.every(10 * MIN, () => this.refreshWeather());
    this.every(5 * MIN, () => this.refreshRadar());
    this.every(60 * MIN, () => this.refreshFun());
    // Cheap: photos are cached for hours, this only checks whether it is time for the next one
    this.every(MIN, () => this.refreshBackground());
    // Config hot-reload: edit data/denboard.json and every TV picks it up within ~10s
    this.every(10_000, () => {
      const m = configMtime();
      if (m && m !== this.mtime) void this.reloadConfig();
    });
  }

  /** Apply data/denboard.json now: refetch what depends on it, then reload every screen. */
  async reloadConfig() {
    this.mtime = configMtime();
    this.applyConfig(this.config());
    this.snapshot.epoch = Date.now();
    const work = Promise.allSettled([this.refreshCalendar(), this.refreshWeather(), this.refreshFun(), this.refreshBackground()]);
    // Don't hold a save hostage to a slow service; late results reach screens as normal updates
    await Promise.race([work, new Promise((done) => setTimeout(done, 3000))]);
    this.emit({ type: "reload" });
  }

  private isWatched(id: string) {
    const house = this.snapshot.config.house;
    return this.watched.has(id) || (house.mediaPlayers === "auto" && id.startsWith("media_player.") && !house.hideMediaPlayers.includes(id));
  }

  /** Everything Home Assistant knows about, for the pickers on the settings page. */
  catalog(): { id: string; name: string }[] {
    const all = isDemo() ? demoEntities() : [...(this.ha?.states.values() ?? [])];
    return all.map((e) => ({ id: e.id, name: e.name })).sort((x, y) => (x.id < y.id ? -1 : 1));
  }

  private applyConfig(config: DenBoardConfig) {
    this.snapshot.config = toPublicConfig(config);
    const house = this.snapshot.config.house;
    this.watched = new Set([
      ...house.people.flatMap((p) => [p.entity, p.battery, p.charging]).filter(Boolean),
      ...house.tiles.map((t) => t.entity),
      ...(Array.isArray(house.mediaPlayers) ? house.mediaPlayers : []),
      house.guestModeEntity
    ]);
    const isWatched = (id: string) => this.isWatched(id);

    if (isDemo()) {
      this.snapshot.ha = {
        connected: true,
        configured: true,
        entities: Object.fromEntries(demoEntities().map((e) => [e.id, e]))
      };
      return;
    }

    const url = config.homeAssistant.url;
    const token = process.env.HOME_ASSISTANT_TOKEN || "";
    const key = `${url}|${token}`;
    this.snapshot.ha.configured = !!(url && token);
    if (!url || !token) {
      this.ha?.stop();
      this.ha = null;
      this.snapshot.ha.connected = false;
      this.snapshot.ha.entities = {};
      return;
    }
    if (this.ha && this.haKey === key) {
      // Same connection; just re-filter what we forward
      this.snapshot.ha.entities = Object.fromEntries(
        [...this.ha.states.values()].filter((e) => isWatched(e.id)).map((e) => [e.id, e])
      );
      return;
    }
    this.ha?.stop();
    this.haKey = key;
    this.snapshot.ha.entities = {};
    this.ha = new HaClient({
      url,
      token,
      isWatched,
      onChange: (prev, next) => this.cameraTriggers(prev, next),
      onConnection: (connected) => {
        this.snapshot.ha.connected = connected;
        this.emit({ type: "ha", data: { connected, changed: [] } });
      },
      onEntities: (changed: HaEntity[]) => {
        for (const e of changed) this.snapshot.ha.entities[e.id] = e;
        this.emit({ type: "ha", data: { connected: this.snapshot.ha.connected, changed } });
      }
    });
    this.ha.start();
  }

  private async refreshCalendar() {
    const config = this.config();
    const data = isDemo() && !config.calendars.length ? demoCalendar(config) : await loadCalendars(config);
    this.snapshot.calendar = data;
    this.emit({ type: "calendar", data });
  }

  private async refreshWeather() {
    const data = await loadWeather(this.config());
    this.snapshot.weather = data;
    this.emit({ type: "weather", data });
  }

  private async refreshRadar() {
    const data = await loadRadar();
    this.snapshot.radar = data;
    this.emit({ type: "radar", data });
  }

  private async refreshFun() {
    const data = await loadFun(this.config());
    this.snapshot.fun = data;
    this.emit({ type: "fun", data });
  }

  private async refreshBackground() {
    const data = await loadBackground(this.config(), this.snapshot.weather);
    if (JSON.stringify(data) === JSON.stringify(this.snapshot.background)) return;
    this.snapshot.background = data;
    this.emit({ type: "background", data });
  }

  /** Look up an entity picture URL for the image proxy (keeps the HA token server-side). */
  entityPicture(entityId: string): string | null {
    const e = this.snapshot.ha.entities[entityId];
    const pic = e?.attrs.entity_picture;
    if (typeof pic !== "string" || !pic) return null;
    if (/^https?:\/\//.test(pic)) return pic;
    const base = this.config().homeAssistant.url.replace(/\/+$/, "");
    return base ? `${/^https?:\/\//.test(base) ? base : `http://${base}`}${pic}` : null;
  }

  haRequest(msg: { type: string; [key: string]: unknown }): Promise<unknown> {
    return this.ha ? this.ha.request(msg) : Promise.reject(new Error("Home Assistant isn't set up"));
  }

  haSubscribe(msg: { type: string; [key: string]: unknown }, event: (e: unknown) => void, end: () => void): Promise<() => void> {
    return this.ha ? this.ha.subscribe(msg, event, end) : Promise.reject(new Error("Home Assistant isn't set up"));
  }

  haBase(): string {
    return this.config().homeAssistant.url.replace(/\/+$/, "");
  }
}

// Survive Next.js dev hot-reloads without opening duplicate HA sockets
const g = globalThis as unknown as { __denboardHub?: Hub };
export function getHub(): Hub {
  if (!g.__denboardHub) g.__denboardHub = new Hub();
  return g.__denboardHub;
}
