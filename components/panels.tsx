"use client";

import { useRef, useEffect, useMemo, useState } from "react";
import { DateTime } from "luxon";
import type { CalEvent, FunItem, HaEntity, RadarSlice, Snapshot, WeatherSlice } from "@/lib/types";
import { eventEnd, eventStart, fmtTime, humanDuration, onDay } from "@/lib/time";
import { WeatherIcon } from "./WeatherIcon";
import { Icon } from "./Icon";

const basePath = process.env.NEXT_PUBLIC_BASE_PATH || "";
const deg = "°";

/* ───────────────────────────── Clock ───────────────────────────── */

export function Clock({ now, h24, size = 220 }: { now: DateTime; h24: boolean; size?: number }) {
  return (
    <div className="clock">
      <div className="clock-time" style={{ fontSize: size }}>
        {h24 ? now.toFormat("HH:mm") : now.toFormat("h:mm")}
        {!h24 && <span className="clock-ampm" style={{ fontSize: size * 0.2 }}>{now.toFormat("a")}</span>}
      </div>
      <div className="clock-date" style={{ fontSize: Math.max(26, Math.round(size * 0.18)) }}>
        {now.toFormat("cccc, LLLL d")}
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
        <WeatherIcon kind={c.kind} isDay={c.isDay} size={size * 0.85} animate={animate} />
        <div className="wn-temp" style={{ fontSize: size }}>
          {c.temp}
          {deg}
        </div>
      </div>
      <div className="wn-sub" style={{ fontSize: Math.max(24, size * 0.23) }}>
        {c.label} · {today.hi}
        {deg} / {today.lo}
        {deg}
      </div>
    </div>
  );
}

