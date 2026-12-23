import { getHub } from "@/lib/server/hub";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/**
 * Some cameras (Wyze, Nest) have no stream Home Assistant can pass on; they only make direct WebRTC
 * calls. This carries the setup messages between a screen and Home Assistant. The video itself
 * goes straight from the camera's service to the screen.
 */
type Event = { type: "session"; session_id: string } | { type: "answer"; answer: string } | { type: "candidate"; candidate: unknown } | { type: "error"; code?: string; message?: string };

/** What the screen needs to know before it calls. */
export async function GET(req: Request) {
  const entity = new URL(req.url).searchParams.get("entity") || "";
  if (!getHub().camera(entity)) return new Response("unknown camera", { status: 404 });
  try {
    return Response.json(await getHub().haRequest({ type: "camera/webrtc/get_client_config", entity_id: entity }), { headers: { "Cache-Control": "no-store" } });
  } catch (err) {
    console.warn(`[denboard] webrtc ${entity}:`, String(err));
    return new Response("no live video", { status: 502 });
  }
}

/** Takes the screen's offer and answers with one JSON message per line. The call lasts as long as this stays open. */
export async function POST(req: Request) {
  const entity = new URL(req.url).searchParams.get("entity") || "";
  const hub = getHub();
  if (!hub.camera(entity)) return new Response("unknown camera", { status: 404 });
  const body = (await req.json().catch(() => null)) as { offer?: unknown; candidates?: unknown } | null;
  if (typeof body?.offer !== "string" || body.offer.length > 100_000 || !Array.isArray(body.candidates)) return new Response("bad offer", { status: 400 });
  const { offer } = body;
  const candidates = body.candidates.slice(0, 60);

  const text = new TextEncoder();
  let out!: ReadableStreamDefaultController<Uint8Array>;
  let hangUp = () => {};
  let closed = false;
  let beat: ReturnType<typeof setInterval>;
  const end = () => {
    if (closed) return;
    closed = true;
    clearInterval(beat);
    hangUp();
    try {
      out.close();
    } catch {}
  };
  const say = (line: string) => {
    if (!closed) out.enqueue(text.encode(line + "\n"));
  };
  const stream = new ReadableStream<Uint8Array>({
    start(c) {
      out = c;
    },
    cancel: end
  });
  beat = setInterval(() => say(""), 20_000); // notices a TV that was switched off
  req.signal.addEventListener("abort", end);

  try {
    const stop = await hub.haSubscribe(
      { type: "camera/webrtc/offer", entity_id: entity, offer },
      (raw) => {
        const e = raw as Event;
        if (e.type === "session") {
          for (const candidate of candidates) {
            hub.haRequest({ type: "camera/webrtc/candidate", entity_id: entity, session_id: e.session_id, candidate }).catch(() => {});
          }
        } else if (e.type === "answer" || e.type === "candidate") say(JSON.stringify(e));
        else if (e.type === "error") {
          console.warn(`[denboard] webrtc ${entity}:`, e.message ?? e.code);
          end();
        }
      },
      end
    );
    if (closed || req.signal.aborted) {
      stop();
      end();
    } else hangUp = stop;
  } catch (err) {
    end();
    console.warn(`[denboard] webrtc ${entity}:`, String(err));
    return new Response("no live video", { status: 502 });
  }
  return new Response(stream, { headers: { "Content-Type": "application/x-ndjson", "Cache-Control": "no-store, no-transform", "X-Accel-Buffering": "no" } });
}
