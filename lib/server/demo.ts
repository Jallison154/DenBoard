import { DateTime } from "luxon";
import type { CalEvent, CalendarSlice, HaEntity } from "../types";
import type { DenBoardConfig } from "./config";

/** Sample data for DENBOARD_DEMO=1 — lets you design/preview without real calendars or HA. */

const CALS = [
  { id: "family", name: "Family", color: "#5B8CFF" },
  { id: "alex", name: "Alex", color: "#2DD4BF" },
  { id: "jamie", name: "Jamie", color: "#F472B6" },
  { id: "kids", name: "Kids", color: "#FBBF24" },
  { id: "bills", name: "Bills", color: "#A78BFA" }
];

export function demoCalendar(config: DenBoardConfig): CalendarSlice {
  const tz = config.location.timezone;
  const today = DateTime.now().setZone(tz).startOf("day");
  const ev: CalEvent[] = [];
  let n = 0;
  const timed = (dayOffset: number, h: number, m: number, mins: number, title: string, cal: string, location?: string) => {
    const s = today.plus({ days: dayOffset, hours: h, minutes: m });
    const c = CALS.find((x) => x.id === cal)!;
    ev.push({ id: `demo${n++}`, title, start: s.toISO()!, end: s.plus({ minutes: mins }).toISO()!, allDay: false, calendar: cal, color: c.color, location });
  };
  const allDay = (dayOffset: number, days: number, title: string, cal: string) => {
    const s = today.plus({ days: dayOffset });
    const c = CALS.find((x) => x.id === cal)!;
    ev.push({ id: `demo${n++}`, title, start: s.toISODate()!, end: s.plus({ days }).toISODate()!, allDay: true, calendar: cal, color: c.color });
  };

  allDay(0, 1, "Trash day", "family");
  timed(0, 7, 30, 30, "School drop-off", "kids");
  timed(0, 8, 30, 60, "Call with the contractor", "alex");
  timed(0, 12, 0, 60, "Lunch with Sam", "jamie", "Main St Café");
  timed(0, 16, 0, 45, "Piano lesson", "kids");
  timed(0, 18, 0, 90, "Family dinner", "family");
  timed(0, 19, 30, 60, "Budget meeting", "family");
  timed(0, 21, 0, 60, "Movie night", "family");
  allDay(1, 1, "Grandpa's birthday", "family");
  timed(1, 9, 0, 120, "Load in for the spring concert", "alex");
  timed(1, 16, 0, 45, "Piano lesson", "kids");
  timed(2, 18, 15, 60, "Parent–teacher conferences", "kids");
  allDay(3, 1, "Aunt Carol's birthday", "family");
  allDay(4, 1, "Water bill due", "bills");
  timed(5, 17, 15, 120, "Volunteer night with two crews", "alex");
  timed(6, 8, 0, 240, "Community event", "alex");
  timed(6, 20, 0, 60, "Event pack-up", "alex");
  timed(7, 15, 0, 60, "Dentist appointment", "kids");
  allDay(8, 1, "Trash day", "family");
  allDay(8, 1, "Electric bill due", "bills");
  timed(8, 16, 0, 45, "Piano lesson", "kids");
  timed(9, 16, 0, 90, "Projection setup", "alex");
  timed(9, 20, 0, 60, "Budget meeting", "family");
  allDay(11, 4, "Trade show", "alex");
  allDay(11, 1, "Mortgage payment", "bills");
  allDay(15, 1, "Trash day", "family");
  allDay(16, 1, "Car insurance auto pay", "bills");
  allDay(17, 8, "California trip", "family");
  allDay(22, 3, "No school", "kids");
  timed(22, 16, 0, 45, "Piano lesson", "kids");
  allDay(23, 1, "Thanksgiving", "family");
  return { events: ev.sort((a, b) => (a.start < b.start ? -1 : 1)), calendars: CALS, updatedAt: Date.now() };
}

export function demoEntities(): HaEntity[] {
  const now = Date.now();
  const e = (id: string, state: string, name: string, minsAgo: number, attrs: HaEntity["attrs"] = {}): HaEntity => ({
    id,
    state,
    name,
    changed: now - minsAgo * 60000,
    attrs
  });
  return [
    e("person.alex", "home", "Alex", 180),
    e("person.jamie", "home", "Jamie", 95),
    e("device_tracker.truck", "not_home", "Truck", 40),
    e("device_tracker.car", "home", "Car", 300),
    e("sensor.car_battery_level", "68", "Car Battery", 30, { unit_of_measurement: "%", device_class: "battery" }),
    e("sensor.car_charging", "charging", "Car Charging", 30),
    e("lock.front_door", "unlocked", "Front Door", 24),
    e("lock.side_door", "locked", "Side Door", 400),
    e("cover.garage_door", "closed", "Garage Door", 70),
    e("binary_sensor.back_door", "off", "Back Door", 200),
    e("climate.thermostat", "heat", "Thermostat", 30, { current_temperature: 69, temperature: 70, hvac_action: "heating" }),
    e("sensor.outdoor_aqi", "38", "Air Quality", 10, { unit_of_measurement: "AQI" }),
    e("media_player.living_room_apple_tv", "playing", "Living Room", 12, {
      media_title: "Bread Week",
      media_series_title: "The Great British Bake Off",
      media_season: "9",
      media_episode: "3",
      app_name: "Netflix",
      media_content_type: "tvshow"
    }),
    e("media_player.kitchen", "playing", "Kitchen Speaker", 3, {
      media_title: "Here Comes the Sun",
      media_artist: "The Beatles",
      app_name: "Spotify",
      media_content_type: "music"
    }),
    e("camera.front_yard", "idle", "Front Yard", 1000),
    e("camera.driveway", "idle", "Driveway", 1000),
    e("camera.backyard", "idle", "Backyard", 1000),
    e("camera.side_gate", "idle", "Side Gate", 1000),
    e("input_boolean.denboard_guest_mode", "off", "Guest mode", 1000)
  ];
}

export function demoHouseConfig(config: DenBoardConfig): DenBoardConfig {
  if (config.homeAssistant.people.length || config.homeAssistant.tiles.length) return config;
  return {
    ...config,
    wifi: config.wifi.name ? config.wifi : { show: true, name: "Sample Guest", password: "sample-only", open: false },
    homeAssistant: {
      ...config.homeAssistant,
      cameras: config.homeAssistant.cameras.length ? config.homeAssistant.cameras : [{ entity: "camera.front_yard", name: "Front Yard" }, { entity: "camera.driveway", name: "Driveway" }, { entity: "camera.backyard", name: "Backyard" }, { entity: "camera.side_gate", name: "Side Gate" }],
      people: [
        { entity: "person.alex", name: "Alex" },
        { entity: "person.jamie", name: "Jamie" },
        { entity: "device_tracker.truck", name: "Truck" },
        { entity: "device_tracker.car", name: "Car", battery: "sensor.car_battery_level" }
      ],
      tiles: [
        { entity: "lock.front_door", name: "Front Door", kind: "lock" },
        { entity: "lock.side_door", name: "Side Door", kind: "lock" },
        { entity: "cover.garage_door", name: "Garage", kind: "garage", alertAfterMinutes: 15 },
        { entity: "binary_sensor.back_door", name: "Back Door", kind: "door" },
        { entity: "climate.thermostat", name: "Inside", kind: "climate", guestVisible: true },
        { entity: "sensor.outdoor_aqi", name: "Air Quality", kind: "sensor", guestVisible: true }
      ]
    }
  };
}
