"use client";

import { useCallback, useEffect, useMemo, useState, useRef } from "react";
import { DateTime } from "luxon";
import { useDashboard, useGuestMode, useNow } from "./useDashboard";
import { Stage } from "./Stage";
import { Sky } from "./Sky";
import { Backdrop } from "./Backdrop";
import { WeatherFx } from "./WeatherFx";
import { CameraRow, CameraView } from "./CameraView";
import { ViewMenu } from "./ViewMenu";
import {
  AttentionBar,
  Clock,
  FunCard,
  HouseSummary,
  NowPlaying,
  People,
  Radar,
  StatusDot,
  TodayList,
  WeatherNow,
  WeekForecast,
  WifiCard,
  attentionItems,
  nowPlaying
} from "./panels";
import { WeeksCalendar } from "./WeeksCalendar";
import { Reveal, Swap, useSwap } from "./Fade";
import { atClock, eventEnd, eventStart, fmtTime, greeting, onDay } from "@/lib/time";
import type { CalEvent, Snapshot } from "@/lib/types";

export type Layout = "portrait" | "landscape" | "hotel" | "nest";

const SIZES: Record<Layout, { w: number; h: number }> = {
  portrait: { w: 1080, h: 1920 },
  landscape: { w: 1920, h: 1080 },
  hotel: { w: 1920, h: 1080 },
  nest: { w: 1024, h: 600 }
};

function nightDimLevel(state: Snapshot | null, now: DateTime): number {
  const nd = state?.config.nightDim;
  if (!nd) return 0;
  const start = atClock(now, nd.start);
  const end = atClock(now, nd.end);
  const inWindow = start > end ? now >= start || now < end : now >= start && now < end;
  return inWindow ? Math.min(0.85, Math.max(0, 1 - nd.level)) : 0;
}

export function Dashboard({ layout }: { layout: Layout }) {
  // Everything here depends on the screen's clock, so skip server rendering entirely
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);
  return mounted ? <DashboardInner layout={layout} /> : null;
}

function DashboardInner({ layout: address }: { layout: Layout }) {
  const { state, online, id, setup, nameTag, camera, setCamera, cameraLive } = useDashboard(address);
  // A view picked for this screen in settings wins over the address it has open
  const layout = setup?.view ?? address;
  const { guest: autoGuest, haGuest } = useGuestMode(state);
  const guest = setup?.guest === "on" ? true : setup?.guest === "off" ? false : autoGuest;
  const [photo, setPhoto] = useState(false);
  const closeCamera = useCallback(() => setCamera(null), [setCamera]);
  const cameraOk = camera && (!guest || camera.guestVisible) && (!camera.auto || setup?.popups !== false);
  const tick = useNow(1000);
  const tz = state?.config.timezone ?? Intl.DateTimeFormat().resolvedOptions().timeZone;
  const now = DateTime.fromMillis(tick, { zone: tz });
  const minuteKey = now.toFormat("yyyy-MM-dd HH:mm");
  // Panels that only care about the minute re-render once a minute, not every second
  const minuteNow = useMemo(() => now.startOf("minute"), [minuteKey]); // eslint-disable-line react-hooks/exhaustive-deps

  // Changing view, or guest mode, fades out one layout before the next comes in
  const view = useSwap({ layout, guest }, state ? `${layout} ${guest}` : "", 600);
  const shown = view.value;
  const cam = useSwap(cameraOk ? camera : null, cameraOk ? camera.entity : "", 400);
  const tag = useSwap(nameTag, nameTag, 400);
  const outside = state?.weather && state.config.weatherMotion ? state.weather.current : null;
  const sky = useSwap(outside, outside ? `${outside.kind} ${outside.isDay}` : "", 2000);
  const { w, h } = SIZES[shown.layout];
  const dim = nightDimLevel(state, now);

  return (
    <div className={photo ? "on-photo" : undefined}>
      <Backdrop bg={state?.background ?? null} now={minuteNow} weather={state?.weather ?? null} dim={dim} onReady={setPhoto} />
      {sky.value && sky.key && <WeatherFx key={sky.key} kind={sky.value.kind} isDay={sky.value.isDay} on={sky.on} />}
      <Stage width={w} height={h} dim={photo ? 0 : dim}>
        <div className={`sky-fade ${photo ? "off" : ""}`}>
          <Sky now={minuteNow} weather={state?.weather ?? null} />
        </div>
        <div key={view.key} className={`view swap ${view.on ? "" : "off"}`}>
        {!state ? (
          <div className="boot">
            <Clock now={now} h24={false} size={layout === "nest" ? 128 : 150} plain />
          </div>
        ) : shown.layout === "hotel" ? (
          <Hotel state={state} now={now} minuteNow={minuteNow} guest={shown.guest} />
        ) : shown.guest ? (
          <Guest state={state} now={now} minuteNow={minuteNow} tiles={!cam.key} layout={shown.layout} />
        ) : shown.layout === "portrait" ? (
          <Portrait state={state} now={now} minuteNow={minuteNow} tiles={!cam.key} />
        ) : shown.layout === "landscape" ? (
          <Landscape state={state} now={now} minuteNow={minuteNow} tiles={!cam.key} />
        ) : (
          <Nest state={state} now={now} minuteNow={minuteNow} tiles={!cam.key} />
        )}
        </div>
        {state && <StatusDot online={online} ha={state.ha} />}
        {state?.config.demo && <div className="demo-badge">Demo data</div>}
      </Stage>
      <ViewMenu layout={layout} guest={guest} haGuest={haGuest} screen={id} managed={!!setup && (setup.view !== null || setup.guest !== "auto")} />
      {cam.value && cam.key && <CameraView key={cam.key} show={cam.value} on={cam.on} close={closeCamera} onLive={cameraLive} />}
      {tag.key && <div className={`name-tag swap ${tag.on ? "" : "off"}`}>{tag.value}</div>}
    </div>
  );
}

