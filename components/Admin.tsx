"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { leavePage } from "./Fade";
import { HOLIDAYS } from "@/lib/holidays";
import { guessBattery } from "@/lib/vehicle";
import { RADAR_ZOOM, radarMiles } from "@/lib/radar";
import type { AdminConfig, AdminState, HouseTileKind, ScreenInfo, ScreenSetup } from "@/lib/types";

const basePath = process.env.NEXT_PUBLIC_BASE_PATH || "";
const COLORS = ["#5B8CFF", "#2DD4BF", "#F472B6", "#FBBF24", "#A78BFA", "#FB923C", "#6FD3A0"];
const KINDS: [HouseTileKind, string][] = [
  ["lock", "Lock"],
  ["door", "Door"],
  ["garage", "Garage"],
  ["window", "Window"],
  ["climate", "Thermostat"],
  ["sensor", "Sensor"],
  ["light", "Light"],
  ["switch", "Switch"]
];

async function call(path: string, method: string, body?: unknown): Promise<{ status: number; data: any }> {
  try {
    const res = await fetch(`${basePath}${path}`, {
      method,
      headers: body ? { "Content-Type": "application/json" } : undefined,
      body: body ? JSON.stringify(body) : undefined
    });
    return { status: res.status, data: await res.json().catch(() => ({ error: "The server sent something unexpected." })) };
  } catch {
    return { status: 0, data: { error: "Can't reach DenBoard. Is the server running?" } };
  }
}

/** Rounded so it reads as the estimate it is: "640 miles" */
function mapSpan(c: AdminConfig) {
  const miles = radarMiles(c.display.radarZoom, c.location.lat);
  const metric = c.location.units === "metric";
  return `${(Math.round((metric ? miles * 1.609 : miles) / 20) * 20).toLocaleString()} ${metric ? "km" : "miles"}`;
}

export function Admin() {
  const [state, setState] = useState<AdminState | null>(null);
  const [error, setError] = useState("");
  const load = useCallback(async () => {
    const { status, data } = await call("/api/admin", "GET");
    if (status === 200) {
      setState(data);
      setError("");
    } else setError(data.error);
  }, []);
  useEffect(() => void load(), [load]);

  return (
    <div className="admin">
      {!state ? (
        <p className="a-load">{error || "Loading…"}</p>
      ) : (
        <Settings state={state} refresh={load} />
      )}
    </div>
  );
}

/** Back to whichever view opened settings; only our own pages are allowed. */
function backPath() {
  const from = new URLSearchParams(window.location.search).get("from") || "/";
  return `${basePath}${["/", "/landscape", "/hotel", "/nest"].includes(from) ? from : "/"}`;
}

const VIEWS: [NonNullable<ScreenSetup["view"]>, string][] = [
  ["portrait", "Portrait"],
  ["landscape", "Landscape"],
  ["hotel", "Hotel"],
  ["nest", "Small screen"]
];
const GUEST: [ScreenSetup["guest"], string][] = [
  ["auto", "Follow Home Assistant"],
  ["on", "Always on"],
  ["off", "Always off"]
];

/** Every open dashboard, live. Changes here happen at once, without Save. */
function ScreenList({ cameras }: { cameras: AdminState["cameras"] }) {
  const [screens, setScreens] = useState<ScreenInfo[] | null>(null);
  const [error, setError] = useState("");
  const load = useCallback(async () => {
    const { status, data } = await call("/api/admin/screens", "GET");
    if (status === 200) setScreens(data);
  }, []);
  useEffect(() => {
    void load();
    const t = setInterval(load, 4000);
    return () => clearInterval(t);
  }, [load]);
  const send = async (id: string, patch: object) => {
    const { status, data } = await call("/api/admin/screens", "PUT", { id, ...patch });
    if (status === 200) setScreens(data);
    setError(status === 200 ? "" : data.error);
  };

  const here = useThisScreen();
  const on = screens?.filter((s) => s.online) ?? [];
  const off = screens?.filter((s) => !s.online) ?? [];
  const card = (s: ScreenInfo) => <ScreenCard key={s.id} screen={s} here={s.id === here} cameras={cameras} send={(patch) => send(s.id, patch)} />;

  return (
    <>
      <Group title={on.length ? `Connected now (${on.length})` : "Connected now"} status="Changes here are instant">
        {error && <p className="a-error">{error}</p>}
        {screens && !on.length && <p className="a-hint">No screens are open. Open the dashboard on a TV and it appears here.</p>}
        {on.map(card)}
      </Group>
      {off.length > 0 && (
        <Group title="Not connected" status="Changes apply when they come back">
          {off.map(card)}
        </Group>
      )}
    </>
  );
}

