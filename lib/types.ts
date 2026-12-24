/** Types shared between the server hub and the browser. Nothing secret lives here. */

export type CalEvent = {
  id: string;
  title: string;
  /** ISO datetime for timed events, yyyy-MM-dd for all-day events */
  start: string;
  /** Exclusive end. ISO datetime, or yyyy-MM-dd for all-day */
  end: string;
  allDay: boolean;
  location?: string;
  calendar: string;
  color: string;
};

export type CalendarSlice = {
  events: CalEvent[];
  calendars: { id: string; name: string; color: string }[];
  updatedAt: number;
  error?: string;
};

export type WeatherKind =
  | "clear"
  | "partly"
  | "cloudy"
  | "fog"
  | "drizzle"
  | "rain"
  | "snow"
  | "storm";

export type WeatherSlice = {
  units: "imperial" | "metric";
  current: {
    temp: number;
    feelsLike: number;
    kind: WeatherKind;
    label: string;
    isDay: boolean;
    humidity: number;
    wind: number;
    precip: number;
  };
  hourly: { time: string; temp: number; kind: WeatherKind; isDay: boolean; pop: number }[];
  daily: {
    date: string;
    hi: number;
    lo: number;
    kind: WeatherKind;
    label: string;
    pop: number;
    sunrise: string;
    sunset: string;
  }[];
  /** True when precipitation is happening or likely within ~2 hours (words under the radar). */
  precipSoon: boolean;
  alerts: { id: string; event: string; headline: string; severity: string; ends?: string }[];
  updatedAt: number;
};

export type RadarSlice = {
  /** Tile URL template with {z}/{x}/{y}; newest last */
  frames: { time: number; url: string }[];
  updatedAt: number;
};

export type FunItem = {
  kind: "joke" | "fact" | "history";
  text: string;
  /** For jokes split into setup/punchline */
  punchline?: string;
  meta?: string;
};

export type FunSlice = { items: FunItem[]; updatedAt: number };

export type HaEntity = {
  id: string;
  state: string;
  name: string;
  /** ms epoch of last state change */
  changed: number;
  attrs: Record<string, string | number | boolean | null>;
};

export type HouseTileKind = "lock" | "door" | "garage" | "window" | "climate" | "sensor" | "light" | "switch";

export type HouseConfigPublic = {
  /** battery, charging: sensors for an electric car, or "" */
  people: { entity: string; name: string; picture?: string; vehicle: boolean; battery: string; charging: string }[];
  tiles: {
    entity: string;
    name: string;
    kind: HouseTileKind;
    alertWhen: string[];
    alertAfterMinutes: number;
    guestVisible: boolean;
  }[];
  mediaPlayers: string[] | "auto";
  hideMediaPlayers: string[];
  guestModeEntity: string;
  /** still: an occasional picture in the row; live only when shown large */
  cameras: { entity: string; name: string; guestVisible: boolean; still: boolean }[];
};

export type HaSlice = {
  connected: boolean;
  configured: boolean;
  entities: Record<string, HaEntity>;
};

/** A Wi-Fi QR code: the network name, squares per side, and an SVG path of the dark ones */
export type WifiCode = { name: string; size: number; path: string };

export type DisplayConfigPublic = {
  timezone: string;
  locationName: string;
  lat: number;
  lon: number;
  guestWelcome: string;
  guestWifi: WifiCode | null;
  /** Calendar ids that guest screens may show */
  guestCalendars: string[];
  calendar: { gridMode: "rolling" | "month"; weeks: number; weekStartsOn: 0 | 1 };
  nightDim: { start: string; end: string; level: number } | null;
  funRotateSeconds: number;
  clock24h: boolean;
  weatherMotion: boolean;
  radarZoom: number;
  house: HouseConfigPublic;
  demo: boolean;
};

export type BackgroundPhoto = { id: string; url: string; /** main color, used to judge brightness */ color: string; by: string; link: string };

export type BackgroundSlice = {
  /** Holiday name or search words, shown in settings */
  theme: string;
  portrait: BackgroundPhoto | null;
  landscape: BackgroundPhoto | null;
  brightness: number;
  followSun: boolean;
  error?: string;
};

