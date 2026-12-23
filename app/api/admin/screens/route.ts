import { getHub } from "@/lib/server/hub";
import { isScreenId } from "@/lib/server/screens";

export const dynamic = "force-dynamic";

export async function GET() {
  return Response.json(getHub().screens.list(), { headers: { "Cache-Control": "no-store" } });
}

/** Change one screen now: { id, name?, view?, guest?, popups? }, { id, camera: entity or null }, { id, identify: true } or { id, forget: true }. */
export async function PUT(req: Request) {
  const body = await req.json().catch(() => null);
  if (!isScreenId(body?.id)) return Response.json({ error: "Unknown screen." }, { status: 400 });
  const { id, name, view, guest, popups, camera, identify, forget } = body;
  const hub = getHub();
  if (identify) hub.identifyScreen(id);
  else if (camera !== undefined) {
    if (!hub.showCamera(id, camera)) return Response.json({ error: "Save that camera first." }, { status: 400 });
  }
  else {
    try {
      if (forget) hub.forgetScreen(id);
      else hub.setScreen(id, { ...(name !== undefined && { name }), ...(view !== undefined && { view }), ...(guest !== undefined && { guest }), ...(popups !== undefined && { popups }) });
    } catch (err) {
      console.error("[denboard] could not save screens:", String(err));
      return Response.json({ error: "Couldn't save. Check that the data folder is writable." }, { status: 500 });
    }
  }
  return Response.json(hub.screens.list());
}