/** The id this browser uses when it shows the dashboard, to point it out in the list. */
function useThisScreen() {
  const [id, setId] = useState("");
  useEffect(() => {
    try {
      setId(localStorage.getItem("denboard-screen") ?? "");
    } catch {
      /* storage blocked: nothing to point out */
    }
  }, []);
  return id;
}

function ScreenCard({ screen: s, here, cameras, send }: { screen: ScreenInfo; here: boolean; cameras: AdminState["cameras"]; send: (patch: object) => void }) {
  const view = s.view ?? s.address;
  const showing = VIEWS.find(([v]) => v === view)?.[1];
  const [w, h] = s.size.split("x").map(Number);
  const about = [showing && (s.online ? `Showing ${showing}` : `Set to ${showing}`), w && h && `${w} \u00d7 ${h}`, here && "This browser"].filter(Boolean).join(" \u00b7 ");
  return (
    <div className="a-item a-screen">
      <div className="a-row">
        <span className={`a-shape ${s.online ? "on" : ""} ${(w && h ? h > w : view === "portrait") ? "tall" : ""}`} aria-hidden />
        <div className="grow">
          <ScreenName screen={s} save={(name) => send({ name })} />
          {about && <p className="a-hint">{about}</p>}
        </div>
        {s.online ? (
          <button type="button" className="a-pill" onClick={() => send({ identify: true })}>
            Which one?
          </button>
        ) : (
          <Remove what={s.name || "screen"} onClick={() => send({ forget: true })} />
        )}
      </div>
      <Choice label="View" options={VIEWS} value={view} set={(v) => send({ view: v })} />
      <Choice label="Guest mode" options={GUEST} value={s.guest} set={(guest) => send({ guest })} />
      {cameras.length > 0 && (
        <>
          {s.online && (
            <div className="a-field">
              <span>Show a camera now</span>
              <div className="a-chips">
                {cameras.map((x) => (
                  <button key={x.entity} type="button" onClick={() => send({ camera: x.entity })}>
                    {x.name}
                  </button>
                ))}
                <button type="button" className="plain" onClick={() => send({ camera: null })}>
                  Hide camera
                </button>
              </div>
            </div>
          )}
          <Check label="Let cameras pop up by themselves" on={s.popups} set={(v) => send({ popups: v })} />
        </>
      )}
    </div>
  );
}

/** A few choices side by side, so the current one shows and changing it is one click. */
function Choice<T extends string>({ label, options, value, set }: { label: string; options: [T, string][]; value: T | null; set: (v: T) => void }) {
  return (
    <div className="a-field" role="group" aria-label={label}>
      <span>{label}</span>
      <div className="a-chips">
        {options.map(([v, name]) => (
          <button key={v} type="button" aria-pressed={v === value} onClick={() => v !== value && set(v)}>
            {name}
          </button>
        ))}
      </div>
    </div>
  );
}

function ScreenName({ screen, save }: { screen: ScreenInfo; save: (name: string) => void }) {
  const [name, setName] = useState(screen.name);
  useEffect(() => setName(screen.name), [screen.name]);
  const done = () => name.trim() !== screen.name && save(name);
  return (
    <input
      aria-label="Screen name"
      maxLength={40}
      placeholder="Name this screen"
      value={name}
      onChange={(e) => setName(e.target.value)}
      onBlur={done}
      onKeyDown={(e) => {
        if (e.key !== "Enter") return;
        e.preventDefault();
        done();
      }}
    />
  );
}

