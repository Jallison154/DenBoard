import { getHub } from "./hub";
import { isDemo } from "./config";

/** One picture at a time per camera, shared by every TV showing it, so the camera isn't hammered. */
type Frame = { body: ArrayBuffer; type: string };
const recent = new Map<string, { at: number; frame: Promise<Frame> }>();
const SHARE_MS = 500;

export function cameraFrame(entity: string, small: boolean): Promise<Frame> {
  const key = small ? `${entity} small` : entity;
  const old = recent.get(key);
  if (old && Date.now() - old.at < SHARE_MS) return old.frame;
  const entry = { at: Infinity, frame: load(entity, small) }; // Infinity = still loading, so others join it
  recent.set(key, entry);
  entry.frame.then(
    () => (entry.at = Date.now()),
    () => recent.delete(key)
  );
  return entry.frame;
}

async function load(entity: string, small: boolean): Promise<Frame> {
  if (isDemo()) return demoFrame(getHub().camera(entity)?.name ?? "Camera");
  const base = getHub().haBase();
  const token = process.env.HOME_ASSISTANT_TOKEN;
  if (!base || !token) throw new Error("Home Assistant isn't set up");
  const res = await fetch(`${/^https?:\/\//i.test(base) ? base : `http://${base}`}/api/camera_proxy/${entity}${small ? "?width=960&height=720" : ""}`, {
    headers: { Authorization: `Bearer ${token}` },
    signal: AbortSignal.timeout(12000),
    cache: "no-store"
  });
  const type = res.headers.get("content-type") ?? "";
  if (!res.ok || !type.startsWith("image/")) throw new Error(`camera answered HTTP ${res.status}`);
  return { body: await res.arrayBuffer(), type };
}

function demoFrame(name: string): Frame {
  const x = (Date.now() / 40) % 1400;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1280 720"><rect width="1280" height="720" fill="#39424e"/><path d="M0 430h1280v290H0z" fill="#262c34"/><path d="M500 720l90-290h100l90 290z" fill="#4a525d"/><rect x="${x - 120}" y="470" width="120" height="60" rx="16" fill="#8ab4ff"/><text x="40" y="70" font-family="sans-serif" font-size="34" fill="#fff">Sample: ${name.replace(/[<&]/g, "")}</text></svg>`;
  return { body: new TextEncoder().encode(svg).buffer as ArrayBuffer, type: "image/svg+xml" };
}
