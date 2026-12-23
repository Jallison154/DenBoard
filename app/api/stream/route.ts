import { getHub } from "@/lib/server/hub";
import { BUILD } from "@/lib/build";
import { isScreenId } from "@/lib/server/screens";
import type { StreamMessage } from "@/lib/types";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/** Server-Sent Events: a full snapshot on connect, then small patches as things change. */
export async function GET(req: Request) {
  const hub = getHub();
  const q = new URL(req.url).searchParams;
  const id = q.get("screen");
  const enc = new TextEncoder();
  let cleanup = () => {};

  const stream = new ReadableStream({
    start(controller) {
      const send = (msg: StreamMessage) => {
        // A frozen screen stops reading but stays connected; don't pile up messages for it
        if ((controller.desiredSize ?? 0) < -300) return cleanup();
        controller.enqueue(enc.encode(`data: ${JSON.stringify(msg)}\n\n`));
      };
      send({ type: "beat", build: BUILD });
      let left = () => {};
      if (isScreenId(id)) {
        left = hub.screens.opened(id, q.get("size") ?? "", q.get("view") ?? "");
        send({ type: "screen", id, data: hub.screens.setup(id) });
      }
      send({ type: "snapshot", data: hub.snapshot });
      const unsub = hub.subscribe((msg) => {
        if (!("id" in msg) || msg.id === undefined || msg.id === id) send(msg);
      });
      // Keeps proxies (Caddy/Nginx/Cloudflare) from idling the stream out, and lets screens notice a dead link
      const beat = setInterval(() => send({ type: "beat", build: BUILD }), 20000);
      cleanup = () => {
        cleanup = () => {}; // abort and cancel can both fire
        left();
        unsub();
        clearInterval(beat);
        try {
          controller.close();
        } catch {}
      };
      req.signal.addEventListener("abort", () => cleanup());
    },
    cancel() {
      cleanup();
    }
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no"
    }
  });
}