function Settings({ state, refresh }: { state: AdminState; refresh: () => Promise<void> }) {
  const [c, setC] = useState<AdminConfig>(state.config);
  const [tab, pick] = useTab();
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);
  const zones = useRef<string[]>([]);
  if (!zones.current.length) zones.current = Intl.supportedValuesOf?.("timeZone") ?? [];

  useEffect(() => setC(state.config), [state.config]);
  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  const edit = (patch: Partial<AdminConfig>) => {
    setC((x) => ({ ...x, ...patch }));
    setDirty(true);
    setNote(null);
  };
  const loc = (p: Partial<AdminConfig["location"]>) => edit({ location: { ...c.location, ...p } });
  const ha = (p: Partial<AdminConfig["homeAssistant"]>) => edit({ homeAssistant: { ...c.homeAssistant, ...p } });
  const disp = (p: Partial<AdminConfig["display"]>) => edit({ display: { ...c.display, ...p } });
  const wifi = (p: Partial<AdminConfig["wifi"]>) => edit({ wifi: { ...c.wifi, ...p } });
  const back = (p: Partial<AdminConfig["background"]>) => edit({ background: { ...c.background, ...p } });
  const at = <T,>(list: T[], i: number, p: Partial<T>) => list.map((x, j) => (j === i ? { ...x, ...p } : x));
  const without = <T,>(list: T[], i: number) => list.filter((_, j) => j !== i);

  const save = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    // A blank or wrong field may be on another tab: go there first, then point at it
    const wrong = e.currentTarget.querySelector<HTMLInputElement>("input:invalid, select:invalid");
    if (wrong) {
      const id = wrong.closest<HTMLElement>("[data-tab]")?.dataset.tab as TabId | undefined;
      if (id) pick(id);
      requestAnimationFrame(() => requestAnimationFrame(() => wrong.reportValidity()));
      return;
    }
    setSaving(true);
    const { status, data } = await call("/api/admin", "PUT", c);
    if (status === 200) {
      setDirty(false);
      await refresh();
      setNote({ ok: true, text: "Saved. Every screen is updating." });
    } else {
      setNote({ ok: false, text: data.error });
    }
    setSaving(false);
  };

  const s = state.status;
  const nd = c.display.nightDim;
  const bg = c.background;
  const guestCams = c.homeAssistant.cameras.some((x) => x.guestVisible);
  const knownName = (id: string) => state.entities.find((e) => e.id === id)?.name;
  const haStatus = s.demo ? "Demo data" : !c.homeAssistant.url ? "Not set up" : !s.haToken ? "Token missing" : s.haConnected ? "Connected" : "Not connected";

  // Tabs that need a look get a dot
  const trouble: Partial<Record<TabId, boolean>> = {
    calendars: !!s.calendarError,
    display: bg.enabled && (!s.unsplashKey || !!s.backgroundError) && !s.demo,
    house: !s.demo && !!c.homeAssistant.url && !s.haConnected
  };

  return (
    <form className="a-form" onSubmit={save} noValidate>
      <header className="a-head">
        <h1>Settings</h1>
        <a
          href={backPath()}
          onClick={(e) => {
            if (dirty || e.metaKey || e.ctrlKey || e.shiftKey) return;
            e.preventDefault();
            leavePage(() => window.location.assign(backPath()));
          }}
        >Back to the dashboard</a>
      </header>
      {s.demo && <p className="a-hint">This server is in demo mode. Without calendars or devices of your own, the screens show samples.</p>}
      <Tabs tab={tab} pick={pick} trouble={trouble} />

      <Panel id="screens" tab={tab}>
      <ScreenList cameras={state.cameras} />
      </Panel>
      <Panel id="calendars" tab={tab}>
      <Group title="Calendars" status={s.calendarError ? undefined : s.events != null ? `${s.events} events loaded` : undefined}>
        {s.calendarError && <p className="a-error">A calendar didn&apos;t load. {s.calendarError}</p>}
        {c.calendars.map((x, i) => (
          <div className="a-item" key={x.id}>
            <div className="a-row">
              <input type="color" aria-label="Color" value={x.color} onChange={(e) => edit({ calendars: at(c.calendars, i, { color: e.target.value }) })} />
              <input className="grow" aria-label="Calendar name" placeholder="Name" required value={x.name} onChange={(e) => edit({ calendars: at(c.calendars, i, { name: e.target.value }) })} />
              <Remove what={x.name || "calendar"} onClick={() => edit({ calendars: without(c.calendars, i) })} />
            </div>
            <input
              aria-label="Calendar link"
              autoComplete="off"
              spellCheck={false}
              required={!x.hasUrl}
              placeholder={x.hasUrl ? "Link saved. Paste a new one to replace it" : "Paste the private iCal (.ics) link"}
              value={x.url}
              onChange={(e) => edit({ calendars: at(c.calendars, i, { url: e.target.value }) })}
            />
            <div className="a-row">
              <Check label="Show on screens" on={x.enabled} set={(v) => edit({ calendars: at(c.calendars, i, { enabled: v }) })} />
            </div>
          </div>
        ))}
        {!c.calendars.length && <p className="a-hint">No calendars yet. In Google Calendar, open the calendar&apos;s settings and copy &quot;Secret address in iCal format&quot;.</p>}
        <Add
          label="Add a calendar"
          onClick={() =>
            edit({
              calendars: [
                ...c.calendars,
                { id: `cal-${Date.now().toString(36)}`, name: "", color: COLORS.find((k) => !c.calendars.some((x) => x.color.toUpperCase() === k)) ?? COLORS[0], url: "", hasUrl: false, enabled: true, guestVisible: false }
              ]
            })
          }
        />
        <Field label="Week starts on">
          <select value={c.weekStartsOn} onChange={(e) => edit({ weekStartsOn: Number(e.target.value) as 0 | 1 })}>
            <option value={0}>Sunday</option>
            <option value={1}>Monday</option>
          </select>
        </Field>
      </Group>
      </Panel>
      <Panel id="display" tab={tab}>
      <Group title="Clock and night">
        <Check label="24-hour clock" on={c.display.clock24h} set={(v) => disp({ clock24h: v })} />
        <Check label="Dim at night" on={!!nd} set={(v) => disp({ nightDim: v ? { start: "22:30", end: "06:00", level: 0.45 } : null })} />
        {nd && (
          <div className="a-cols">
            <Field label="From">
              <input type="time" required value={nd.start} onChange={(e) => disp({ nightDim: { ...nd, start: e.target.value } })} />
            </Field>
            <Field label="Until">
              <input type="time" required value={nd.end} onChange={(e) => disp({ nightDim: { ...nd, end: e.target.value } })} />
            </Field>
            <Field label={`Night brightness: ${Math.round(nd.level * 100)}%`}>
              <input type="range" min={0.15} max={1} step={0.05} value={nd.level} onChange={(e) => disp({ nightDim: { ...nd, level: Number(e.target.value) } })} />
            </Field>
          </div>
        )}
      </Group>
      <Group title="Background photos" status={!bg.enabled ? "Off" : !s.unsplashKey ? "Key missing" : s.backgroundTheme ? `Showing: ${s.backgroundTheme}` : undefined}>
        {!s.unsplashKey && <p className="a-hint">Add UNSPLASH_ACCESS_KEY to the server&apos;s environment variables (in Portainer, the stack&apos;s Environment variables), then redeploy. It&apos;s free at unsplash.com/developers, and V1&apos;s key works too.</p>}
        {s.backgroundError && <p className="a-error">{s.backgroundError}</p>}
        <Check label="Show photos from Unsplash" on={bg.enabled} set={(v) => back({ enabled: v })} />
        {bg.enabled && (
          <>
            <Words value={bg.keywords} set={(v) => back({ keywords: v })} />
            <Check label="Match the light outside" on={bg.followSun} set={(v) => back({ followSun: v })} />
            <div className="a-cols">
              <Field label="Minutes per photo">
                <Num value={bg.minutes} min={5} max={1440} set={(v) => back({ minutes: v })} />
              </Field>
              <Field label={`Photo brightness: ${Math.round(bg.brightness * 100)}%`}>
                <input type="range" min={0.2} max={0.8} step={0.05} value={bg.brightness} onChange={(e) => back({ brightness: Number(e.target.value) })} />
              </Field>
            </div>
            <Check label="Use holiday photos in season" on={bg.holidays} set={(v) => back({ holidays: v })} />
            {bg.holidays && (
              <div className="a-chips" role="group" aria-label="Holidays to celebrate">
                {HOLIDAYS.map((h) => {
                  const on = !bg.skipHolidays.includes(h.id);
                  return (
                    <button key={h.id} type="button" aria-pressed={on} onClick={() => back({ skipHolidays: on ? [...bg.skipHolidays, h.id] : bg.skipHolidays.filter((x) => x !== h.id) })}>
                      {h.name}
                    </button>
                  );
                })}
              </div>
            )}
          </>
        )}
      </Group>
      <Group title="Jokes and facts">
        <div className="a-row">
          <Check label="Dad jokes" on={c.display.fun.jokes} set={(v) => disp({ fun: { ...c.display.fun, jokes: v } })} />
          <Check label="Fun facts" on={c.display.fun.facts} set={(v) => disp({ fun: { ...c.display.fun, facts: v } })} />
          <Check label="On this day" on={c.display.fun.history} set={(v) => disp({ fun: { ...c.display.fun, history: v } })} />
        </div>
        <Field label="Minutes before the next one">
          <Num value={Math.max(1, Math.round(c.display.funRotateSeconds / 60))} min={1} max={60} set={(v) => disp({ funRotateSeconds: v * 60 })} />
        </Field>
      </Group>
      </Panel>
      <Panel id="weather" tab={tab}>
      <Group title="Location">
        <div className="a-cols">
          <Field label="Name">
            <input required value={c.location.name} onChange={(e) => loc({ name: e.target.value })} />
          </Field>
          <Field label="Latitude">
            <Num value={c.location.lat} min={-85} max={85} set={(v) => loc({ lat: v })} />
          </Field>
          <Field label="Longitude">
            <Num value={c.location.lon} min={-180} max={180} set={(v) => loc({ lon: v })} />
          </Field>
          <Field label="Time zone">
            <input required list="zones" value={c.location.timezone} onChange={(e) => loc({ timezone: e.target.value })} />
          </Field>
          <Field label="Temperature">
            <select value={c.location.units} onChange={(e) => loc({ units: e.target.value as "imperial" | "metric" })}>
              <option value="imperial">Fahrenheit</option>
              <option value="metric">Celsius</option>
            </select>
          </Field>
        </div>
        <datalist id="zones">
          {zones.current.map((z) => (
            <option key={z} value={z} />
          ))}
        </datalist>
      </Group>
      <Group title="Weather">
        <Check label="Weather animations" on={c.display.weatherMotion} set={(v) => disp({ weatherMotion: v })} />
        <Field label={`Radar map: about ${mapSpan(c)} across`}>
          <input type="range" aria-label="Radar map zoom, from wide to close" min={RADAR_ZOOM.min} max={RADAR_ZOOM.max} step={1} value={c.display.radarZoom} onChange={(e) => disp({ radarZoom: Number(e.target.value) })} />
        </Field>
      </Group>
      </Panel>
      <Panel id="house" tab={tab}>
      <Group title="Home Assistant" status={haStatus}>
        {!s.haToken && !s.demo && <p className="a-hint">Add HOME_ASSISTANT_TOKEN to the server&apos;s environment variables (in Portainer, the stack&apos;s Environment variables), then redeploy. The token is never shown here.</p>}
        <p className="a-hint">{c.homeAssistant.url ? `Address: ${c.homeAssistant.url}` : "Add HOME_ASSISTANT_URL to the server's environment variables, then redeploy."}</p>
      </Group>
      <Group title="People and vehicles">
        {c.homeAssistant.people.map((p, i) => (
          <div className="a-item" key={i}>
            <div className="a-row">
              <Entity required value={p.entity} set={(v) => ha({ people: at(c.homeAssistant.people, i, { entity: v, name: p.name || knownName(v) || "", vehicle: !!v && !v.startsWith("person."), battery: knownName(guessBattery(v)) ? guessBattery(v) : "" }) })} />
              <input className="grow" aria-label="Name" placeholder="Name" required value={p.name} onChange={(e) => ha({ people: at(c.homeAssistant.people, i, { name: e.target.value }) })} />
              <label className="a-check">
                <input type="checkbox" checked={p.vehicle} onChange={(e) => ha({ people: at(c.homeAssistant.people, i, { vehicle: e.target.checked }) })} />
                Vehicle
              </label>
              <Remove what={p.name || "person"} onClick={() => ha({ people: without(c.homeAssistant.people, i) })} />
            </div>
            {p.vehicle && <Entity value={p.battery} set={(v) => ha({ people: at(c.homeAssistant.people, i, { battery: v }) })} placeholder="Battery sensor, if it's electric" label="Battery sensor" />}
          </div>
        ))}
        <Add label="Add a person or vehicle" onClick={() => ha({ people: [...c.homeAssistant.people, { entity: "", name: "", vehicle: false, battery: "" }] })} />
      </Group>
      <Group title="Doors, locks and sensors">
        {c.homeAssistant.tiles.map((t, i) => (
          <div className="a-item" key={i}>
            <div className="a-row">
              <Entity required value={t.entity} set={(v) => ha({ tiles: at(c.homeAssistant.tiles, i, { entity: v, name: t.name || knownName(v) || "" }) })} />
              <input className="grow" aria-label="Name" placeholder="Name" required value={t.name} onChange={(e) => ha({ tiles: at(c.homeAssistant.tiles, i, { name: e.target.value }) })} />
              <Remove what={t.name || "device"} onClick={() => ha({ tiles: without(c.homeAssistant.tiles, i) })} />
            </div>
            <div className="a-row">
              <select aria-label="Type" value={t.kind} onChange={(e) => ha({ tiles: at(c.homeAssistant.tiles, i, { kind: e.target.value as HouseTileKind }) })}>
                {KINDS.map(([k, name]) => (
                  <option key={k} value={k}>
                    {name}
                  </option>
                ))}
              </select>
              {["lock", "door", "garage", "window"].includes(t.kind) && (
                <label className="a-inline">
                  Alert after
                  <Num value={t.alertAfterMinutes} min={0} max={1440} set={(v) => ha({ tiles: at(c.homeAssistant.tiles, i, { alertAfterMinutes: v }) })} />
                  min open
                </label>
              )}
            </div>
          </div>
        ))}
        <Add label="Add a device" onClick={() => ha({ tiles: [...c.homeAssistant.tiles, { entity: "", name: "", kind: "door", alertAfterMinutes: 10, guestVisible: false }] })} />
      </Group>
      <Group title="Media players to hide from Now Playing">
        {c.homeAssistant.hideMediaPlayers.map((m, i) => (
          <div className="a-row a-item" key={i}>
            <Entity required value={m} set={(v) => ha({ hideMediaPlayers: c.homeAssistant.hideMediaPlayers.map((x, j) => (j === i ? v : x)) })} />
            <Remove what={m || "player"} onClick={() => ha({ hideMediaPlayers: without(c.homeAssistant.hideMediaPlayers, i) })} />
          </div>
        ))}
        <Add label="Hide a player" onClick={() => ha({ hideMediaPlayers: [...c.homeAssistant.hideMediaPlayers, ""] })} />
      </Group>
      </Panel>
      <Panel id="cameras" tab={tab}>
      <Group title="Cameras">
        <p className="a-hint">Pick cameras that are already in Home Assistant. Up to four show along the bottom of the portrait view and down the right side of the landscape view. Add a motion sensor or doorbell button to make one pop up large on every screen.</p>
        {c.homeAssistant.cameras.map((x, i) => (
          <div className="a-item" key={i}>
            <div className="a-row">
              <Entity required value={x.entity} set={(v) => ha({ cameras: at(c.homeAssistant.cameras, i, { entity: v, name: x.name || knownName(v) || "" }) })} list="cameras" placeholder="Search cameras" />
              <input className="grow" aria-label="Name" placeholder="Name" required value={x.name} onChange={(e) => ha({ cameras: at(c.homeAssistant.cameras, i, { name: e.target.value }) })} />
              <Remove what={x.name || "camera"} onClick={() => ha({ cameras: without(c.homeAssistant.cameras, i) })} />
            </div>
            <div className="a-row">
              <Entity value={x.trigger} set={(v) => ha({ cameras: at(c.homeAssistant.cameras, i, { trigger: v }) })} placeholder="Motion sensor (optional)" />
              <Entity value={x.ring} set={(v) => ha({ cameras: at(c.homeAssistant.cameras, i, { ring: v }) })} placeholder="Doorbell button (optional)" />
            </div>
            <Check label="Picture every half hour, live only when shown large (saves battery)" on={x.still} set={(v) => ha({ cameras: at(c.homeAssistant.cameras, i, { still: v }) })} />
          </div>
        ))}
        <Add label="Add a camera" onClick={() => ha({ cameras: [...c.homeAssistant.cameras, { entity: "", name: "", trigger: "", ring: "", still: false, guestVisible: false }] })} />
        {c.homeAssistant.cameras.some((x) => x.trigger || x.ring) && (
          <div className="a-cols">
            <Field label="Seconds on screen after motion">
              <Num value={c.homeAssistant.cameraSeconds} min={5} max={600} set={(v) => ha({ cameraSeconds: v })} />
            </Field>
            <Field label="Seconds on screen after a ring">
              <Num value={c.homeAssistant.ringSeconds} min={5} max={600} set={(v) => ha({ ringSeconds: v })} />
            </Field>
          </div>
        )}
      </Group>
      </Panel>
      <Panel id="guests" tab={tab}>
      <Group title="Guest mode">
        <Field label="Switch that turns on guest mode">
          <Entity value={c.homeAssistant.guestModeEntity} set={(v) => ha({ guestModeEntity: v })} />
        </Field>
        <Field label="Welcome message in guest mode">
          <input required maxLength={120} value={c.display.guestWelcome} onChange={(e) => disp({ guestWelcome: e.target.value })} />
        </Field>
      </Group>
      <Group title="Guest Wi-Fi">
        <p className="a-hint">Guest screens show a small code that phones scan to join. Anyone who can see the screen can join, so a separate guest network is best.</p>
        <Check label="Show the Wi-Fi code" on={c.wifi.show} set={(v) => wifi({ show: v })} />
        {c.wifi.show && (
          <>
            <div className="a-cols">
              <Field label="Network name, exactly as it appears">
                <input value={c.wifi.name} autoComplete="off" autoCapitalize="off" spellCheck={false} onChange={(e) => wifi({ name: e.target.value })} />
              </Field>
              {!c.wifi.open && (
                <Field label="Password">
                  <input type="password" autoComplete="new-password" maxLength={64} placeholder={c.wifi.hasPassword ? "Saved. Type to replace it" : ""} value={c.wifi.password} onChange={(e) => wifi({ password: e.target.value })} />
                </Field>
              )}
            </div>
            {c.wifi.name && !c.wifi.open && !c.wifi.hasPassword && !c.wifi.password && <p className="a-hint">Add the password and the code appears on guest screens.</p>}
            <Check label="This network has no password" on={c.wifi.open} set={(v) => wifi({ open: v })} />
          </>
        )}
      </Group>
      <Group title="What guests can see">
        <p className="a-hint">Guests always see the time, weather and jokes. Everything here stays private until you turn it on.</p>
        {c.homeAssistant.cameras.length > 0 && <h3>Cameras</h3>}
        {c.homeAssistant.cameras.length > 1 && (
          <Check label="Show cameras to guests" on={guestCams} set={(v) => ha({ cameras: c.homeAssistant.cameras.map((x) => ({ ...x, guestVisible: v })) })} />
        )}
        {(guestCams || c.homeAssistant.cameras.length === 1) && c.homeAssistant.cameras.map((x, i) => (
          <Check key={i} label={x.name || x.entity} on={x.guestVisible} set={(v) => ha({ cameras: at(c.homeAssistant.cameras, i, { guestVisible: v }) })} />
        ))}
        {c.calendars.length > 0 && <h3>Today&apos;s events from</h3>}
        {c.calendars.map((x, i) => (
          <Check key={x.id} label={x.name || "Unnamed calendar"} on={x.guestVisible} set={(v) => edit({ calendars: at(c.calendars, i, { guestVisible: v }) })} />
        ))}
        {c.homeAssistant.tiles.some((t) => t.kind === "climate") && <h3>Inside temperature from</h3>}
        {c.homeAssistant.tiles.map((t, i) => t.kind === "climate" && <Check key={i} label={t.name || t.entity} on={t.guestVisible} set={(v) => ha({ tiles: at(c.homeAssistant.tiles, i, { guestVisible: v }) })} />)}
      </Group>
      </Panel>

        <datalist id="cameras">
          {state.entities
            .filter((e) => e.id.startsWith("camera."))
            .map((e) => (
              <option key={e.id} value={e.id}>
                {e.name}
              </option>
            ))}
        </datalist>
        <datalist id="entities">
          {state.entities.map((e) => (
            <option key={e.id} value={e.id}>
              {e.name}
            </option>
          ))}
        </datalist>

      <div className="a-save">
        <span role="status" className={note ? (note.ok ? "ok" : "bad") : ""}>
          {note?.text ?? (dirty ? "You have unsaved changes." : "")}
        </span>
        <button className="a-primary" disabled={!dirty || saving}>
          {saving ? "Saving…" : "Save"}
        </button>
      </div>
    </form>
  );
}

