"use client";

import { useEffect, useState, type RefObject } from "react";

const basePath = process.env.NEXT_PUBLIC_BASE_PATH || "";
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const once = (t: EventTarget, name: string, signal: AbortSignal) =>
  new Promise<void>((ok, no) => {
    t.addEventListener(name, () => ok(), { once: true });
    signal.addEventListener("abort", () => no(new Error("stopped")), { once: true });
  });

/** This browser can't play this camera; no point trying again. */
class Unplayable extends Error {}

/**
 * Plays a camera's live video in the given <video>. "failed" means snapshots should stand in;
 * it keeps retrying in the background, less and less often.
 */
export function useLive(video: RefObject<HTMLVideoElement | null>, entity: string, wanted: boolean) {
  // Browsers allow six connections per site across all tabs, so tabs nobody sees let go of theirs
  const [seen, setSeen] = useState(() => !document.hidden);
  useEffect(() => {
    const look = () => setSeen(!document.hidden);
    document.addEventListener("visibilitychange", look);
    return () => document.removeEventListener("visibilitychange", look);
  }, []);
  const on = wanted && seen;
  const [status, setStatus] = useState<"starting" | "live" | "failed">("starting");

  useEffect(() => {
    const el = video.current;
    if (!on || !el) return;
    let gone = false;
    let attempt: AbortController | null = null;

    void (async () => {
      let fails = 0;
      while (!gone) {
        attempt = new AbortController();
        const began = Date.now();
        try {
          await play(el, entity, attempt, () => !gone && setStatus("live"));
        } catch (err) {
          if (gone) return;
          setStatus("failed");
          if (err instanceof Unplayable) return;
        }
        // A feed that ran for a while just dropped; one that never got going backs off
        fails = Date.now() - began > 60_000 ? 1 : fails + 1;
        await sleep(Math.min(300_000, 1500 * 2 ** (fails - 1)));
      }
    })();

    return () => {
      gone = true;
      attempt?.abort();
      setStatus("starting");
    };
  }, [video, entity, on]);

  return status;
}

async function play(video: HTMLVideoElement, entity: string, stop: AbortController, live: () => void) {
  const { signal } = stop;
  if (typeof MediaSource === "undefined") throw new Unplayable();
  const res = await fetch(`${basePath}/api/ha/live?entity=${entity}`, { signal, cache: "no-store" });
  if (res.status === 501) throw new Unplayable();
  if (!res.ok || !res.body) throw new Error(`HTTP ${res.status}`);
  const type = `video/mp4; codecs="${res.headers.get("x-codecs")}"`;
  if (!MediaSource.isTypeSupported(type)) {
    stop.abort();
    throw new Unplayable();
  }

  const source = new MediaSource();
  const url = URL.createObjectURL(source);
  let last = -1;
  let movedAt = Date.now();
  const failed = () => stop.abort();
  video.addEventListener("error", failed);
  const watchdog = setInterval(() => {
    if (video.currentTime !== last) {
      if (last >= 0 && video.currentTime > last) live();
      last = video.currentTime;
      movedAt = Date.now();
    } else if (Date.now() - movedAt > 15_000) stop.abort(); // frozen
  }, 500);

  try {
    const opened = once(source, "sourceopen", signal);
    video.src = url;
    await opened;
    const buf = source.addSourceBuffer(type);
    const settle = () => (buf.updating ? once(buf, "updateend", signal) : Promise.resolve());
    const reader = res.body.getReader();
    for (;;) {
      const { value, done } = await reader.read();
      if (done) throw new Error("ended");
      buf.appendBuffer(value);
      await settle();
      const n = buf.buffered.length;
      if (!n) continue;
      const start = buf.buffered.start(n - 1);
      const end = buf.buffered.end(n - 1);
      // Begin, or catch up after a hiccup, close to live
      if (video.currentTime < start || end - video.currentTime > 5) video.currentTime = Math.max(start, end - 1.5);
      if (video.paused) video.play().catch(() => {});
      if (buf.buffered.start(0) < video.currentTime - 20) {
        buf.remove(0, video.currentTime - 8);
        await settle();
      }
    }
  } finally {
    clearInterval(watchdog);
    video.removeEventListener("error", failed);
    stop.abort();
    video.removeAttribute("src");
    video.load(); // hands the TV's video decoder back
    URL.revokeObjectURL(url);
  }
}
