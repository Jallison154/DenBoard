import { getHub } from "@/lib/server/hub";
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
        controller.enqueue(enc.encode(`data: ${JSON.stringify(msg)}\n\n`));
      };
      let left = () => {};
      if (isScreenId(id)) {
        left = hub.screens.opened(id, q.get("size") ?? "", q.get("view") ?? "");
        send({ type: "screen", id, data: hub.screens.setup(id) });
      }
      send({ type: "snapshot", data: hub.snapshot });
      const unsub = hub.subscribe((msg) => {
        if (!("id" in msg) || msg.id === id) send(msg);
      });
      // Comment heartbeat keeps proxies (Caddy/Nginx/Cloudflare) from idling the stream out
      const beat = setInterval(() => controller.enqueue(enc.encode(`: hb\n\n`)), 20000);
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