/* ───── Tabs ───── */

const TABS = [
  ["screens", "Screens"],
  ["calendars", "Calendars"],
  ["display", "Display"],
  ["weather", "Weather"],
  ["house", "House"],
  ["cameras", "Cameras"],
  ["guests", "Guests"]
] as const;
type TabId = (typeof TABS)[number][0];

/** The open tab lives in the address (/admin#cameras), so a reload or bookmark returns to it. */
function useTab(): [TabId, (id: TabId) => void] {
  const read = () => TABS.find(([id]) => id === window.location.hash.slice(1))?.[0] ?? "screens";
  const [tab, setTab] = useState<TabId>(read);
  useEffect(() => {
    const f = () => setTab(read());
    window.addEventListener("hashchange", f);
    return () => window.removeEventListener("hashchange", f);
  }, []);
  const pick = (id: TabId) => {
    window.history.replaceState(null, "", `#${id}`);
    setTab(id);
  };
  return [tab, pick];
}

function Tabs({ tab, pick, trouble }: { tab: TabId; pick: (id: TabId) => void; trouble: Partial<Record<TabId, boolean>> }) {
  const bar = useRef<HTMLDivElement>(null);
  // On a phone the row scrolls sideways, so keep the open tab in sight
  useEffect(() => {
    const el = bar.current;
    const on = el?.querySelector<HTMLElement>('[aria-selected="true"]');
    if (el && on) el.scrollLeft = on.offsetLeft - (el.clientWidth - on.offsetWidth) / 2;
  }, [tab]);
  const keys = (e: React.KeyboardEvent) => {
    const step = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0;
    if (!step) return;
    e.preventDefault();
    const next = TABS[(TABS.findIndex(([id]) => id === tab) + step + TABS.length) % TABS.length][0];
    pick(next);
    document.getElementById(`tab-${next}`)?.focus();
  };
  return (
    <div className="a-tabs" role="tablist" aria-label="Settings" ref={bar} onKeyDown={keys}>
      {TABS.map(([id, name]) => (
        <button key={id} id={`tab-${id}`} type="button" role="tab" aria-selected={tab === id} aria-controls={`panel-${id}`} tabIndex={tab === id ? 0 : -1} onClick={() => pick(id)}>
          {name}
          {trouble[id] && <i title="Needs attention" aria-label="needs attention" role="img" />}
        </button>
      ))}
    </div>
  );
}

