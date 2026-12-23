"use client";

import { useCallback, useEffect, useReducer, useState } from "react";
import { BUILD } from "@/lib/build";
import { leavePage } from "./Fade";
import type { CameraShow, ScreenSetup, Snapshot, StreamMessage } from "@/lib/types";

const basePath = process.env.NEXT_PUBLIC_BASE_PATH || "";

function reducer(state: Snapshot | null, msg: StreamMessage): Snapshot | null {
  if (msg.type === "snapshot") return msg.data;
  if (!state) return state;
  switch (msg.type) {
    case "calendar":
      return { ...state, calendar: msg.data };
    case "weather":
      return { ...state, weather: msg.data };
    case "radar":
      return { ...state, radar: msg.data };
    case "fun":
      return { ...state, fun: msg.data };
    case "background":
      return { ...state, background: msg.data };
    case "ha": {
      const entities = { ...state.ha.entities };
      for (const e of msg.data.changed) entities[e.id] = e;
      return { ...state, ha: { ...state.ha, connected: msg.data.connected, entities } };
    }
    default:
      return state;
  }
}

/** Load the new version, but don't loop if the browser keeps handing back the old page. */
function updateTo(build: string) {
  try {
    const [last, at] = (sessionStorage.getItem("denboard-update") ?? "").split(" ");
    if (last === build && Date.now() - Number(at) < 10 * 60_000) return;
    sessionStorage.setItem("denboard-update", `${build} ${Date.now()}`);
  } catch {
    return; // can't tell a loop apart, so leave it to the nightly reload
  }
  reload();
}

const reload = () => leavePage(() => window.location.reload());

/** A lasting id for this TV or browser, so settings can address it. */
function screenId(): string {
  try {
    const old = localStorage.getItem("denboard-screen");
    if (old && /^[a-z0-9]{8,32}$/.test(old)) return old;
  } catch {
    /* storage blocked: a new id each load still works, it just isn't remembered */
  }
  // randomUUID() needs https, which a TV on the home network won't have
  const id = Array.from({ length: 16 }, () => Math.floor(Math.random() * 36).toString(36)).join("");
  try {
    localStorage.setItem("denboard-screen", id);
  } catch {
    /* see above */
  }
  return id;
}

/** Extra time for a camera to start before its time on screen runs out */
const START_MS = 25_000;
type Showing = CameraShow & { until: number; live: boolean };

/**
 * Live dashboard state over Server-Sent Events. EventSource reconnects on its own and the
 * server re-sends a full snapshot on every (re)connect, so screens self-heal after restarts.
 */
