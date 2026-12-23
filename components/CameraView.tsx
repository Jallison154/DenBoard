"use client";

import { useEffect, useState } from "react";
import type { CameraShow } from "@/lib/types";

const basePath = process.env.NEXT_PUBLIC_BASE_PATH || "";

/**
 * One still after another instead of video, because stills work in every TV browser and
 * need no extra server.
 */
function useStills(entity: string, every: number, small = false) {
  const [src, setSrc] = useState("");
  const [failed, setFailed] = useState(false);

  useEffect(() => {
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
  }, [entity, every, small]);

  return { src, failed };
}

/** A camera large over the dashboard. */
export function CameraView({ show, close }: { show: CameraShow; close: () => void }) {
  const { src, failed } = useStills(show.entity, 700);

  useEffect(() => {
    const key = (e: KeyboardEvent) => e.key === "Escape" && close();
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [close]);

  return (
    <div className="cam" role="dialog" aria-label={`${show.name} camera`} onClick={close}>
      <figure>
        {src ? <img src={src} alt="" /> : <div className="cam-wait" />}
        <figcaption>
          {show.name}
          {failed ? <span>{src ? "Picture paused, reconnecting" : "Camera isn\u2019t answering"}</span> : !src && <span>Connecting</span>}
        </figcaption>
      </figure>
    </div>
  );
}

function CameraTile({ entity, name }: { entity: string; name: string }) {
  const { src, failed } = useStills(entity, 2000, true);
  return (
    <figure className={failed ? "stale" : ""}>
      {src && <img src={src} alt="" />}
      <figcaption>{failed ? `${name} \u00b7 offline` : name}</figcaption>
    </figure>
  );
}

/** The cameras, side by side or stacked. */
export function CameraRow({ cameras, stacked }: { cameras: { entity: string; name: string }[]; stacked?: boolean }) {
  if (!cameras.length) return null;
  const shown = cameras.slice(0, 4);
  return (
    <section className="cam-row" style={stacked ? undefined : { gridTemplateColumns: `repeat(${Math.max(3, shown.length)}, minmax(0, 1fr))` }}>
      {shown.map((c) => (
        <CameraTile key={c.entity} entity={c.entity} name={c.name} />
      ))}
    </section>
  );
}