/** Closed tabs stay in the page, so half-typed fields survive switching. */
function Panel({ id, tab, children }: { id: TabId; tab: TabId; children: React.ReactNode }) {
  return (
    <div id={`panel-${id}`} data-tab={id} role="tabpanel" aria-labelledby={`tab-${id}`} hidden={tab !== id}>
      {children}
    </div>
  );
}

/* ───── Small pieces ───── */

function Group({ title, status, children }: { title: string; status?: string; children: React.ReactNode }) {
  return (
    <section className="a-group">
      <h2>
        {title}
        {status && <span>{status}</span>}
      </h2>
      {children}
    </section>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="a-field">
      <span>{label}</span>
      {children}
    </label>
  );
}

function Check({ label, on, set }: { label: string; on: boolean; set: (v: boolean) => void }) {
  return (
    <label className="a-check">
      <input type="checkbox" role="switch" checked={on} onChange={(e) => set(e.target.checked)} />
      {label}
    </label>
  );
}

/** Number box that lets you clear it or type "-" without jumping to 0. */
function Num({ value, min, max, set }: { value: number; min: number; max: number; set: (v: number) => void }) {
  const [raw, setRaw] = useState(String(value));
  useEffect(() => setRaw((r) => (r !== "" && Number(r) === value ? r : String(value))), [value]);
  return (
    <input
      type="number"
      step="any"
      required
      min={min}
      max={max}
      value={raw}
      onChange={(e) => {
        setRaw(e.target.value);
        if (e.target.value !== "" && Number.isFinite(Number(e.target.value))) set(Number(e.target.value));
      }}
    />
  );
}