export function useDashboard(address: string) {
  const [state, dispatch] = useReducer(reducer, null);
  const [online, setOnline] = useState(true);
  const [id] = useState(screenId);
  const [setup, setSetup] = useState<ScreenSetup | null>(null);
  const [nameTag, setNameTag] = useState("");
  const [camera, setCamera] = useState<Showing | null>(null);

  useEffect(() => {
    if (!camera) return;
    const t = setTimeout(() => setCamera(null), camera.until - Date.now());
    return () => clearTimeout(t);
  }, [camera]);
  // The time on screen counts from when there is something to see
  const cameraLive = useCallback(() => setCamera((now) => (now && !now.live ? { ...now, live: true, until: Date.now() + now.seconds * 1000 } : now)), []);

  useEffect(() => {
    let es: EventSource | null = null;
    let lostAt: number | null = null;
    let epoch: number | null = null;
    let heard = Date.now();

    const size = `${window.innerWidth}x${window.innerHeight}`;
    let tagTimer: ReturnType<typeof setTimeout>;
    let retry: ReturnType<typeof setTimeout>;
    const open = () => {
      es = new EventSource(`${basePath}/api/stream?screen=${id}&view=${address}&size=${size}`);
      es.onopen = () => {
        lostAt = null;
        setOnline(true);
      };
      es.onerror = () => {
        setOnline(false);
        lostAt ??= Date.now();
        // Some TV browsers stop retrying; force a fresh connection
        if (es?.readyState === EventSource.CLOSED) {
          es.close();
          clearTimeout(retry);
          retry = setTimeout(open, 5000);
        }
      };
      es.onmessage = (ev) => {
        heard = Date.now();
        const msg = JSON.parse(ev.data) as StreamMessage;
        if (msg.type === "beat") {
          if (msg.build !== BUILD) updateTo(msg.build);
          return;
        }
        if (msg.type === "reload") return reload();
        if (msg.type === "screen") return setSetup(msg.data);
        if (msg.type === "camera") {
          // A sensor never replaces a camera someone put up by hand
          const show = msg.data;
          return setCamera((now) => {
            if (!show) return null;
            if (show.auto && now && !now.auto) return now;
            const same = now?.entity === show.entity ? now : null;
            const live = !!same?.live;
            const until = Date.now() + show.seconds * 1000 + (live ? 0 : START_MS);
            // More motion keeps it up longer; a ring never cuts it short
            return { ...show, live, seconds: same && !live ? Math.max(same.seconds, show.seconds) : show.seconds, until: same ? Math.max(same.until, until) : until };
          });
        }
        if (msg.type === "identify") {
          setNameTag(msg.name);
          clearTimeout(tagTimer);
          tagTimer = setTimeout(() => setNameTag(""), 8000);
          return;
        }
        if (msg.type === "snapshot") {
          // Server restarted with new config/code → reload to pick up new JS too
          if (epoch != null && msg.data.epoch !== epoch) return reload();
          epoch = msg.data.epoch;
        }
        dispatch(msg);
      };
    };
    open();

    // Always-on screens start fresh every night, and early if the page ever gets heavy or sluggish
    const born = Date.now();
    let lastLook = born;
    let late = 0;
    const health = setInterval(() => {
      const gap = Date.now() - lastLook - 5000;
      lastLook = Date.now();
      // Hidden tabs and sleeping computers run late too, and that's fine
      late = document.hidden || gap > 60_000 ? 0 : late * 0.9 + Math.max(0, gap);
      const heap = (performance as { memory?: { usedJSHeapSize: number } }).memory?.usedJSHeapSize ?? 0;
      if (Date.now() - born > 15 * 60_000 && (late > 10_000 || heap > 700e6)) reload();
    }, 5000);

    const watchdog = setInterval(() => {
      // The server beats every 20s. Silence on an "open" link means it died without telling us.
      if (es?.readyState === EventSource.OPEN && Date.now() - heard > 65_000) {
        es.close();
        heard = Date.now();
        open();
      }
      if (lostAt && Date.now() - lostAt > 10 * 60_000) reload();
      const d = new Date();
      if (d.getHours() === 3 && d.getMinutes() >= 30 && Date.now() - born > 2 * 3600_000) reload();
    }, 60_000);

    return () => {
      es?.close();
      clearInterval(watchdog);
      clearInterval(health);
      clearTimeout(retry);
      clearTimeout(tagTimer);
    };
  }, [id, address]);

  return { state, online, id, setup, nameTag, camera, setCamera, cameraLive };
}

/** Re-render on an interval (clock = 1s, everything else = 30s). */
export function useNow(intervalMs = 1000) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    // Align ticks to the interval boundary so the clock flips exactly on the second/minute
    let t: ReturnType<typeof setTimeout>;
    const tick = () => {
      setNow(Date.now());
      t = setTimeout(tick, intervalMs - (Date.now() % intervalMs) + 5);
    };
    t = setTimeout(tick, intervalMs - (Date.now() % intervalMs) + 5);
    return () => clearTimeout(t);
  }, [intervalMs]);
  return now;
}

/**
 * Guest mode follows the Home Assistant toggle. ?guest=1 pins a screen to the guest view;
 * ?guest=0 only opts out until the toggle next goes off, so a screen can't get stuck ignoring it.
 */
export function useGuestMode(state: Snapshot | null): { guest: boolean; haGuest: boolean } {
  const [forced, setForced] = useState<boolean | null>(() => {
    const g = typeof window === "undefined" ? null : new URLSearchParams(window.location.search).get("guest");
    return g === "1" || g === "true" ? true : g === "0" || g === "false" ? false : null;
  });
  const haState = state ? state.ha.entities[state.config.house.guestModeEntity]?.state : undefined;
  useEffect(() => {
    if (forced !== false || haState !== "off") return;
    setForced(null);
    window.history.replaceState(null, "", window.location.pathname);
  }, [forced, haState]);
  const haGuest = haState === "on";
  return { guest: forced ?? haGuest, haGuest };
}