export type Snapshot = {
  config: DisplayConfigPublic;
  calendar: CalendarSlice | null;
  weather: WeatherSlice | null;
  radar: RadarSlice | null;
  fun: FunSlice | null;
  background: BackgroundSlice | null;
  ha: HaSlice;
  /** Bumped when config changes on disk, so screens reload themselves */
  epoch: number;
};

export type StreamMessage =
  | { type: "snapshot"; data: Snapshot }
  /** Sent on connect and every 20s: still here, and running this version */
  | { type: "beat"; build: string }
  | { type: "calendar"; data: CalendarSlice }
  | { type: "weather"; data: WeatherSlice }
  | { type: "radar"; data: RadarSlice | null }
  | { type: "fun"; data: FunSlice }
  | { type: "background"; data: BackgroundSlice | null }
  | { type: "ha"; data: { connected: boolean; changed: HaEntity[] } }
  /** Sent only to the screen it names */
  | { type: "screen"; id: string; data: ScreenSetup }
  /** Show a camera (null = put it away). With an id it is for that screen only. */
  | { type: "camera"; id?: string; data: CameraShow | null }
  | { type: "identify"; id: string; name: string }
  | { type: "reload" };

export type CameraShow = { entity: string; name: string; /** counted from when the picture is moving */ seconds: number; guestVisible: boolean; still: boolean; /** set off by a sensor, not by hand */ auto: boolean };

export type ScreenSetup = {
  name: string;
  /** null = whatever address the TV has open */
  view: "portrait" | "landscape" | "hotel" | "nest" | null;
  /** auto = follow the Home Assistant toggle */
  guest: "auto" | "on" | "off";
  /** Let cameras pop up by themselves here */
  popups: boolean;
};

export type ScreenInfo = ScreenSetup & { id: string; online: boolean; size: string; address: ScreenSetup["view"] };

/* ───── Settings page ───── */

export type AdminConfig = {
  location: { name: string; lat: number; lon: number; timezone: string; units: "imperial" | "metric" };
  /** url is always blank when read; send one only to replace the saved link */
  calendars: { id: string; name: string; color: string; url: string; hasUrl: boolean; enabled: boolean; guestVisible: boolean }[];
  weekStartsOn: 0 | 1;
  homeAssistant: {
    url: string;
    guestModeEntity: string;
    people: { entity: string; name: string; vehicle: boolean; battery: string }[];
    tiles: { entity: string; name: string; kind: HouseTileKind; alertAfterMinutes: number; guestVisible: boolean }[];
    hideMediaPlayers: string[];
    cameras: { entity: string; name: string; trigger: string; ring: string; still: boolean; guestVisible: boolean }[];
    cameraSeconds: number;
    ringSeconds: number;
  };
  display: {
    clock24h: boolean;
    weatherMotion: boolean;
    radarZoom: number;
    guestWelcome: string;
    nightDim: { start: string; end: string; level: number } | null;
    funRotateSeconds: number;
    fun: { jokes: boolean; facts: boolean; history: boolean };
  };
  background: BackgroundConfig;
  /** password is always blank when read; send one only to replace the saved one */
  wifi: { show: boolean; name: string; password: string; hasPassword: boolean; open: boolean };
};

export type BackgroundConfig = {
  enabled: boolean;
  /** Searches used outside holiday seasons, taking turns */
  keywords: string[];
  holidays: boolean;
  skipHolidays: string[];
  /** Darker at night, warmer at sunrise/sunset, and searches to match */
  followSun: boolean;
  minutes: number;
  brightness: number;
};

export type AdminState = {
  config: AdminConfig;
  status: {
    demo: boolean;
    events: number | null;
    calendarError: string | null;
    haToken: boolean;
    haConnected: boolean;
    unsplashKey: boolean;
    backgroundTheme: string | null;
    backgroundError: string | null;
  };
  entities: { id: string; name: string }[];
  /** Saved cameras, ready to show */
  cameras: { entity: string; name: string }[];
};
