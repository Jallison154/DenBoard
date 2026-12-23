import { getHub } from "@/lib/server/hub";
import { LiveUnavailable, NeedsWebRtc, watch } from "@/lib/server/live";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const MAX_BEHIND = 12 * 1024 * 1024;

/** Endless MP4 of a camera chosen in settings. Any other camera is refused. */
export async function GET(req: Request) {
  const entity = new URL(req.url).searchParams.get("entity") || "";
  if (!getHub().camera(entity)) return new Response("unknown camera", { status: 404 });

  let leave = () => {};
  let closed = false;
  let out!: ReadableStreamDefaultController<Uint8Array>;
  const end = () => {
    if (closed) return;
    closed = true;
    leave();
    try {
      out.close();
    } catch {}
  };
  const body = new ReadableStream<Uint8Array>(
    {
      start(c) {
        out = c;
      },
      cancel: end
    },
    new ByteLengthQueuingStrategy({ highWaterMark: MAX_BEHIND })
  );
  try {
    const feed = await watch(entity, {
      send: (chunk) => {
        if (closed) return;
        if ((out.desiredSize ?? 0) <= 0) return end(); // screen can't keep up: let it rejoin at live
        out.enqueue(chunk);
      },
      end
    });
    leave = feed.leave;
    if (closed || req.signal.aborted) {
      leave();
      end();
    }
    req.signal.addEventListener("abort", end);
    return new Response(body, {
      headers: { "Content-Type": "video/mp4", "X-Codecs": feed.codecs, "Cache-Control": "no-store, no-transform", "X-Accel-Buffering": "no" }
    });
  } catch (err) {
    return new Response("no live video", { status: err instanceof LiveUnavailable ? 501 : err instanceof NeedsWebRtc ? 415 : 502 });
  }
}
