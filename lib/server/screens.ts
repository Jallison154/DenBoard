import fs from "fs";
import path from "path";
import type { ScreenInfo, ScreenSetup } from "../types";
import { CONFIG_PATH } from "./config";

/** Remembers each TV's name and chosen view in data/screens.json, and which ones are open now. */
const FILE = path.join(path.dirname(CONFIG_PATH), "screens.json");
const VIEWS = ["portrait", "landscape", "hotel", "nest"];
const GUEST = ["auto", "on", "off"];
export const isScreenId = (v: unknown): v is string => typeof v === "string" && /^[a-z0-9]{8,32}$/.test(v);
export const AUTO: ScreenSetup = { name: "", view: null, guest: "auto", popups: true };

type Live = { count: number; size: string; view: string };

export class Screens {
  private saved = new Map<string, ScreenSetup>();
  private live = new Map<string, Live>();

  constructor() {
    try {
      for (const [id, s] of Object.entries(JSON.parse(fs.readFileSync(FILE, "utf8")))) if (isScreenId(id)) this.saved.set(id, clean(s));
    } catch {
      /* none saved yet */
    }
  }

  setup(id: string) {
    return this.saved.get(id) ?? AUTO;
  }

  opened(id: string, size: string, view: string) {
    const l = this.live.get(id);
    this.live.set(id, { count: (l?.count ?? 0) + 1, size: /^\d{2,5}x\d{2,5}$/.test(size) ? size : "", view: VIEWS.includes(view) ? view : "portrait" });
    return () => {
      const cur = this.live.get(id);
      if (cur && --cur.count <= 0) this.live.delete(id);
    };
  }

  list(): ScreenInfo[] {
    return [...new Set([...this.saved.keys(), ...this.live.keys()])]
      .map((id) => {
        const l = this.live.get(id);
        return { id, ...this.setup(id), online: !!l, size: l?.size ?? "", address: (l?.view ?? null) as ScreenInfo["address"] };
      })
      .sort((a, b) => Number(b.online) - Number(a.online) || (a.name || "~").localeCompare(b.name || "~") || (a.id < b.id ? -1 : 1));
  }

  update(id: string, patch: Partial<ScreenSetup>) {
    const next = clean({ ...this.setup(id), ...patch });
    if (this.saved.has(id) || this.saved.size < 50) this.saved.set(id, next);
    this.write();
    return next;
  }

  forget(id: string) {
    this.saved.delete(id);
    this.write();
  }

  private write() {
    fs.mkdirSync(path.dirname(FILE), { recursive: true });
    fs.writeFileSync(`${FILE}.tmp`, JSON.stringify(Object.fromEntries(this.saved), null, 2));
    fs.renameSync(`${FILE}.tmp`, FILE);
  }
}

function clean(s: any): ScreenSetup {
  return {
    name: typeof s?.name === "string" ? s.name.trim().slice(0, 40) : "",
    view: VIEWS.includes(s?.view) ? s.view : null,
    guest: GUEST.includes(s?.guest) ? s.guest : "auto",
    popups: s?.popups !== false
  };
}
