import { cameraFrame } from "@/lib/server/camera";
import { getHub } from "@/lib/server/hub";
import { latestStill } from "@/lib/server/still";

export const dynamic = "force-dynamic";

/** The latest picture from a camera chosen in settings. Any other camera is refused. */
export async function GET(req: Request) {
  const q = new URL(req.url).searchParams;
  const entity = q.get("entity") || "";
  if (!getHub().camera(entity)) return new Response("unknown camera", { status: 404 });
  try {
    const { body, type } = await cameraFrame(entity, q.has("small"));
    return new Response(body, { headers: { "Content-Type": type, "Cache-Control": "no-store" } });
  } catch (err) {
    // Another screen may be sharing what it sees
    const { body, at } = latestStill(entity, false);
    if (body && Date.now() - at < 60_000) return new Response(body, { headers: { "Content-Type": "image/jpeg", "Cache-Control": "no-store" } });
    console.warn(`[denboard] ${entity}:`, String(err));
    return new Response("camera unavailable", { status: 502 });
  }
}
