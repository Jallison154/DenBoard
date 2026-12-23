"use client";

import { useEffect, useRef, useState } from "react";
import { useLive } from "./useLive";
import type { CameraShow } from "@/lib/types";

const basePath = process.env.NEXT_PUBLIC_BASE_PATH || "";

/** One snapshot after another: fills in while the video starts, or when a TV can't play it. */
function useStills(entity: string, every: number, on: boolean, small = false) {
  const [src, setSrc] = useState("");
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (!on) return;
    let live = true;
    let url = "";
    let timer: ReturnType<typeof setTimeout>;
    const abort = new AbortController();
    const next = async () => {
      const began = Date.now();
      let ok = false;
      try {
        const res = await fetch(`${basePath}/api/ha/camera?entity=${entity}${small ? "&small=1" : ""}`, { signal: abort.signal, cache: "no-store" });
        if (!res.ok) throw new Error();
        const fresh = URL.createObjectURL(await res.blob());
        const img = new Image();
        img.src = fresh;
        await img.decode().catch(() => {}); // draw only finished pictures, so it never flickers
        if (!live) return URL.revokeObjectURL(fresh);
        const old = url;
        url = fresh;
        setSrc(fresh);
        if (old) setTimeout(() => URL.revokeObjectURL(old), 1000);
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
  }, [entity, every, on, small]);

  return { src, failed };
}

/** A camera large over the dashboard. */
export function CameraView({ show, on, close }: { show: CameraShow; /** false while it fades out */ on: boolean; close: () => void }) {
  const video = useRef<HTMLVideoElement>(null);
  const status = useLive(video, show.entity, true);
  const live = status === "live";
  const { src, failed } = useStills(show.entity, 700, !live);

  useEffect(() => {
    const key = (e: KeyboardEvent) => e.key === "Escape" && close();
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [close]);

  const note = live ? "" : failed ? (src ? "Picture paused, reconnecting" : "Camera isn\u2019t answering") : status === "failed" ? "Snapshots" : "Starting live video";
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
  const { src, failed } = useStills(entity, 2000, on && !live, true);
  return (
    <figure className={failed && !live ? "stale" : ""}>
      {src && <img src={src} alt="" />}
      <video ref={video} className={live ? "" : "warming"} muted playsInline />
      <figcaption>
        {name}
        {!live && (failed ? <span>offline</span> : status === "failed" && <span>snapshots</span>)}
      </figcaption>
    </figure>
  );
}

/** The cameras, side by side or stacked. Off while one is shown large, so the TV plays one video. */
export function CameraRow({ cameras, stacked, feature, on }: { cameras: { entity: string; name: string }[]; stacked?: boolean; /** two across, with an odd one out shown large */ feature?: boolean; on: boolean }) {
  if (!cameras.length) return null;
  const shown = cameras.slice(0, 4);
  return (
    <section className={`cam-row ${feature ? `feature ${shown.length % 2 ? "odd" : ""}` : ""}`} style={stacked || feature ? undefined : { gridTemplateColumns: `repeat(${Math.max(3, shown.length)}, minmax(0, 1fr))` }}>
      {shown.map((c) => (
        <CameraTile key={c.entity} entity={c.entity} name={c.name} on={on} />
      ))}
    </section>
  );
}
