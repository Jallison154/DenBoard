"use client";

import { useEffect, useState, type RefObject } from "react";

const basePath = process.env.NEXT_PUBLIC_BASE_PATH || "";
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
/** Waits for one event. Cleans up both listeners: a stream plays for days and waits several times a second. */
const once = (t: EventTarget, name: string, signal: AbortSignal) =>
  new Promise<void>((ok, no) => {
    const done = () => {
      t.removeEventListener(name, done);
      signal.removeEventListener("abort", done);
      if (signal.aborted) no(new Error("stopped"));
      else ok();
    };
    if (signal.aborted) return no(new Error("stopped"));
    t.addEventListener(name, done);
    signal.addEventListener("abort", done);
  });

/** This browser can't play this camera; no point trying again. */
class Unplayable extends Error {}

/** Cameras that turned out to need a direct call */
const direct = new Set<string>();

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
  if (direct.has(entity)) return call(video, entity, stop, live);
  if (typeof MediaSource === "undefined") throw new Unplayable();
  const res = await fetch(`${basePath}/api/ha/live?entity=${entity}`, { signal, cache: "no-store" });
  if (res.status === 501) throw new Unplayable();
  if (res.status === 415) {
    direct.add(entity);
    return call(video, entity, stop, live);
  }
  if (!res.ok || !res.body) throw new Error(`HTTP ${res.status}`);
  const type = `video/mp4; codecs="${res.headers.get("x-codecs")}"`;
  if (!MediaSource.isTypeSupported(type)) {
    stop.abort();
    throw new Unplayable();
  }

  const source = new MediaSource();
  const url = URL.createObjectURL(source);
  const failed = () => stop.abort();
  video.addEventListener("error", failed);
  const unwatch = watchFrames(video, stop, live, 15_000);

  try {
    const opened = once(source, "sourceopen", signal);
    video.src = url;
    await opened;
    const buf = source.addSourceBuffer(type);
    const settle = () => (buf.updating ? once(buf, "updateend", signal) : Promise.resolve());
    const reader = res.body.getReader();
    // Video arrives in up to hundreds of scraps a second; hand it to the player a few times a second
    let scraps: Uint8Array<ArrayBuffer>[] = [];
    let size = 0;
    let ended = false;
    void (async () => {
      try {
        for (;;) {
          const { value, done } = await reader.read();
          if (done) break;
          scraps.push(value);
          size += value.length;
        }
      } catch {}
      ended = true;
    })();
    for (;;) {
      await sleep(200);
      if (signal.aborted || ended) throw new Error("ended");
      if (size > 24 * 1024 * 1024) throw new Error("can't keep up");
      if (!size) continue;
      const piece = new Uint8Array(size);
      let at = 0;
      for (const s of scraps) {
        piece.set(s, at);
        at += s.length;
      }
      scraps = [];
      size = 0;
      buf.appendBuffer(piece);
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
    unwatch();
    video.removeEventListener("error", failed);
    stop.abort();
    video.removeAttribute("src");
    video.load(); // hands the TV's video decoder back
    URL.revokeObjectURL(url);
  }
}

/** Saves what the video shows right now for every screen to use. */
export async function takeStill(video: HTMLVideoElement, entity: string) {
  if (!video.videoWidth) return;
  const canvas = document.createElement("canvas");
  canvas.width = Math.min(1280, video.videoWidth);
  canvas.height = Math.round((canvas.width * video.videoHeight) / video.videoWidth);
  const draw = canvas.getContext("2d")!;
  draw.drawImage(video, 0, 0, canvas.width, canvas.height);
  // Some TVs won't let a page read its video and hand back pure black
  const px = draw.getImageData(0, 0, canvas.width, canvas.height).data;
  let seen = false;
  for (let i = 0; i < px.length && !seen; i += 4 * 97) seen = px[i] + px[i + 1] + px[i + 2] > 24;
  if (!seen) return;
  const blob = await new Promise<Blob | null>((ok) => canvas.toBlob(ok, "image/jpeg", 0.82));
  if (blob) await fetch(`${basePath}/api/ha/still?entity=${entity}`, { method: "PUT", body: blob }).catch(() => {});
}

