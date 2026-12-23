import { getHub } from "@/lib/server/hub";
import { keepStill, latestStill } from "@/lib/server/still";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const MAX = 1_500_000;

/** The latest picture. With ?take, X-Take may ask this screen to take the next one; ?have= skips one it already has. */
export async function GET(req: Request) {
  const q = new URL(req.url).searchParams;
  const entity = q.get("entity") || "";
  if (!getHub().camera(entity)) return new Response("unknown camera", { status: 404 });
  const { body, at, take } = latestStill(entity, q.has("take"));
  const headers = { "Cache-Control": "no-store", "X-At": String(at), "X-Age": String(at ? Date.now() - at : 0), "X-Take": take ? "1" : "" };
  if (!body || q.get("have") === String(at)) return new Response(null, { status: 204, headers });
  return new Response(body, { headers: { ...headers, "Content-Type": "image/jpeg" } });
}

/** A screen hands in a picture it took. */
export async function PUT(req: Request) {
  const entity = new URL(req.url).searchParams.get("entity") || "";
  if (!getHub().camera(entity)) return new Response("unknown camera", { status: 404 });
  if (Number(req.headers.get("content-length") ?? MAX + 1) > MAX) return new Response("too big", { status: 413 });
  const body = new Uint8Array(await req.arrayBuffer());
  if (body.length > MAX || body[0] !== 0xff || body[1] !== 0xd8) return new Response("not a picture", { status: 400 });
  keepStill(entity, body);
  return new Response(null, { status: 204 });
}
