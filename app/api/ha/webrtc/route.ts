import { getHub } from "@/lib/server/hub";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/**
 * Some cameras (Wyze, Nest) have no stream Home Assistant can pass on; they only make direct WebRTC
 * calls. This carries the setup messages between a screen and Home Assistant. The video itself
 * goes straight from the camera's service to the screen.
 */

/**
 * These cameras answer one caller at a time; two at once and neither gets a picture. So one screen
 * holds the call, and is asked to share pictures while others want to see it too.
 */
const g = globalThis as unknown as { __denboardCalls?: Map<string, { share: () => void }> };
const calls = (g.__denboardCalls ??= new Map());

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

type Event = { type: "session"; session_id: string } | { type: "answer"; answer: string } | { type: "candidate"; candidate: unknown } | { type: "error"; code?: string; message?: string };

/** What the screen needs to know before it calls. */
export async function GET(req: Request) {
  const entity = new URL(req.url).searchParams.get("entity") || "";
  if (!getHub().camera(entity)) return new Response("unknown camera", { status: 404 });
  for (let tries = 1; ; tries++) {
    try {
      return Response.json(await getHub().haRequest({ type: "camera/webrtc/get_client_config", entity_id: entity }), { headers: { "Cache-Control": "no-store" } });
    } catch (err) {
      // Wyze needs a moment to renew its sign-in when nobody has watched for a while
      if (tries < 6 && !req.signal.aborted) {
        await sleep(600);
        continue;
      }
      console.warn(`[denboard] webrtc ${entity}:`, String(err));
      return new Response("no live video", { status: 502 });
    }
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

  // The same screen may be hanging up its last call right now
  for (let i = 0; i < 8 && calls.has(entity); i++) await sleep(100);
  const busy = calls.get(entity);
  if (busy) {
    busy.share();
    return new Response("another screen has the call", { status: 409 });
  }
  const mine = { share: () => say('{"type":"share"}') };
  calls.set(entity, mine);

  const text = new TextEncoder();
  let out!: ReadableStreamDefaultController<Uint8Array>;
  let hangUp = () => {};
  let closed = false;
  let beat: ReturnType<typeof setInterval>;
  const end = () => {
    if (closed) return;
    closed = true;
    clearInterval(beat);
    if (calls.get(entity) === mine) calls.delete(entity);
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
