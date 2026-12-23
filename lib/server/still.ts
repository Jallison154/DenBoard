/**
 * The latest picture from cameras shown as occasional pictures instead of live video. The server
 * can't decode their video itself, so a screen takes the picture and leaves it here for the rest.
 * Only one screen is asked at a time, so a battery doorbell isn't woken more than it needs to be.
 */
const EVERY = 30 * 60_000;
const TRY_FOR = 90_000;

type Still = { body?: Uint8Array<ArrayBuffer>; at: number; askedAt: number };
const g = globalThis as unknown as { __denboardStills?: Map<string, Still> };
const stills = (g.__denboardStills ??= new Map());

export function latestStill(entity: string, mayTake: boolean) {
  const s: Still = stills.get(entity) ?? { at: 0, askedAt: 0 };
  stills.set(entity, s);
  const now = Date.now();
  // If a screen doesn't manage it, ask again later, sooner when there is nothing to show yet
  const take = mayTake && now - s.at > EVERY && now - s.askedAt > (s.body ? TRY_FOR * 4 : TRY_FOR);
  if (take) s.askedAt = now;
  return { body: s.body, at: s.at, take };
}

export function keepStill(entity: string, body: Uint8Array<ArrayBuffer>) {
  stills.set(entity, { body, at: Date.now(), askedAt: 0 });
}
