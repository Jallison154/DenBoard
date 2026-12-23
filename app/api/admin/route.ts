import { saveAdminConfig, toAdminConfig } from "@/lib/server/adminConfig";
import { hasUnsplashKey } from "@/lib/server/background";
import { isDemo, loadConfig } from "@/lib/server/config";
import { getHub } from "@/lib/server/hub";
import type { AdminState } from "@/lib/types";

export const dynamic = "force-dynamic";
const noStore = { "Cache-Control": "no-store" };

export async function GET() {
  const hub = getHub();
  const { calendar, ha, background } = hub.snapshot;
  return Response.json(
    {
      config: toAdminConfig(loadConfig()),
      status: {
        demo: isDemo(),
        events: calendar?.events.length ?? null,
        calendarError: calendar?.error ?? null,
        haToken: !!process.env.HOME_ASSISTANT_TOKEN,
        haConnected: ha.connected,
        unsplashKey: hasUnsplashKey(),
        backgroundTheme: background?.theme ?? null,
        backgroundError: background?.error ?? null
      },
      entities: hub.catalog(),
      cameras: hub.snapshot.config.house.cameras
    } satisfies AdminState,
    { headers: noStore }
  );
}

export async function PUT(req: Request) {
  const body = await req.json().catch(() => null);
  const r = saveAdminConfig(body);
  if ("error" in r) return Response.json({ error: r.error }, { status: r.status });
  await getHub().reloadConfig();
  return Response.json({ ok: true });
}