/** A quiet row of days — no bars or boxes. */
export function WeekForecast({ weather, days = 6, animate = true }: { weather: WeatherSlice | null; days?: number; animate?: boolean }) {
  if (!weather) return null;
  return (
    <div className="week" style={{ gridTemplateColumns: `repeat(${days}, 1fr)` }}>
      {weather.daily.slice(1, 1 + days).map((d) => (
        <div key={d.date} className="week-day">
          <div className="week-name">{DateTime.fromISO(d.date).toFormat("ccc")}</div>
          <WeatherIcon kind={d.kind} size={56} animate={animate} />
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
    </div>
  );
}

/* ──────────────────────────── Radar ───────────────────────────── */

const Z = 7;
function project(lat: number, lon: number) {
  const n = 256 * 2 ** Z;
  const x = ((lon + 180) / 360) * n;
  const r = (lat * Math.PI) / 180;
  const y = ((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2) * n;
  return { x, y };
}

const ESRI = "https://server.arcgisonline.com/ArcGIS/rest/services/Canvas";

export function Radar({ radar, lat, lon, width, height, scale = 1.6 }: { radar: RadarSlice; lat: number; lon: number; width: number; height: number; scale?: number }) {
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
    const { x, y } = project(lat, lon);
    const halfW = width / 2 / scale;
    const halfH = height / 2 / scale;
    const out: { tx: number; ty: number; left: number; top: number }[] = [];
    for (let tx = Math.floor((x - halfW) / 256); tx <= Math.floor((x + halfW) / 256); tx++)
      for (let ty = Math.floor((y - halfH) / 256); ty <= Math.floor((y + halfH) / 256); ty++)
        out.push({ tx, ty, left: (tx * 256 - x) * scale + width / 2, top: (ty * 256 - y) * scale + height / 2 });
    return out;
  }, [lat, lon, width, height, scale]);

  const size = 256 * scale;
  const f = radar.frames[frame];
  return (
    <div className="radar" style={{ width, height }}>
      {tiles.map((t) => (
        <img key={`b${t.tx}${t.ty}`} className="radar-tile" src={`${ESRI}/World_Dark_Gray_Base/MapServer/tile/${Z}/${t.ty}/${t.tx}`} style={{ left: t.left, top: t.top, width: size, height: size }} alt="" />
      ))}
      {radar.frames.map((fr, i) =>
        tiles.map((t) => (
          <img
            key={`r${i}-${t.tx}${t.ty}`}
            className="radar-tile radar-rain"
            src={fr.url.replace("{z}", String(Z)).replace("{x}", String(t.tx)).replace("{y}", String(t.ty))}
            style={{ left: t.left, top: t.top, width: size, height: size, opacity: i === frame ? 0.85 : 0 }}
            alt=""
          />
        ))
      )}
      <div className="radar-home" style={{ left: width / 2, top: height / 2 }} />
      <div className="radar-label">Radar · {f ? DateTime.fromMillis(f.time).toFormat("h:mm a") : ""}</div>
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
  guest,
  guestWelcome,
  previewTomorrow = true,
  scale = 1
}: {
  events: CalEvent[];
  now: DateTime;
  tz: string;
  h24: boolean;
  maxRows?: number;
  guest?: boolean;
  guestWelcome?: string;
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

  if (guest && !events.length) {
    return (
      <div className="today" style={{ ["--k" as string]: scale }}>
        <div className="today-welcome">{guestWelcome}</div>
      </div>
    );
  }

  const nothingLeftToday = rows.every((r) => r.key.startsWith("t-") || r.type === "header");
  return (
    <div className="today" style={{ ["--k" as string]: scale }}>
      {nothingLeftToday && <div className="today-quiet">{empty ? "Nothing scheduled today" : doneCount ? "All done for today" : "Nothing else today"}</div>}
      {rows.map((r) => {
        if (r.type === "header") return <div key={r.key} className="today-sub">{r.label}</div>;
        const s = eventStart(r.e, tz);
        const until = s.toMillis() - now.toMillis();
        return (
          <div key={r.key} className={`today-row ${r.status}`} style={{ ["--c" as string]: r.e.color }}>
            <div className="today-time">{r.status === "allday" ? "All day" : fmtTime(s, h24)}</div>
            <div className="today-title">
              <span className="dot" />
              <span className="today-text">{r.e.title}</span>
            </div>
            <div className="today-status">
              {r.status === "now" && "Now"}
              {r.status === "next" && until < 6 * 3600_000 && `in ${humanDuration(until)}`}
            </div>
            {r.status === "now" && (
              <div className="today-progress">
                <span style={{ width: `${Math.min(100, (r.progress ?? 0) * 100)}%` }} />
              </div>
            )}
          </div>
        );
      })}
      {hidden > 0 && <div className="today-more">+{hidden} more today</div>}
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

export function AttentionBar({ items }: { items: Attention[] }) {
  if (!items.length) return null;
  return (
    <div className="attention">
      {items.map((a) => (
        <div key={a.id} className={`attention-item ${a.tone}`}>
          <Icon name={a.icon} size={32} stroke={2} />
          <span>{a.text}</span>
          {a.sub && <span className="attention-sub">{a.sub}</span>}
        </div>
      ))}
    </div>
  );
}

export function People({ state, size = 56 }: { state: Snapshot; size?: number }) {
  const people = state.config.house.people;
  if (!people.length) return null;
  return (
    <div className="people">
      {people.map((p) => {
        const e = state.ha.entities[p.entity];
        const home = e?.state === "home";
        const pic = e?.attrs.entity_picture ? `${basePath}/api/ha/image?entity=${p.entity}` : p.picture;
        return (
          <div key={p.entity} className={`person ${home ? "home" : "away"}`}>
            <div className="avatar" style={{ width: size, height: size, fontSize: size * 0.42 }}>
              {pic ? <img src={pic} alt="" /> : p.name.slice(0, 1)}
            </div>
            <div className="person-name">{p.name}</div>
          </div>
        );
      })}
    </div>
  );
}

/**
 * One calm line about the house instead of a wall of tiles:
 * "All locked · 69° inside". Anything wrong goes to the alert bar instead.
 */
export function HouseSummary({ state, guest }: { state: Snapshot; guest: boolean }) {
  const parts: string[] = [];
  const tiles = state.config.house.tiles.filter((t) => !guest || t.guestVisible);
  const ent = (id: string) => state.ha.entities[id];
  const secure = tiles.filter((t) => ["lock", "door", "garage", "window"].includes(t.kind) && ent(t.entity));
  let ok = true;
  if (secure.length && !guest) {
    const open = secure.filter((t) => t.alertWhen.includes(ent(t.entity)!.state));
    ok = open.length === 0;
    parts.push(ok ? (secure.some((t) => t.kind === "lock") ? "All locked" : "All closed") : `${open.length} open`);
  }
  for (const t of tiles) {
    const e = ent(t.entity);
    if (!e) continue;
    if (t.kind === "climate" && e.attrs.current_temperature != null) parts.push(`${Math.round(Number(e.attrs.current_temperature))}${deg} inside`);
  }
  if (!parts.length) return null;
  return (
    <div className="house-summary">
      <Icon name={ok ? "check" : "alert"} size={26} stroke={2.2} className={ok ? "ok" : "warn"} />
      {parts.join("  ·  ")}
    </div>
  );
}

/** What's on, newest first. A pause stays up for a while, since people come back. */
export function nowPlaying(state: Snapshot): HaEntity[] {
  const hidden = new Set(state.config.house.hideMediaPlayers);
  const seen = new Set<string>();
  return Object.values(state.ha.entities)
    .filter((e) => e.id.startsWith("media_player.") && !hidden.has(e.id) && (e.attrs.media_title || e.attrs.app_name))
    .filter((e) => e.state === "playing" || (e.state === "paused" && Date.now() - e.changed < 15 * 60_000))
    .sort((a, b) => Number(b.state === "playing") - Number(a.state === "playing") || Number(isAppleTv(b)) - Number(isAppleTv(a)) || b.changed - a.changed)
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
  const { media_title, media_series_title: series, media_season: season, media_episode: episode, media_artist: artist, app_name: app } = p.attrs;
  const music = p.attrs.media_content_type === "music" || !!artist;
  const title = series || media_title || app;
  const number = series && season && episode ? `S${season} E${episode}` : "";
  const about = [p.state === "paused" && "Paused", p.name, number || artist, app !== title && app].filter(Boolean).join(" \u00b7 ");
  return (
    <div className={`np ${p.state === "paused" ? "paused" : ""}`}>
      <div className="np-art">
        {p.attrs.entity_picture ? (
          <img src={`${basePath}/api/ha/image?entity=${p.id}&t=${encodeURIComponent(`${series ?? ""} ${media_title ?? app}`)}`} alt="" />
        ) : (
          <Icon name={music ? "music" : "tv"} size={28} />
        )}
      </div>
      <div className="np-text">
        <div className="np-title">{title}</div>
        <div className="np-room">{about}</div>
      </div>
    </div>
  );
}

export function NowPlaying({ players }: { players: HaEntity[] }) {
  if (!players.length) return null;
  const shown = players.slice(0, 3);
  return (
    <div className="np-row" style={{ gridTemplateColumns: `repeat(${shown.length}, minmax(0, 1fr))` }}>
      {shown.map((p) => (
        <Player key={p.id} p={p} />
      ))}
    </div>
  );
}

/* ──────────────────────────── Fun ─────────────────────────────── */

const FUN_LABEL: Record<FunItem["kind"], string> = { joke: "Dad joke", fact: "Did you know", history: "On this day" };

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
    <div className="fun" key={turn} style={{ ["--k" as string]: scale }}>
      <div className="fun-label">
        {FUN_LABEL[item.kind]}
        {item.meta && <span> · {item.meta}</span>}
      </div>
      <div className="fun-text">
        {item.text}
        {item.punchline && <span className={`fun-punch ${reveal ? "show" : ""}`}> {item.punchline}</span>}
      </div>
    </div>
  );
}

export function StatusDot({ online, ha }: { online: boolean; ha: Snapshot["ha"] }) {
  if (online && (!ha.configured || ha.connected)) return null;
  return <div className="status-dot">{!online ? "Reconnecting…" : "Home Assistant offline"}</div>;
}