/** Comma-separated list that keeps what you type, spaces and all, until you leave it. */
function Words({ value, set }: { value: string[]; set: (v: string[]) => void }) {
  const [raw, setRaw] = useState(value.join(", "));
  return (
    <Field label="Keywords when it isn't a holiday, separated by commas">
      <input
        required
        placeholder="mountains, lakes, forest"
        value={raw}
        onChange={(e) => {
          setRaw(e.target.value);
          set(e.target.value.split(",").map((w) => w.trim()).filter(Boolean));
        }}
      />
    </Field>
  );
}

function Entity({ value, set, required, list = "entities", placeholder = "Search devices", label = "Home Assistant entity" }: { value: string; set: (v: string) => void; required?: boolean; list?: string; placeholder?: string; label?: string }) {
  return <input className="grow" aria-label={label} list={list} placeholder={placeholder} autoComplete="off" spellCheck={false} autoCapitalize="none" required={required} value={value} onChange={(e) => set(e.target.value.trim())} />;
}

function Add({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <button type="button" className="a-add" onClick={onClick}>
      + {label}
    </button>
  );
}

function Remove({ what, onClick }: { what: string; onClick: () => void }) {
  return (
    <button type="button" className="a-remove" aria-label={`Remove ${what}`} title="Remove" onClick={onClick}>
      ×
    </button>
  );
}