type ViewProps = { state: Snapshot; now: DateTime; minuteNow: DateTime; /** play the camera tiles */ tiles: boolean };

/* ───────────── Portrait 1080×1920 — the den's 43" vertical TV ───────────── */

function radarFresh(state: Snapshot, now: DateTime) {
  const newest = state.radar?.frames.at(-1);
  return !!newest && now.toMillis() - newest.time <= 60 * 60_000;
}

/** Always up, unless the radar service has gone quiet and the picture would be misleading. */
function LiveRadar({ state, now, width, height, shrink }: { state: Snapshot; now: DateTime; width: number; height: number; shrink?: number }) {
  const { lat, lon, timezone, radarZoom } = state.config;
  const fresh = radarFresh(state, now);
  return (
    <Reveal show={fresh}>
      {fresh && <Radar radar={state.radar!} lat={lat} lon={lon} tz={timezone} width={width} height={height} zoom={radarZoom} shrink={shrink} quiet={!!state.weather && !state.weather.precipSoon} />}
    </Reveal>
  );
}

function CalendarSection({ state, events, now, gap }: { state: Snapshot; events: CalEvent[]; now: DateTime; gap?: React.RefObject<HTMLDivElement | null> }) {
  const c = state.config;
  const tz = c.timezone;
  // Everything that changes what is drawn: the day, the events, and which of today's are over
  const looks = useMemo(() => {
    const today = now.startOf("day");
    return `${today.toISODate()} ${events.map((e) => [e.id, e.title, e.start, e.end, e.color, onDay(e, today, tz) && eventEnd(e, tz) <= now]).join("|")}`;
  }, [events, now, tz]);
  const { value, on } = useSwap({ events, now }, looks, 500);
  return (
    <section className={`cal-sec swap ${gap ? "snug" : ""} ${on ? "" : "off"}`}>
      <WeeksCalendar events={value.events} now={value.now} tz={c.timezone} h24={c.clock24h} weekStartsOn={c.calendar.weekStartsOn} gap={gap} />
    </section>
  );
}

function HouseFooter({ state, avatar }: { state: Snapshot; avatar: number }) {
  if (!state.ha.configured) return null;
  return (
    <div className="house">
      <People state={state} size={avatar} />
      <div className="house-right">
        <HouseSummary state={state} guest={false} />
      </div>
    </div>
  );
}

/** What's playing and anything needing attention. Its size never changes, so nothing around it moves. */
function Zones({ state, now, players, alerts }: { state: Snapshot; now: DateTime; players: number; alerts: number }) {
  return (
    <div className="zones">
      {state.ha.configured && <NowPlaying players={nowPlaying(state)} rows={players} />}
      <AttentionBar items={attentionItems(state, now, false)} rows={alerts} />
    </div>
  );
}

