"use client";

import { useRef, useEffect, useMemo, useState } from "react";
import { DateTime } from "luxon";
import { radarView } from "@/lib/radar";
import { Reveal, RevealList, Swap } from "./Fade";
import type { CalEvent, FunItem, HaEntity, RadarSlice, Snapshot, WeatherSlice, WifiCode } from "@/lib/types";
import { eventEnd, eventStart, fmtTime, greeting, humanDuration, onDay } from "@/lib/time";
import { WeatherIcon } from "./WeatherIcon";
import { Icon } from "./Icon";

const basePath = process.env.NEXT_PUBLIC_BASE_PATH || "";
const deg = "°";

/* ───────────────────────────── Clock ───────────────────────────── */

/** One character of the clock: when it changes, the old one lifts away as the new one rises in. */
function Digit({ value }: { value: string }) {
  const [shown, setShown] = useState({ value, old: "" });
  if (value !== shown.value) setShown({ value, old: shown.value });
  return (
    <span className="digit">
      {shown.old && (
        <span key={`out${shown.value}`} className="digit-out" aria-hidden>
          {shown.old}
        </span>
      )}
      <span key={shown.value} className={shown.old ? "digit-in" : undefined}>
        {shown.value}
      </span>
    </span>
  );
}

export function Clock({ now, h24, size = 220, plain }: { now: DateTime; h24: boolean; size?: number; /** no greeting above */ plain?: boolean }) {
  const chars = [...now.toFormat(h24 ? "HH:mm" : "h:mm")];
  return (
    <div className="clock">
      {!plain && (
        <Swap className="clock-hello" k={greeting(now.hour)} style={{ fontSize: Math.max(24, Math.round(size * 0.2)) }}>
          {greeting(now.hour)}
        </Swap>
      )}
      <div className="clock-time" style={{ fontSize: size }}>
        {/* Counted from the right, so 9:59 to 10:00 keeps each digit in its place */}
        {chars.map((ch, i) => (
          <Digit key={chars.length - i} value={ch} />
        ))}
        {!h24 && <span className="clock-ampm" style={{ fontSize: size * 0.2 }}>{now.toFormat("a")}</span>}
      </div>
      <div className="clock-date" style={{ fontSize: Math.max(18, Math.round(size * 0.18)) }}>
        <Swap k={now.toISODate()!}>{now.toFormat("cccc, LLLL d")}</Swap>
      </div>
    </div>
  );
}

/* ─────────────────────────── Weather ──────────────────────────── */

export function WeatherNow({ weather, size = 120, animate = true }: { weather: WeatherSlice | null; size?: number; animate?: boolean }) {
  if (!weather) return <div className="weather-now" />;
  const c = weather.current;
  const today = weather.daily[0];
  return (
    <div className="weather-now">
      <div className="wn-main">
        <Swap k={`${c.kind} ${c.isDay}`}>
          <WeatherIcon kind={c.kind} isDay={c.isDay} size={size * 0.85} animate={animate} />
        </Swap>
        <Swap className="wn-temp" k={`t${c.temp}`} style={{ fontSize: size }}>
          {c.temp}
          {deg}
        </Swap>
      </div>
      <Swap className="wn-sub" k={`${c.label} ${today.hi} ${today.lo}`} style={{ fontSize: Math.max(18, size * 0.23) }}>
        {c.label} · {today.hi}
        {deg} / {today.lo}
        {deg}
      </Swap>
    </div>
  );
}

/** A quiet row of days — no bars or boxes. */
export function WeekForecast({ weather, days = 6, animate = true }: { weather: WeatherSlice | null; days?: number; animate?: boolean }) {
  if (!weather) return null;
  return (
    <Swap className="week" k={weather.daily.slice(1, 1 + days).map((d) => [d.date, d.kind, d.hi, d.lo, d.pop >= 40 && d.pop]).join("|")} style={{ gridTemplateColumns: `repeat(${days}, 1fr)` }}>
      {weather.daily.slice(1, 1 + days).map((d) => (
        <div key={d.date} className="week-day">
          <div className="week-name">{DateTime.fromISO(d.date).toFormat("ccc")}</div>
          <WeatherIcon kind={d.kind} size={42} animate={animate} />
          <div className="week-temps">
            {d.hi}
            {deg}
            <span>
              {d.lo}
              {deg}
            </span>
          </div>
          {d.pop >= 40 && <div className="week-pop">{d.pop}%</div>}
        </div>
      ))}
    </Swap>
  );
}

