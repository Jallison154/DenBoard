"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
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
  attentionItems,
  nowPlaying
} from "./panels";
import { WeeksCalendar } from "./WeeksCalendar";
import { atClock } from "@/lib/time";
import type { CalEvent, Snapshot } from "@/lib/types";

export type Layout = "portrait" | "landscape" | "nest";

const SIZES: Record<Layout, { w: number; h: number }> = {
  portrait: { w: 1080, h: 1920 },
  landscape: { w: 1920, h: 1080 },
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
  const { state, online, id, setup, nameTag, camera, setCamera } = useDashboard(address);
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

  const { w, h } = SIZES[layout];
  const dim = nightDimLevel(state, now);

  return (
    <div className={photo ? "on-photo" : undefined}>
      <Backdrop bg={state?.background ?? null} now={minuteNow} weather={state?.weather ?? null} dim={dim} onReady={setPhoto} />
      {state?.weather && state.config.weatherMotion && <WeatherFx kind={state.weather.current.kind} isDay={state.weather.current.isDay} />}
      <Stage width={w} height={h} dim={photo ? 0 : dim}>
        {!photo && <Sky now={minuteNow} weather={state?.weather ?? null} />}
        {!state ? (
          <div className="boot">
            <Clock now={now} h24={false} size={layout === "nest" ? 128 : 150} />
          </div>
        ) : layout === "portrait" ? (
          <Portrait state={state} now={now} minuteNow={minuteNow} guest={guest} tiles={!cameraOk} />
        ) : layout === "landscape" ? (
          <Landscape state={state} now={now} minuteNow={minuteNow} guest={guest} tiles={!cameraOk} />
        ) : (
          <Nest state={state} now={now} minuteNow={minuteNow} guest={guest} tiles={!cameraOk} />
        )}
        {state && <StatusDot online={online} ha={state.ha} />}
        {state?.config.demo && <div className="demo-badge">Demo data</div>}
      </Stage>
      <ViewMenu layout={layout} guest={guest} haGuest={haGuest} screen={id} managed={!!setup && (setup.view !== null || setup.guest !== "auto")} />
      {cameraOk && <CameraView show={camera} close={closeCamera} />}
      {nameTag && <div className="name-tag">{nameTag}</div>}
    </div>
  );
}

type ViewProps = { state: Snapshot; now: DateTime; minuteNow: DateTime; guest: boolean; /** play the camera tiles */ tiles: boolean };

function visibleEvents(state: Snapshot, guest: boolean) {
  const events = state.calendar?.events ?? [];
  // Guest screens only show calendars flagged guestVisible
  return guest ? events.filter((e) => state.config.guestCalendars.includes(e.calendar)) : events;
}

function visibleCameras(state: Snapshot, guest: boolean) {
  const all = state.config.house.cameras;
  return guest ? all.filter((x) => x.guestVisible) : all;
}

/* ───────────── Portrait 1080×1920 — the den's 43" vertical TV ───────────── */

/** Always up, unless the radar service has gone quiet and the picture would be misleading. */
function LiveRadar({ state, now, width, height }: { state: Snapshot; now: DateTime; width: number; height: number }) {
  const newest = state.radar?.frames.at(-1);
  if (!state.radar || !newest || now.toMillis() - newest.time > 60 * 60_000) return null;
  const { lat, lon, timezone } = state.config;
  return <Radar radar={state.radar} lat={lat} lon={lon} tz={timezone} width={width} height={height} quiet={!!state.weather && !state.weather.precipSoon} />;
}

/** Guests without a shared calendar get the space back instead of an empty grid. */
function CalendarSection({ state, events, now, guest }: { state: Snapshot; events: CalEvent[]; now: DateTime; guest: boolean }) {
  if (guest && !events.length) return null;
  const c = state.config;
  return (
    <section className="cal-sec">
      <WeeksCalendar events={events} now={now} tz={c.timezone} h24={c.clock24h} weekStartsOn={c.calendar.weekStartsOn} />
    </section>
  );
}

function HouseFooter({ state, guest, avatar }: { state: Snapshot; guest: boolean; avatar: number }) {
  if (!state.ha.configured) return null;
  const playing = nowPlaying(state);
  return (
    <>
      <div className="house">
        {!guest && <People state={state} size={avatar} />}
        <div className="house-right">
          <HouseSummary state={state} guest={guest} />
        </div>
      </div>
      <NowPlaying players={playing} />
    </>
  );
}