function Portrait({ state, now, minuteNow, tiles }: ViewProps) {
  const c = state.config;
  const events = state.calendar?.events ?? [];
  const gap = useRef<HTMLDivElement>(null);
  const cameras = c.house.cameras;
  // Four across leaves each one small, so they pair up and share their space with the radar
  const beside = cameras.length >= 4 && radarFresh(state, minuteNow);

  return (
    <div className="layout portrait">
      <header className="hero">
        <Clock now={now} h24={c.clock24h} size={150} />
        <WeatherNow weather={state.weather} animate={c.weatherMotion} size={80} />
      </header>

      <Zones state={state} now={minuteNow} players={2} alerts={2} />

      <section className="sec">
        <h2 className="label">Today</h2>
        <TodayList events={events} now={minuteNow} tz={c.timezone} h24={c.clock24h} maxRows={4} previewTomorrow={false} scale={0.6} />
      </section>

      {/* Today stays up top; everything from here down sits at the bottom of the screen */}
      <div className="gap" ref={gap} />

      <section className="sec">
        <WeekForecast weather={state.weather} days={6} animate={c.weatherMotion} />
      </section>

      {!beside && <LiveRadar state={state} now={minuteNow} width={972} height={230} />}

      <CalendarSection state={state} events={events} now={minuteNow} gap={gap} />

      <footer className="sec foot">
        <HouseFooter state={state} avatar={40} />
        {state.fun && <FunCard items={state.fun.items} rotateSeconds={c.funRotateSeconds} scale={0.7} />}
        <div className={beside ? "cams-radar" : undefined}>
          <CameraRow cameras={cameras} square={beside} on={tiles} />
          {beside && <LiveRadar state={state} now={minuteNow} width={336} height={330} shrink={336 / 972} />}
        </div>
      </footer>
    </div>
  );
}

/* ───────────── Landscape 1920×1080 — other TVs ───────────── */

function Landscape({ state, now, minuteNow, tiles }: ViewProps) {
  const c = state.config;
  const events = state.calendar?.events ?? [];

  const cameras = state.config.house.cameras;

  return (
    <div className={`layout landscape ${cameras.length ? "with-cams" : ""}`}>
      <div className="l-left">
        <div className="l-top">
          <Clock now={now} h24={c.clock24h} size={cameras.length ? 112 : 126} />
          <Zones state={state} now={minuteNow} players={1} alerts={2} />
        </div>
        <WeatherNow weather={state.weather} animate={c.weatherMotion} size={64} />
        <section className="sec">
          <WeekForecast weather={state.weather} days={cameras.length ? 4 : 5} animate={c.weatherMotion} />
        </section>
        <section className="sec">
          <h2 className="label">Today</h2>
          <TodayList events={events} now={minuteNow} tz={c.timezone} h24={c.clock24h} maxRows={3} previewTomorrow={false} scale={cameras.length ? 0.5 : 0.54} />
        </section>
        {!cameras.length && <LiveRadar state={state} now={minuteNow} width={560} height={200} />}
        {state.fun && (
          <section className="sec">
            <FunCard items={state.fun.items} rotateSeconds={c.funRotateSeconds} scale={0.6} />
          </section>
        )}
      </div>
      <div className="l-right">
        <CalendarSection state={state} events={events} now={minuteNow} />
        <footer className="sec foot">
          <HouseFooter state={state} avatar={36} />
        </footer>
      </div>
      {cameras.length > 0 && (
        <div className="l-cams">
          <CameraRow cameras={cameras} stacked on={tiles} />
          {cameras.length < 4 && <LiveRadar state={state} now={minuteNow} width={410} height={231} />}
        </div>
      )}
    </div>
  );
}

/* ───────────── Hotel 1920×1080 — a hold screen for landscape TVs ───────────── */

/** The photo does the work here. Time and weather large, then only what's next and who's home. */
function Hotel({ state, now, minuteNow, guest }: Omit<ViewProps, "tiles"> & { guest: boolean }) {
  const c = state.config;
  const all = state.calendar?.events ?? [];
  const events = guest ? all.filter((e) => c.guestCalendars.includes(e.calendar)) : all;
  const soon = minuteNow.startOf("day").plus({ days: 7 });
  const next = events
    .filter((e) => eventEnd(e, c.timezone) > minuteNow && eventStart(e, c.timezone) < soon)
    .sort((a, b) => eventStart(a, c.timezone).toMillis() - eventStart(b, c.timezone).toMillis())
    .slice(0, 3);

  return (
    <div className="layout hotel">
      <div>
        <Swap className="h-hello" k={greeting(minuteNow.hour)}>
          {greeting(minuteNow.hour)}
        </Swap>
        {guest && <div className="h-welcome">{c.guestWelcome}</div>}
      </div>
      {guest && <WifiCard wifi={c.guestWifi} />}
      <AttentionBar items={attentionItems(state, minuteNow, guest)} rows={2} />
      <div className="gap" />
      <div className="h-main">
        <Clock now={now} h24={c.clock24h} size={260} plain />
        <WeatherNow weather={state.weather} animate={c.weatherMotion} size={120} />
      </div>
      <footer className="h-foot">
        {next.length > 0 ? (
          <Swap className="h-next" k={next.map((e) => `${e.id} ${e.title} ${whenNext(e, minuteNow, c.timezone, c.clock24h)}`).join("|")}>
            {next.map((e) => (
              <div key={e.id} className="h-event" style={{ ["--c" as string]: e.color }}>
                <div className="h-when">{whenNext(e, minuteNow, c.timezone, c.clock24h)}</div>
                <div className="h-title">{e.title}</div>
              </div>
            ))}
          </Swap>
        ) : (
          <div className="h-when">{guest ? "" : "Nothing coming up this week"}</div>
        )}
        <div className="h-house">
          {!guest && <People state={state} size={52} />}
          <HouseSummary state={state} guest={guest} />
        </div>
      </footer>
    </div>
  );
}