/** The shared picture of a camera that isn't played live, taking a new one when the server asks. */
export function useOccasional(video: RefObject<HTMLVideoElement | null>, entity: string, on: boolean) {
  const [src, setSrc] = useState("");
  const [age, setAge] = useState(0);
  const [taking, setTaking] = useState(false);

  useEffect(() => {
    if (!on) return;
    let gone = false;
    let url = "";
    let have = "";
    let timer: ReturnType<typeof setTimeout>;
    let shot: AbortController | null = null;

    const look = async () => {
      let again = 60_000;
      try {
        const res = await fetch(`${basePath}/api/ha/still?entity=${entity}&take=1&have=${have}`, { cache: "no-store" });
        if (!res.ok) throw new Error();
        const picture = res.status === 200 ? await res.blob() : null;
        if (gone) return;
        setAge(Number(res.headers.get("x-age")) || 0);
        if (picture) {
          const old = url;
          url = URL.createObjectURL(picture);
          have = res.headers.get("x-at") ?? "";
          setSrc(url);
          if (old) setTimeout(() => URL.revokeObjectURL(old), 1000);
        }
        const el = video.current;
        if (res.headers.get("x-take") && el) {
          shot = new AbortController();
          const stop = shot;
          setTaking(true);
          let once = false;
          await play(el, entity, stop, () => {
            if (once) return;
            once = true;
            // A moment for the picture to sharpen and brighten
            setTimeout(() => void takeStill(el, entity).finally(() => stop.abort()), 3000);
          }).catch(() => {});
          if (gone) return;
          setTaking(false);
          if (once) again = 0;
        }
      } catch {
        /* tries again in a minute */
      }
      if (!gone) timer = setTimeout(look, again);
    };
    void look();
    return () => {
      gone = true;
      clearTimeout(timer);
      shot?.abort();
      setTaking(false);
      if (url) setTimeout(() => URL.revokeObjectURL(url), 1000);
    };
  }, [video, entity, on]);

  return { src, age, taking };
}

/** Reports when the picture starts moving, and gives up when it freezes. */
function watchFrames(video: HTMLVideoElement, stop: AbortController, live: () => void, patience: number) {
  let last = -1;
  let movedAt = Date.now();
  const timer = setInterval(() => {
    if (video.currentTime !== last) {
      if (last >= 0 && video.currentTime > last) live();
      last = video.currentTime;
      movedAt = Date.now();
    } else if (Date.now() - movedAt > patience) stop.abort();
  }, 500);
  return () => clearInterval(timer);
}

/** Plays a camera that only does WebRTC. DenBoard passes the setup messages; the video comes direct. */
async function call(video: HTMLVideoElement, entity: string, stop: AbortController, live: () => void) {
  const { signal } = stop;
  if (typeof RTCPeerConnection === "undefined") throw new Unplayable();
  const at = `${basePath}/api/ha/webrtc?entity=${entity}`;
  const got = await fetch(at, { signal, cache: "no-store" });
  if (!got.ok) throw new Error(`HTTP ${got.status}`);
  const setup = (await got.json()) as { configuration?: RTCConfiguration; dataChannel?: string };

  const pc = new RTCPeerConnection(setup.configuration);
  const stream = new MediaStream();
  let playing = false;
  let shareUntil = 0;
  const unwatch = watchFrames(
    video,
    stop,
    () => {
      playing = true;
      live();
    },
    15_000 // waking a battery camera takes up to about 7 s; past this, calling again works better
  );
  let sending = false;
  const share = setInterval(() => {
    if (!playing || sending || Date.now() > shareUntil) return;
    sending = true;
    void takeStill(video, entity).finally(() => (sending = false));
  }, 1000);
  try {
    pc.ontrack = (e) => {
      stream.addTrack(e.track);
      video.play().catch(() => {});
    };
    pc.onconnectionstatechange = () => {
      if (pc.connectionState === "failed" || pc.connectionState === "closed") stop.abort();
    };
    if (setup.dataChannel) pc.createDataChannel(setup.dataChannel);
    // The screens are silent, but some cameras refuse a call without sound
    pc.addTransceiver("audio", { direction: "recvonly" });
    pc.addTransceiver("video", { direction: "recvonly" });
    video.srcObject = stream;

    const candidates: RTCIceCandidateInit[] = [];
    const gathered = new Promise<void>((ok) => {
      pc.onicecandidate = (e) => {
        if (!e.candidate) ok();
        else if (e.candidate.candidate) candidates.push(e.candidate.toJSON());
      };
    });
    const offer = await pc.createOffer();
    await pc.setLocalDescription(offer);
    await Promise.race([gathered, sleep(2500)]);

    const res = await fetch(at, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ offer: offer.sdp, candidates }), signal, cache: "no-store" });
    if (!res.ok || !res.body) throw new Error(`HTTP ${res.status}`);
    const reader = res.body.getReader();
    const text = new TextDecoder();
    const early: RTCIceCandidateInit[] = [];
    const add = (c: RTCIceCandidateInit) => pc.addIceCandidate(c).catch(() => {});
    let rest = "";
    for (;;) {
      const { value, done } = await reader.read();
      if (done) throw new Error("ended");
      rest += text.decode(value, { stream: true });
      const lines = rest.split("\n");
      rest = lines.pop()!;
      for (const line of lines) {
        if (!line) continue;
        const m = JSON.parse(line) as { type: "answer"; answer: string } | { type: "candidate"; candidate: RTCIceCandidateInit | string } | { type: "share" };
        if (m.type === "share") shareUntil = Date.now() + 30_000;
        else if (m.type === "answer") {
          await pc.setRemoteDescription({ type: "answer", sdp: m.answer });
          early.splice(0).forEach(add);
        } else {
          const c = typeof m.candidate === "string" ? { candidate: m.candidate, sdpMLineIndex: 0 } : m.candidate;
          if (pc.remoteDescription) void add(c);
          else early.push(c);
        }
      }
    }
  } finally {
    unwatch();
    clearInterval(share);
    stop.abort();
    pc.onconnectionstatechange = null;
    pc.close();
    video.srcObject = null;
  }
}
