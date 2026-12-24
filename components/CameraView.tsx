"use client";

import { useEffect, useRef, useState } from "react";
import { takeStill, useLive, useOccasional } from "./useLive";
import type { CameraShow } from "@/lib/types";

const basePath = process.env.NEXT_PUBLIC_BASE_PATH || "";

/** One snapshot after another: fills in while the video starts, or when a TV can't play it. */
function useStills(entity: string, every: number, on: boolean, { small = false, shared = false } = {}) {
  const [src, setSrc] = useState("");
  const [failed, setFailed] = useState(false);
  const [current, setCurrent] = useState(false); // shared pictures are arriving from the screen that has the call

  useEffect(() => {
    if (!on) return;
    const opened = Date.now();
    let live = true;
    let url = "";
    let timer: ReturnType<typeof setTimeout>;
    const abort = new AbortController();
    let have = "";
    // Cameras that only do live calls: the last picture any screen took
    const from = () => (shared ? `${basePath}/api/ha/still?entity=${entity}&have=${have}` : `${basePath}/api/ha/camera?entity=${entity}${small ? "&small=1" : ""}`);
    const next = async () => {
      const began = Date.now();
      let ok = false;
      try {
        const res = await fetch(from(), { signal: abort.signal, cache: "no-store" });
        if (!res.ok) throw new Error();
        if (res.status !== 204) {
          const fresh = URL.createObjectURL(await res.blob());
          const img = new Image();
          img.src = fresh;
          await img.decode().catch(() => {}); // draw only finished pictures, so it never flickers
          if (!live) return URL.revokeObjectURL(fresh);
          have = res.headers.get("x-at") ?? "";
          if (shared && Number(res.headers.get("x-age")) < Date.now() - opened) setCurrent(true);
          const old = url;
          url = fresh;
          setSrc(fresh);
          if (old) setTimeout(() => URL.revokeObjectURL(old), 1000);
        }
        ok = true;
      } catch {
        /* callers show it; keeps trying */
      }
      if (!live) return;
      setFailed(!ok);
      timer = setTimeout(next, ok ? Math.max(50, every - (Date.now() - began)) : Math.max(3000, every));
    };
    void next();
    return () => {
      live = false;
      abort.abort();
      clearTimeout(timer);
      if (url) URL.revokeObjectURL(url);
    };
  }, [entity, every, on, small, shared]);

  return { src, failed, current };
}

/** A camera large over the dashboard. */
export function CameraView({ show, on, close, onLive }: { show: CameraShow; /** false while it fades out */ on: boolean; close: () => void; onLive: () => void }) {
  const video = useRef<HTMLVideoElement>(null);
  const status = useLive(video, show.entity, true);
  const live = status === "live";
  const { src, failed, current } = useStills(show.entity, 700, !live, { shared: show.still });

  useEffect(() => {
    if (live || current) onLive();
  }, [live, current, onLive]);

  useEffect(() => {
    if (!live || !show.still) return;
    // It's awake anyway: refresh the picture in the row
    const t = setTimeout(() => video.current && void takeStill(video.current, show.entity), 3000);
    return () => clearTimeout(t);
  }, [live, show.entity, show.still]);

  useEffect(() => {
    const key = (e: KeyboardEvent) => e.key === "Escape" && close();
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [close]);

  const note = live || current ? "" : failed && status === "failed" ? (src ? "Picture paused, reconnecting" : "Camera isn\u2019t answering") : status === "failed" ? "Snapshots" : "Starting live video";
  return (
    <div className={`cam swap ${on ? "" : "off"}`} role="dialog" aria-label={`${show.name} camera`} onClick={close}>
      <figure>
        <div className="cam-media">
          {src && <img src={src} alt="" />}
          <video ref={video} className={live ? "" : "warming"} muted playsInline />
        </div>
        <figcaption>
          {show.name}
          {note && <span>{note}</span>}
        </figcaption>
      </figure>
    </div>
  );
}

function CameraTile({ entity, name, on }: { entity: string; name: string; on: boolean }) {
  const video = useRef<HTMLVideoElement>(null);
  const status = useLive(video, entity, on);
  const live = status === "live";
  const { src, failed } = useStills(entity, 2000, on && !live, { small: true });
  return (
    <figure className={failed && !live ? "stale" : ""}>
      {src && <img src={src} alt="" />}
      <video ref={video} className={live ? "" : "warming"} muted playsInline />
      <figcaption>
        {name}
        {!live && (status === "starting" ? !src && <span>connecting</span> : <span>{failed ? "offline" : "snapshots"}</span>)}
      </figcaption>
    </figure>
  );
}

function agoText(ms: number) {
  const min = Math.floor(ms / 60_000);
  return min < 1 ? "just now" : min < 60 ? `${min} min ago` : `${Math.floor(min / 60)} hr ago`;
}

/** A picture taken now and then, so a battery camera can sleep. */
function PictureTile({ entity, name, on }: { entity: string; name: string; on: boolean }) {
  const video = useRef<HTMLVideoElement>(null);
  const { src, age, taking } = useOccasional(video, entity, on);
  return (
    <figure>
      {src && <img key={src} src={src} alt="" />}
      {/* Takes the picture, out of sight */}
      <video ref={video} className="warming" muted playsInline />
      <figcaption>
        {name}
        <span>{src ? agoText(age) : taking ? "connecting" : "no picture yet"}</span>
      </figcaption>
    </figure>
  );
}

/** The cameras, side by side or stacked. Off while one is shown large, so the TV plays one video. */
export function CameraRow({ cameras, stacked, square, on }: { cameras: { entity: string; name: string; still?: boolean }[]; stacked?: boolean; /** two by two */ square?: boolean; on: boolean }) {
  if (!cameras.length) return null;
  const shown = cameras.slice(0, 4);
  return (
    <section className="cam-row" style={stacked ? undefined : { gridTemplateColumns: `repeat(${square ? 2 : Math.max(3, shown.length)}, minmax(0, 1fr))` }}>
      {shown.map((c) => {
        const Tile = c.still ? PictureTile : CameraTile;
        return <Tile key={c.entity} entity={c.entity} name={c.name} on={on} />;
      })}
    </section>
  );
}