function Portrait({ state, now, minuteNow, guest, tiles }: ViewProps) {
  const c = state.config;
  const events = visibleEvents(state, guest);
  const attention = attentionItems(state, minuteNow, guest);

  return (
    <div className="layout portrait">
      <header className="hero">
        <Clock now={now} h24={c.clock24h} size={150} />
        <WeatherNow weather={state.weather} animate={c.weatherMotion} size={80} />
      </header>

      <AttentionBar items={attention} />

      {guest && !events.length && <div className="welcome">{c.guestWelcome}</div>}
      <section className="sec" hidden={guest && !events.length}>
        <h2 className="label">Today</h2>
        <TodayList events={events} now={minuteNow} tz={c.timezone} h24={c.clock24h} maxRows={4} guest={guest} guestWelcome={c.guestWelcome} previewTomorrow={guest} scale={0.6} />
      </section>

      <section className="sec">
        <WeekForecast weather={state.weather} days={6} animate={c.weatherMotion} />
      </section>

      <CalendarSection state={state} events={events} now={minuteNow} guest={guest} />

      <LiveRadar state={state} now={minuteNow} width={952} height={230} />

      <footer className="sec foot">
        <HouseFooter state={state} guest={guest} avatar={40} />
        {state.fun && <FunCard items={state.fun.items} rotateSeconds={c.funRotateSeconds} scale={0.7} />}
        <CameraRow cameras={visibleCameras(state, guest)} on={tiles} />
      </footer>
    </div>
  );
}

/* ───────────── Landscape 1920×1080 — other TVs ───────────── */

function Landscape({ state, now, minuteNow, guest, tiles }: ViewProps) {
  const c = state.config;
  const events = visibleEvents(state, guest);
  const attention = attentionItems(state, minuteNow, guest);

  const cameras = visibleCameras(state, guest);

  return (
    <div className={`layout landscape ${cameras.length ? "with-cams" : ""}`}>
      <div className="l-left">
        <Clock now={now} h24={c.clock24h} size={cameras.length ? 112 : 126} />
        <WeatherNow weather={state.weather} animate={c.weatherMotion} size={64} />
        <section className="sec">
          <WeekForecast weather={state.weather} days={cameras.length ? 4 : 5} animate={c.weatherMotion} />
        </section>
        {guest && !events.length && <div className="welcome">{c.guestWelcome}</div>}
        <section className="sec" hidden={guest && !events.length}>
          <h2 className="label">Today</h2>
          <TodayList events={events} now={minuteNow} tz={c.timezone} h24={c.clock24h} maxRows={3} guest={guest} guestWelcome={c.guestWelcome} previewTomorrow={guest} scale={cameras.length ? 0.5 : 0.54} />
        </section>
        {!cameras.length && <LiveRadar state={state} now={minuteNow} width={560} height={200} />}
        {state.fun && (
          <section className="sec">
            <FunCard items={state.fun.items} rotateSeconds={c.funRotateSeconds} scale={0.6} />
          </section>
        )}
      </div>
      <div className="l-right">
        <AttentionBar items={attention} />
        <CalendarSection state={state} events={events} now={minuteNow} guest={guest} />
        <footer className="sec foot">
          <HouseFooter state={state} guest={guest} avatar={36} />
        </footer>
      </div>
      {cameras.length > 0 && (
        <div className="l-cams">
          <CameraRow cameras={cameras} stacked on={tiles} />
          {cameras.length < 4 && <LiveRadar state={state} now={minuteNow} width={380} height={214} />}
        </div>
      )}
    </div>
  );
}

/* ───────────── Nest Hub / small 1024×600 ───────────── */

function Nest({ state, now, minuteNow, guest }: ViewProps) {
  const c = state.config;
  const events = visibleEvents(state, guest);
  const attention = attentionItems(state, minuteNow, guest);
  return (
    <div className="layout nest">
      <div className="n-left">
        <Clock now={now} h24={c.clock24h} size={128} />
        <WeatherNow weather={state.weather} animate={c.weatherMotion} size={64} />
      </div>
      <div className="n-right">
        <h2 className="label">Today</h2>
        <TodayList events={events} now={minuteNow} tz={c.timezone} h24={c.clock24h} maxRows={4} guest={guest} guestWelcome={c.guestWelcome} scale={0.62} />
      </div>
      {attention.length > 0 && (
        <div className="n-attn">
          <AttentionBar items={attention.slice(0, 2)} />
        </div>
      )}
    </div>
  );
}
