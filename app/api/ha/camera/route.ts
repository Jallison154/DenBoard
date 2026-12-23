import { cameraFrame } from "@/lib/server/camera";
import { getHub } from "@/lib/server/hub";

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
    console.warn(`[denboard] ${entity}:`, String(err));
    return new Response("camera unavailable", { status: 502 });
  }
}