/* ──────────────────────────── Radar ───────────────────────────── */

function project(lat: number, lon: number, z: number) {
  const n = 256 * 2 ** z;
  const x = ((lon + 180) / 360) * n;
  const r = (lat * Math.PI) / 180;
  const y = ((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2) * n;
  return { x, y };
}

/** Only borders and names on a clear background, so the photo shows through */
const ESRI = "https://server.arcgisonline.com/ArcGIS/rest/services/Reference";

export function Radar({ radar, lat, lon, tz, width, height, quiet, zoom, shrink = 1 }: { radar: RadarSlice; lat: number; lon: number; tz: string; width: number; height: number; quiet: boolean; zoom: number; shrink?: number }) {
  const { z, scale } = radarView(zoom, shrink);
  const [frame, setFrame] = useState(radar.frames.length - 1);
  useEffect(() => {
    let i = 0;
    const t = setInterval(() => {
      i = (i + 1) % (radar.frames.length + 3); // linger on the newest frame
      setFrame(Math.min(i, radar.frames.length - 1));
    }, 650);
    return () => clearInterval(t);
  }, [radar.frames.length]);

  const tiles = useMemo(() => {
    const { x, y } = project(lat, lon, z);
    const halfW = width / 2 / scale;
    const halfH = height / 2 / scale;
    const out: { tx: number; ty: number; left: number; top: number }[] = [];
    for (let tx = Math.floor((x - halfW) / 256); tx <= Math.floor((x + halfW) / 256); tx++)
      for (let ty = Math.floor((y - halfH) / 256); ty <= Math.floor((y + halfH) / 256); ty++)
        out.push({ tx, ty, left: (tx * 256 - x) * scale + width / 2, top: (ty * 256 - y) * scale + height / 2 });
    return out;
  }, [lat, lon, width, height, z, scale]);

  const size = 256 * scale;
  const f = radar.frames[frame];
  // Rings at round distances (25, 50, 100… miles), far enough apart to stay quiet
  const perMile = (256 * 2 ** z * scale) / (24901 * Math.cos((lat * Math.PI) / 180));
  const step = [25, 50, 100, 200, 400].find((m) => m * perMile >= 70) ?? 400;
  const rings = [1, 2, 3, 4].map((n) => n * step * perMile);

  return (
    <div className="radar" style={{ width, height }}>
      <div className="radar-map">
        {radar.frames.map((fr, i) =>
          tiles.map((t) => (
            <img
              key={`r${z}-${i}-${t.tx}${t.ty}`}
              className="radar-tile radar-rain"
              src={fr.url.replace("{z}", String(z)).replace("{x}", String(t.tx)).replace("{y}", String(t.ty))}
              style={{ left: t.left, top: t.top, width: size, height: size, opacity: i === frame ? 0.85 : 0 }}
              alt=""
            />
          ))
        )}
        {tiles.map((t) => (
          <img key={`l${z}-${t.tx}${t.ty}`} className="radar-tile radar-places" src={`${ESRI}/World_Boundaries_and_Places/MapServer/tile/${z}/${t.ty}/${t.tx}`} style={{ left: t.left, top: t.top, width: size, height: size }} alt="" />
        ))}
        {rings.map((d) => (
          <div key={d} className="radar-ring" style={{ left: width / 2 - d, top: height / 2 - d, width: d * 2, height: d * 2 }} />
        ))}
      </div>
      <div className="radar-home" style={{ left: width / 2, top: height / 2 }} />
      <div className="radar-label">
        Radar
        <span>
          {f ? DateTime.fromMillis(f.time).setZone(tz).toFormat("h:mm a") : ""}
          {quiet && " \u00b7 Dry for the next couple of hours"}
        </span>
      </div>
    </div>
  );
}

/* ──────────────────────────── Today ───────────────────────────── */

/** Today previews tomorrow in the evening, or once the day has little left. */
function todayShowsTomorrow(events: CalEvent[], now: DateTime, tz: string, maxRows: number) {
  const today = now.startOf("day");
  const todays = events.filter((e) => onDay(e, today, tz));
  const upcoming = todays.filter((e) => !e.allDay && eventEnd(e, tz) > now);
  const used = todays.filter((e) => e.allDay).length + upcoming.length;
  const hasTomorrow = events.some((e) => onDay(e, today.plus({ days: 1 }), tz));
  return hasTomorrow && maxRows - used >= 2 && (upcoming.length < 2 || now.hour >= 18);
}

type Row =
  | { type: "header"; label: string; key: string }
  | { type: "event"; e: CalEvent; key: string; status: "now" | "next" | "later" | "allday"; progress?: number };

export function TodayList({
  events,
  now,
  tz,
  h24,
  maxRows = 5,
  previewTomorrow = true,
  scale = 1
}: {
  events: CalEvent[];
  now: DateTime;
  tz: string;
  h24: boolean;
  maxRows?: number;
  /** Off where the calendar beside it already shows tomorrow */
  previewTomorrow?: boolean;
  scale?: number;
}) {
  const { rows, hidden, empty, doneCount } = useMemo(() => {
    const out: Row[] = [];
    const today = now.startOf("day");
    const todays = events.filter((e) => onDay(e, today, tz));
    const timed = todays.filter((e) => !e.allDay);
    const upcoming = timed.filter((e) => eventEnd(e, tz) > now);

    for (const e of todays.filter((x) => x.allDay)) out.push({ type: "event", e, key: e.id, status: "allday" });
    let nextMarked = false;
    for (const e of upcoming) {
      const s = eventStart(e, tz);
      const en = eventEnd(e, tz);
      if (s <= now) {
        out.push({ type: "event", e, key: e.id, status: "now", progress: (now.toMillis() - s.toMillis()) / Math.max(1, en.toMillis() - s.toMillis()) });
      } else {
        out.push({ type: "event", e, key: e.id, status: nextMarked ? "later" : "next" });
        nextMarked = true;
      }
    }
    const todayCount = out.length;
    // Evening, or the day is wrapping up: show what's first tomorrow
    const room = maxRows - out.length;
    if (previewTomorrow && todayShowsTomorrow(events, now, tz, maxRows)) {
      const tomorrow = today.plus({ days: 1 });
      const tm = events.filter((e) => onDay(e, tomorrow, tz)).slice(0, room - 1);
      if (tm.length) {
        out.push({ type: "header", label: "Tomorrow", key: "tomorrow" });
        for (const e of tm) out.push({ type: "event", e, key: `t-${e.id}`, status: e.allDay ? "allday" : "later" });
      }
    }
    return {
      rows: out.slice(0, maxRows),
      hidden: Math.max(0, todayCount - maxRows),
      empty: todays.length === 0,
      doneCount: timed.length - upcoming.length
    };
  }, [events, now, tz, maxRows, previewTomorrow]);

  const nothingLeftToday = rows.every((r) => r.key.startsWith("t-") || r.type === "header");
  const row = (r: Row) => {
    if (r.type === "header") return <div className="today-sub">{r.label}</div>;
    const s = eventStart(r.e, tz);
    const until = s.toMillis() - now.toMillis();
    const status = r.status === "now" ? "Now" : r.status === "next" && until < 6 * 3600_000 ? `in ${humanDuration(until)}` : "";
    return (
      <div className={`today-row ${r.status}`} style={{ ["--c" as string]: r.e.color }}>
        <div className="today-time">{r.status === "allday" ? "All day" : fmtTime(s, h24)}</div>
        <div className="today-title">
          <span className="dot" />
          <span className="today-text">{r.e.title}</span>
        </div>
        <Swap className="today-status" k={status}>
          {status}
        </Swap>
        {r.status === "now" && (
          <div className="today-progress">
            <span style={{ width: `${Math.min(100, (r.progress ?? 0) * 100)}%` }} />
          </div>
        )}
      </div>
    );
  };

  const list: { key: string; node: React.ReactNode }[] = [];
  if (nothingLeftToday) {
    const quiet = empty ? "Nothing scheduled today" : doneCount ? "All done for today" : "Nothing else today";
    list.push({ key: quiet, node: <div className="today-quiet">{quiet}</div> });
  }
  for (const r of rows) list.push({ key: r.key, node: row(r) });
  if (hidden > 0) list.push({ key: "more", node: <div className="today-more">+{hidden} more today</div> });
  return (
    <div className="today" style={{ ["--k" as string]: scale }}>
      <RevealList items={list} />
    </div>
  );
}

/* ─────────────────────────── House ────────────────────────────── */

type Attention = { id: string; tone: "warn" | "danger"; icon: string; text: string; sub?: string };

function stateWord(kind: string, state: string) {
  if (state === "on") return kind === "door" || kind === "window" ? "open" : "on";
  if (state === "off") return kind === "door" || kind === "window" ? "closed" : "off";
  if (state === "not_home") return "away";
  return state.replace(/_/g, " ");
}

export function attentionItems(state: Snapshot, now: DateTime, guest: boolean): Attention[] {
  const out: Attention[] = [];
  for (const a of state.weather?.alerts ?? []) {
    out.push({
      id: a.id,
      tone: a.severity === "Moderate" ? "warn" : "danger",
      icon: "alert",
      text: a.event,
      sub: a.ends ? `until ${DateTime.fromISO(a.ends).setZone(now.zone).toFormat("ccc h:mm a")}` : undefined
    });
  }
  if (!guest) {
    for (const t of state.config.house.tiles) {
      const e = state.ha.entities[t.entity];
      if (!e || !t.alertWhen.includes(e.state)) continue;
      if ((now.toMillis() - e.changed) / 60000 < t.alertAfterMinutes) continue;
      out.push({
        id: t.entity,
        tone: "warn",
        icon: t.kind === "lock" ? "unlock" : t.kind === "garage" ? "garageOpen" : "doorOpen",
        text: `${t.name} ${stateWord(t.kind, e.state)}`,
        sub: humanDuration(now.toMillis() - e.changed)
      });
    }
  }
  return out;
}

/** Alerts in a space that is always there, so one arriving never pushes anything. The most serious come first. */
export function AttentionBar({ items, rows = 1 }: { items: Attention[]; rows?: number }) {
  const sorted = [...items].sort((a, b) => Number(b.tone === "danger") - Number(a.tone === "danger"));
  const shown = sorted.slice(0, rows);
  const more = sorted.length - shown.length;
  return (
    <div className="zone" style={{ ["--rows" as string]: rows }}>
      <Swap className="zone-rows attention" k={[...shown.map((a) => `${a.id} ${a.tone} ${a.text}`), more || ""].join("|").replace(/^\|*$/, "")}>
        {shown.map((a, i) => (
          <div key={a.id} className="attention-row">
            <div className={`attention-item ${a.tone}`}>
              <Icon name={a.icon} size={21} stroke={2} />
              <span className="attention-text">{a.text}</span>
              {a.sub && (
                <Swap as="span" className="attention-sub" k={a.sub}>
                  {a.sub}
                </Swap>
              )}
            </div>
            {more > 0 && i === shown.length - 1 && <span className="zone-more">+{more} more</span>}
          </div>
        ))}
      </Swap>
    </div>
  );
}

/** A car's charge: green while it fills, amber when it needs plugging in. */
function Battery({ level, charging }: { level: number; charging: boolean }) {
  return (
    <span className={`batt ${charging ? "charging" : level <= 20 ? "low" : ""}`}>
      <svg viewBox="0 0 26 13" aria-hidden>
        <rect x="0.75" y="0.75" width="21.5" height="11.5" rx="3" fill="none" stroke="currentColor" strokeWidth="1.5" opacity="0.6" />
        <rect x="24" y="4" width="2" height="5" rx="1" fill="currentColor" opacity="0.6" />
        <rect x="2.75" y="2.75" width={Math.max(1.5, (17.5 * Math.min(100, level)) / 100)} height="7.5" rx="1.5" fill="currentColor" />
      </svg>
      {Math.round(level)}%{charging && " charging"}
    </span>
  );
}

/** "Home", "Away", or the name of the Home Assistant zone they're in. */
function whereabouts(state?: string) {
  if (!state || state === "unavailable" || state === "unknown") return "Unknown";
  if (state === "not_home") return "Away";
  const s = state.replace(/_/g, " ");
  return s[0].toUpperCase() + s.slice(1);
}

export function People({ state, size = 56 }: { state: Snapshot; size?: number }) {
  const people = state.config.house.people;
  if (!people.length) return null;
  return (
    <div className="people">
      {people.map((p) => {
        const e = state.ha.entities[p.entity];
        const where = whereabouts(e?.state);
        const level = parseFloat((p.battery && state.ha.entities[p.battery]?.state) || "");
        const charging = ["charging", "starting"].includes((state.ha.entities[p.charging]?.state ?? "").toLowerCase());
        const pic = e?.attrs.entity_picture ? `${basePath}/api/ha/image?entity=${p.entity}` : p.picture;
        return (
          <div key={p.entity} className={`person ${where === "Home" ? "home" : ""} ${where === "Unknown" ? "lost" : ""}`}>
            <div className="avatar" style={{ width: size, height: size, fontSize: size * 0.42 }}>
              {p.vehicle ? <Icon name="car" size={size * 0.56} /> : pic ? <img src={pic} alt="" /> : p.name.slice(0, 1)}
            </div>
            <div>
              <div className="person-name">{p.name}</div>
              <div className="person-where">
                <Swap as="span" k={where}>
                  {where}
                </Swap>
                {level >= 0 && <Battery level={level} charging={charging} />}
              </div>
            </div>
          </div>
        );
      })}
    </div>
  );
}

/**
 * One calm line about the house instead of a wall of tiles: "All locked · 69° inside".
 * Anything open or unlocked is named here at once; the alert bar follows if it stays that way.
 */
export function HouseSummary({ state, guest }: { state: Snapshot; guest: boolean }) {
  const tiles = state.config.house.tiles.filter((t) => !guest || t.guestVisible);
  const ent = (id: string) => state.ha.entities[id];
  const secure = guest ? [] : tiles.filter((t) => ["lock", "door", "garage", "window"].includes(t.kind) && ent(t.entity));
  const wrong: string[] = [];
  for (const t of secure) {
    const s = ent(t.entity)!.state;
    if (t.alertWhen.includes(s)) wrong.push(`${t.name} ${stateWord(t.kind, s)}`);
    // Never claim "all locked" about something that can't be checked
    else if (s === "unavailable" || s === "unknown") wrong.push(`${t.name} not responding`);
  }
  const calm: string[] = [];
  if (secure.length && !wrong.length && state.ha.connected) calm.push(secure.some((t) => t.kind === "lock") ? "All locked" : "All closed");
  for (const t of tiles) {
    const temp = t.kind === "climate" ? ent(t.entity)?.attrs.current_temperature : null;
    if (temp != null) calm.push(`${Math.round(Number(temp))}${deg} inside`);
  }
  return (
    <Swap className="house-summary" k={[...wrong, "/", ...calm].join("|").replace(/^\/$/, "")}>
      {(wrong.length > 0 || secure.length > 0) && <Icon name={wrong.length ? "alert" : "check"} size={19} stroke={2.2} className={wrong.length ? "warn" : "ok"} />}
      <span>
        {wrong.length > 0 && <span className="warn">{wrong.join("  \u00b7  ")}</span>}
        {wrong.length > 0 && calm.length > 0 && "  \u00b7  "}
        {calm.join("  \u00b7  ")}
      </span>
    </Swap>
  );
}

/** Google TV and Android TV only say which app is open, and by its package name. */
const TV_APPS: Record<string, string> = {
  "com.netflix.ninja": "Netflix",
  "com.google.android.youtube.tv": "YouTube",
  "com.google.android.youtube.tvunplugged": "YouTube TV",
  "com.google.android.youtube.tvmusic": "YouTube Music",
  "com.disney.disneyplus": "Disney+",
  "com.hulu.livingroomplus": "Hulu",
  "com.hulu.plus": "Hulu",
  "com.amazon.amazonvideo.livingroom": "Prime Video",
  "com.wbd.stream": "Max",
  "com.hbo.hbonow": "Max",
  "com.apple.atve.androidtv.appletv": "Apple TV",
  "com.peacocktv.peacockandroid": "Peacock",
  "com.cbs.ott": "Paramount+",
  "com.plexapp.android": "Plex",
  "com.spotify.tv.android": "Spotify",
  "com.espn.score_center": "ESPN",
  "com.sling": "Sling",
  "com.tubitv": "Tubi",
  "tv.pluto.android": "Pluto TV",
  "tv.twitch.android.app": "Twitch",
  "org.jellyfin.androidtv": "Jellyfin"
};

/** An app name fit to show, or "" for home screens and system services. */
function appName(e: HaEntity): string {
  const app = String(e.attrs.app_name ?? "");
  return TV_APPS[app] ?? (/^[a-z][\w-]*(\.[\w-]+)+$/.test(app) ? "" : app);
}

const roomOf = (e: HaEntity) => e.name.toLowerCase().replace(/\b(apple|google|android|tv|display|cast|\d+)\b/g, "").replace(/\s+/g, " ").trim();

/** What's on, newest first. A pause stays up for a while, since people come back. */
export function nowPlaying(state: Snapshot): HaEntity[] {
  const hidden = new Set(state.config.house.hideMediaPlayers);
  const seen = new Set<string>();
  const rank = (e: HaEntity) => ["playing", "on", "paused"].indexOf(e.state);
  const active = Object.values(state.ha.entities).filter(
    (e) =>
      e.id.startsWith("media_player.") &&
      !hidden.has(e.id) &&
      (e.attrs.media_title || appName(e)) &&
      (e.state === "playing" || (e.state === "on" && !!appName(e)) || (e.state === "paused" && Date.now() - e.changed < 15 * 60_000))
  );
  // "on" only tells us the app, so it gives way to anything in that room with a title
  const detailed = new Set(active.filter((e) => e.state !== "on").map(roomOf));
  return active
    .filter((e) => e.state !== "on" || !detailed.has(roomOf(e)))
    .sort((a, b) => rank(a) - rank(b) || Number(isAppleTv(b)) - Number(isAppleTv(a)) || b.changed - a.changed)
    .filter((e) => {
      // The TV or speaker an Apple TV plays through often reports the same thing again
      const what = String(e.attrs.media_title ?? "").toLowerCase();
      if (what && seen.has(what)) return false;
      seen.add(what);
      return true;
    });
}

const isAppleTv = (e: HaEntity) => /apple[ _]?tv/i.test(`${e.id} ${e.name}`);

function Player({ p }: { p: HaEntity }) {
  const { media_title, media_series_title: series, media_season: season, media_episode: episode, media_artist: artist } = p.attrs;
  const app = appName(p);
  const music = p.attrs.media_content_type === "music" || !!artist;
  const title = series || media_title || app;
  const number = series && season && episode ? `S${season} E${episode}` : "";
  const about = [p.state === "paused" && "Paused", p.name, number || artist, app !== title && app].filter(Boolean).join(" \u00b7 ");
  return (
    <Swap className={`np ${p.state === "paused" ? "paused" : ""}`} k={`${title} ${about}`}>
      <div className="np-art">
        {p.attrs.entity_picture ? (
          <img src={`${basePath}/api/ha/image?entity=${p.id}&t=${encodeURIComponent(`${series ?? ""} ${media_title ?? app}`)}`} alt="" />
        ) : (
          <Icon name={music ? "music" : "tv"} size={21} />
        )}
      </div>
      <div className="np-text">
        <div className="np-title">{title}</div>
        <div className="np-room">{about}</div>
      </div>
    </Swap>
  );
}

/** What's on, in a space that is always there, so starting a show never pushes anything. */
export function NowPlaying({ players, rows = 2 }: { players: HaEntity[]; rows?: number }) {
  const shown = players.slice(0, rows);
  const more = players.length - shown.length;
  return (
    <div className="zone" style={{ ["--rows" as string]: rows }}>
      <Swap className="zone-rows" k={[...shown.map((p) => p.id), more || ""].join("|").replace(/^\|*$/, "")}>
        {shown.map((p, i) => (
          <div key={p.id} className="np-row">
            <Player p={p} />
            {more > 0 && i === shown.length - 1 && <span className="zone-more">+{more} more</span>}
          </div>
        ))}
      </Swap>
    </div>
  );
}

/* ──────────────────────────── Fun ─────────────────────────────── */

const FUN_LABEL: Record<FunItem["kind"], string> = { joke: "Dad joke", fact: "Did you know", history: "On this day" };

/** A small code guests scan to join the Wi-Fi: white on whatever is behind it. */
export function WifiCard({ wifi }: { wifi: WifiCode | null }) {
  if (!wifi) return null;
  return (
    <div className="wifi">
      <svg viewBox={`0 0 ${wifi.size} ${wifi.size}`} shapeRendering="crispEdges" role="img" aria-label={`QR code to join ${wifi.name}`}>
        <path d={wifi.path} fill="#fff" />
      </svg>
      <div>
        <div className="wifi-hint">Wi-Fi</div>
        <div className="wifi-name">{wifi.name}</div>
      </div>
    </div>
  );
}

export function FunCard({ items, rotateSeconds, scale = 1 }: { items: FunItem[]; rotateSeconds: number; scale?: number }) {
  // Turns come from the clock, so every TV changes together and a reload doesn't skip ahead
  const every = Math.max(1, rotateSeconds) * 1000;
  const [turn, setTurn] = useState(() => Math.floor(Date.now() / every));
  const [item, setItem] = useState<FunItem | undefined>(() => items[turn % Math.max(1, items.length)]);
  const [reveal, setReveal] = useState(false);
  useEffect(() => {
    const t = setTimeout(() => setTurn(Math.floor(Date.now() / every)), every - (Date.now() % every) + 50);
    return () => clearTimeout(t);
  }, [turn, every]);
  // New items arrive from the server now and then; what's showing stays until its turn is over
  const latest = useRef(items);
  latest.current = items;
  const none = !items.length;
  useEffect(() => {
    setItem(latest.current[turn % Math.max(1, latest.current.length)]);
    setReveal(false);
    const r = setTimeout(() => setReveal(true), Math.min(12_000, every * 0.35));
    return () => clearTimeout(r);
  }, [turn, every, none]);

  if (!item) return null;
  return (
    <Swap className="fun" k={`turn${turn}`} style={{ ["--k" as string]: scale }}>
      <div className="fun-label">
        {FUN_LABEL[item.kind]}
        {item.meta && <span> · {item.meta}</span>}
      </div>
      <div className="fun-text">
        {item.text}
        {item.punchline && <span className={`fun-punch ${reveal ? "show" : ""}`}> {item.punchline}</span>}
      </div>
    </Swap>
  );
}

export function StatusDot({ online, ha }: { online: boolean; ha: Snapshot["ha"] }) {
  const text = !online ? "Reconnecting…" : ha.configured && !ha.connected ? "Home Assistant offline" : "";
  return (
    <Swap className="status-dot" k={text}>
      {text}
    </Swap>
  );
}
