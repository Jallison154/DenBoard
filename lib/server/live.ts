import { getHub } from "./hub";
import { isDemo } from "./config";

/**
 * Live camera video. Home Assistant offers each camera as HLS: a playlist plus many tiny files.
 * One loop per camera follows that playlist and passes the pieces on as a single endless MP4, so
 * Home Assistant serves each camera once however many TVs watch, and a TV needs one connection
 * per camera (browsers allow six in total).
 */
type Entry = { seq: number; part: number; whole: boolean; uri: string; key: boolean; /** first piece after the camera restarted */ restart: boolean };
type Viewer = { send: (chunk: Uint8Array) => void; end: () => void };

export class LiveUnavailable extends Error {}
/** Home Assistant can't pass this camera on; screens have to call it directly. */
export class NeedsWebRtc extends Error {}

const feeds = new Map<string, Feed>();

export async function watch(entity: string, viewer: Viewer) {
  if (isDemo()) throw new LiveUnavailable("no live video in demo mode");
  let feed = feeds.get(entity);
  if (!feed) {
    feed = new Feed(entity);
    feeds.set(entity, feed);
  }
  const f = feed;
  const { codecs, init } = await f.ready;
  viewer.send(init);
  for (const chunk of f.sinceKey) viewer.send(chunk); // start from a complete picture
  f.viewers.add(viewer);
  return { codecs, leave: () => void f.viewers.delete(viewer) };
}

class Feed {
  viewers = new Set<Viewer>();
  sinceKey: Uint8Array[] = [];
  ready: Promise<{ codecs: string; init: Uint8Array }>;
  private idleSince = Date.now();

  constructor(private entity: string) {
    let up!: (v: { codecs: string; init: Uint8Array }) => void;
    let down!: (e: unknown) => void;
    this.ready = new Promise((a, b) => ((up = a), (down = b)));
    this.ready.catch(() => {});
    void this.run(up)
      .catch((err) => {
        if (!(err instanceof NeedsWebRtc)) console.warn(`[denboard] live ${entity}:`, String(err));
        down(err);
      })
      .finally(() => {
        // Viewers reconnect, which starts a clean feed
        if (feeds.get(entity) === this) feeds.delete(entity);
        for (const v of this.viewers) v.end();
        this.viewers.clear();
      });
  }

  private watched() {
    if (this.viewers.size) this.idleSince = Date.now();
    return Date.now() - this.idleSince < 15_000;
  }

  private async run(up: (v: { codecs: string; init: Uint8Array }) => void) {
    const hub = getHub();
    const can = (await hub.haRequest({ type: "camera/capabilities", entity_id: this.entity }).catch(() => null)) as { frontend_stream_types?: string[] } | null;
    const kinds = can?.frontend_stream_types ?? [];
    if (kinds.includes("web_rtc") && !kinds.includes("hls")) throw new NeedsWebRtc();
    const { url } = (await hub.haRequest({ type: "camera/stream", entity_id: this.entity, format: "hls" })) as { url: string };
    const base = hub.haBase();
    const master = new URL(url, /^https?:\/\//i.test(base) ? base : `http://${base}`);
    const get = async (path: string | URL, seconds = 20) => {
      const res = await fetch(new URL(path, master), { signal: AbortSignal.timeout(seconds * 1000), cache: "no-store" });
      if (!res.ok) throw new Error(`stream answered HTTP ${res.status}`);
      return res;
    };
    // The first request waits while Home Assistant connects to the camera
    const codecs = /CODECS="([^"]+)"/.exec(await (await get(master, 60)).text())?.[1];
    if (!codecs) throw new Error("stream has no video yet");
    const init = new Uint8Array(await (await get("init.mp4")).arrayBuffer());

    let next: { seq: number; part: number } | null = null;
    let blocking = false;
    this.idleSince = Date.now();
    while (this.watched()) {
      const wait: string = next && blocking ? `?_HLS_msn=${next.seq}&_HLS_part=${next.part}` : "";
      const text = await (await get(`playlist.m3u8${wait}`)).text();
      blocking = text.includes("CAN-BLOCK-RELOAD=YES");
      const all = parse(text);
      let fresh: Entry[];
      if (next) {
        const { seq, part }: { seq: number; part: number } = next;
        fresh = all.filter((e) => e.seq > seq || (e.seq === seq && e.part >= part));
        const f = fresh[0];
        if (f && (f.seq > seq + 1 || (f.seq === seq ? f.part !== part || (f.whole && part > 0) : f.part !== 0))) throw new Error("fell behind");
        // Numbering that jumps back means the camera restarted
        if (!fresh.length && all.length && all[all.length - 1].seq < seq - 1) throw new Error("stream restarted");
        if (fresh.some((e) => e.restart)) throw new Error("stream restarted");
      } else {
        const start = all.map((e) => e.key).lastIndexOf(true);
        fresh = start < 0 ? [] : all.slice(start);
      }
      for (const e of fresh) {
        const chunk = new Uint8Array(await (await get(e.uri)).arrayBuffer());
        if (e.key) this.sinceKey = [];
        this.sinceKey.push(chunk);
        for (const v of [...this.viewers]) v.send(chunk);
        next = e.whole ? { seq: e.seq + 1, part: 0 } : { seq: e.seq, part: e.part + 1 };
      }
      if (next) up({ codecs, init });
      if (!blocking || !fresh.length) await new Promise((r) => setTimeout(r, 500));
    }
  }
}

/** Every piece in the playlist, in order: small parts where listed, otherwise whole segments. */
function parse(text: string): Entry[] {
  const out: Entry[] = [];
  let seq = Number(/#EXT-X-MEDIA-SEQUENCE:(\d+)/.exec(text)?.[1] ?? 0);
  let part = 0;
  let restart = false;
  const add = (e: Omit<Entry, "restart">) => {
    out.push({ ...e, restart });
    restart = false;
  };
  for (const line of text.split("\n").map((l) => l.trim())) {
    if (line === "#EXT-X-DISCONTINUITY") restart = true;
    else if (line.startsWith("#EXT-X-PART:")) {
      const uri = /URI="([^"]+)"/.exec(line)?.[1];
      if (uri) add({ seq, part: part++, whole: false, uri, key: line.includes("INDEPENDENT=YES") });
    } else if (line && !line.startsWith("#")) {
      if (!part) add({ seq, part: 0, whole: true, uri: line, key: true });
      seq++;
      part = 0;
    }
  }
  return out;
}
