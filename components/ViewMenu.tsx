"use client";

import { useEffect, useRef, useState } from "react";
import { leavePage, useSwap } from "./Fade";
import type { Layout } from "./Dashboard";

const basePath = process.env.NEXT_PUBLIC_BASE_PATH || "";
const VIEWS: { layout: Layout; path: string; name: string; w: number; h: number }[] = [
  { layout: "portrait", path: "/", name: "Portrait TV", w: 12, h: 20 },
  { layout: "landscape", path: "/landscape", name: "Landscape TV", w: 20, h: 12 },
  { layout: "hotel", path: "/hotel", name: "Hotel", w: 20, h: 12 },
  { layout: "nest", path: "/nest", name: "Small screen", w: 16, h: 11 }
];

/** Quiet button in the corner: switch views, toggle guest mode, open settings. */
export function ViewMenu({ layout, guest, haGuest, screen, managed }: { layout: Layout; guest: boolean; haGuest: boolean; screen: string; /** settings has picked something for this screen */ managed: boolean }) {
  // A choice made here replaces the one made in settings, or it would snap straight back
  const change = (patch: { view?: Layout; guest?: "on" | "off" }) => (e: React.MouseEvent) => {
    if (e.metaKey || e.ctrlKey || e.shiftKey) return; // opening a new tab
    e.preventDefault();
    if (!managed) {
      const to = (e.currentTarget as HTMLAnchorElement).href;
      return leavePage(() => window.location.assign(to));
    }
    setOpen(false);
    void fetch(`${basePath}/api/admin/screens`, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id: screen, ...patch }) }).catch(() => {});
  };
  const [open, setOpen] = useState(false);
  const panel = useSwap(null, open ? "open" : "", 200);
  const [active, setActive] = useState(false);
  const root = useRef<HTMLDivElement>(null);

  // The mouse pointer (TV remote) is hidden until it moves
  useEffect(() => {
    let t: ReturnType<typeof setTimeout>;
    const wake = () => {
      setActive(true);
      clearTimeout(t);
      t = setTimeout(() => setActive(false), 4000);
    };
    const events = ["pointermove", "pointerdown", "keydown"] as const;
    events.forEach((e) => window.addEventListener(e, wake));
    return () => {
      clearTimeout(t);
      events.forEach((e) => window.removeEventListener(e, wake));
    };
  }, []);
  useEffect(() => {
    document.body.classList.toggle("pointer", active || open);
    return () => document.body.classList.remove("pointer");
  }, [active, open]);

  useEffect(() => {
    if (!open) return;
    root.current?.querySelector<HTMLElement>(".menu-item")?.focus();
    const idle = setTimeout(() => setOpen(false), 60_000); // never leave it open on the wall
    const away = (e: PointerEvent) => !root.current?.contains(e.target as Node) && setOpen(false);
    const keys = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setOpen(false);
        root.current?.querySelector<HTMLElement>(".menu-btn")?.focus();
      }
      if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
      e.preventDefault();
      const items = [...root.current!.querySelectorAll<HTMLElement>(".menu-item")];
      const i = items.indexOf(document.activeElement as HTMLElement);
      items[(i + (e.key === "ArrowDown" ? 1 : -1) + items.length) % items.length]?.focus();
    };
    window.addEventListener("pointerdown", away);
    window.addEventListener("keydown", keys);
    return () => {
      clearTimeout(idle);
      window.removeEventListener("pointerdown", away);
      window.removeEventListener("keydown", keys);
    };
  }, [open]);

  // Carry an explicit ?guest= choice along when switching views
  const forced = typeof window === "undefined" ? null : new URLSearchParams(window.location.search).get("guest");
  const href = (path: string, g: string | null) => `${basePath}${path}${g != null ? `?guest=${g}` : ""}`;
  const here = VIEWS.find((v) => v.layout === layout)!;

  return (
    <div className={`menu ${active || open ? "awake" : ""}`} ref={root}>
      <button className="menu-btn" aria-label="Menu" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
        <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
          <circle cx="5" cy="12" r="2" />
          <circle cx="12" cy="12" r="2" />
          <circle cx="19" cy="12" r="2" />
        </svg>
      </button>
      {panel.key && (
        <nav className={`menu-panel swap ${panel.on ? "" : "off"}`} aria-label="Views and settings">
          {VIEWS.map((v) => (
            <a key={v.layout} className={`menu-item ${v.layout === layout ? "on" : ""}`} aria-current={v.layout === layout ? "page" : undefined} href={href(v.path, forced)} onClick={change({ view: v.layout })}>
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden="true">
                <rect x={12 - v.w / 2} y={12 - v.h / 2} width={v.w} height={v.h} rx="2" />
              </svg>
              {v.name}
            </a>
          ))}
          <div className="menu-line" />
          <a className="menu-item" role="switch" aria-checked={guest} href={href(here.path, !guest === haGuest ? null : guest ? "0" : "1")} onClick={change({ guest: guest ? "off" : "on" })}>
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" aria-hidden="true">
              <circle cx="12" cy="8" r="4" />
              <path d="M4.5 20.5c.8-4 3.7-6 7.5-6s6.7 2 7.5 6" />
            </svg>
            Guest mode
            <span className={`switch ${guest ? "on" : ""}`} />
          </a>
          <a className="menu-item" href={`${basePath}/admin?from=${encodeURIComponent(here.path)}`}>
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" aria-hidden="true">
              <path d="M4 7h9M19 7h1M4 17h1M11 17h9" />
              <circle cx="16" cy="7" r="2.5" />
              <circle cx="8" cy="17" r="2.5" />
            </svg>
            Settings
          </a>
        </nav>
      )}
    </div>
  );
}