/** "Now", "6:30 PM", "Tomorrow 9:00 AM", "Friday" */
function whenNext(e: CalEvent, now: DateTime, tz: string, h24: boolean) {
  const start = eventStart(e, tz);
  if (start <= now) return e.allDay ? "Today" : "Now";
  const days = Math.round(start.startOf("day").diff(now.startOf("day"), "days").days);
  const day = days === 0 ? "" : days === 1 ? "Tomorrow" : start.toFormat("cccc");
  return e.allDay ? day || "Today" : `${day} ${fmtTime(start, h24)}`.trim();
}

/* ───────────── Nest Hub / small 1024×600 ───────────── */

function Nest({ state, now, minuteNow }: ViewProps) {
  const c = state.config;
  const events = state.calendar?.events ?? [];
  return (
    <div className="layout nest">
      <div className="n-left">
        <Clock now={now} h24={c.clock24h} size={128} />
        <Zones state={state} now={minuteNow} players={1} alerts={2} />
        <WeatherNow weather={state.weather} animate={c.weatherMotion} size={64} />
      </div>
      <div className="n-right">
        <h2 className="label">Today</h2>
        <TodayList events={events} now={minuteNow} tz={c.timezone} h24={c.clock24h} maxRows={4} scale={0.62} />
      </div>
    </div>
  );
}

/* ───────────── Guests, on any screen ───────────── */

/**
 * For visitors: the time, the weather, a joke and the cameras, with room for the photo.
 * Nothing about the family shows unless it was picked under Guests in settings.
 */
function Guest({ state, now, minuteNow, tiles, layout }: ViewProps & { layout: Exclude<Layout, "hotel"> }) {
  const c = state.config;
  const small = layout === "nest";
  const today = minuteNow.startOf("day");
  const events = (state.calendar?.events ?? []).filter((e) => c.guestCalendars.includes(e.calendar));
  const plans = events.some((e) => onDay(e, today, c.timezone) && (e.allDay || eventEnd(e, c.timezone) > minuteNow));
  const jokes = state.fun?.items.filter((x) => x.kind === "joke") ?? [];
  const cameras = small ? [] : c.house.cameras.filter((x) => x.guestVisible);
  const sizes = { portrait: [175, 74], landscape: [140, 62], nest: [120, 50] }[layout];

  return (
    <div className={`layout guest guest-${layout}`}>
      <header className="g-top">
        <Clock now={now} h24={c.clock24h} size={sizes[0]} />
        <div className="g-weather">
          <WeatherNow weather={state.weather} animate={c.weatherMotion} size={sizes[1]} />
          <HouseSummary state={state} guest />
        </div>
      </header>
      <AttentionBar items={attentionItems(state, minuteNow, true)} />
      <div className="g-welcome">{c.guestWelcome}</div>
      <WifiCard wifi={c.guestWifi} />
      <div className="gap" />
      {plans && !small && (
        <section>
          <h2 className="label">Today</h2>
          <TodayList events={events} now={minuteNow} tz={c.timezone} h24={c.clock24h} maxRows={3} previewTomorrow={false} scale={0.6} />
        </section>
      )}
      {!small && <WeekForecast weather={state.weather} days={6} animate={c.weatherMotion} />}
      {jokes.length > 0 && <FunCard items={jokes} rotateSeconds={c.funRotateSeconds} scale={0.7} />}
      <CameraRow cameras={cameras} on={tiles} />
    </div>
  );
}
