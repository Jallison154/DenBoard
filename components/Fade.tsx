"use client";

import { useEffect, useLayoutEffect, useReducer, useRef, useState } from "react";

/**
 * Holds on to the old value while it fades out, then hands over the new one to fade in.
 * `key` says when something counts as different; an empty key means nothing is showing.
 */
export function useSwap<T>(value: T, key: string, ms = 400): { value: T; key: string; on: boolean } {
  const [shown, setShown] = useState(key);
  const held = useRef(value);
  const latest = useRef(key);
  latest.current = key;
  // Nothing to fade out first
  if (!shown && key) setShown(key);
  const on = key === shown || !shown;
  if (on) held.current = value;
  useEffect(() => {
    if (on) return;
    const t = setTimeout(() => setShown(latest.current), ms);
    return () => clearTimeout(t);
  }, [on, ms]);
  return { value: held.current, key: on ? key : shown, on };
}

/** Content that fades out and back in whenever `k` changes. */
export function Swap({ k, as: Tag = "div", className = "", style, children }: { k: string | number; as?: "div" | "span"; className?: string; style?: React.CSSProperties; children: React.ReactNode }) {
  const { value, key, on } = useSwap({ children, style }, String(k));
  if (!key) return null;
  return (
    <Tag className={`swap ${on ? "" : "off"} ${className}`} style={value.style}>
      {value.children}
    </Tag>
  );
}

/** Opens and closes smoothly, so whatever is around it glides instead of jumping. */
export function Reveal({ show, enter = false, onGone, children }: { show: boolean; /** also animate when first drawn */ enter?: boolean; onGone?: () => void; children: React.ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  const [mounted, setMounted] = useState(show);
  const kept = useRef(children);
  if (show) kept.current = children;
  if (show && !mounted) setMounted(true);
  const still = useRef(!enter);
  const gone = useRef(onGone);
  gone.current = onGone;

  useLayoutEffect(() => {
    const el = box.current;
    if (still.current) {
      still.current = false;
      return;
    }
    if (!el) return;
    const done = () => {
      el.style.overflow = "";
      if (show) return;
      setMounted(false);
      gone.current?.();
    };
    if (!el.animate) return done(); // very old TV browser
    // The space between neighbours closes too, or it would snap shut at the end
    const gap = parseFloat(getComputedStyle(el.parentElement!).rowGap) || 0;
    const open = { height: `${el.offsetHeight}px`, marginBottom: "0px", opacity: 1 };
    const shut = { height: "0px", marginBottom: `${-gap}px`, opacity: 0 };
    el.style.overflow = "hidden";
    const a = el.animate(show ? [shut, open] : [open, shut], { duration: 700, easing: "cubic-bezier(0.3, 0, 0.2, 1)", fill: show ? "none" : "forwards" });
    a.onfinish = done;
    return () => {
      a.onfinish = null;
      a.cancel();
      el.style.overflow = "";
    };
  }, [show, mounted]);

  return mounted ? <div ref={box}>{kept.current}</div> : null;
}

/** A column whose rows open when they arrive and close when they leave. */
export function RevealList({ items }: { items: { key: string; node: React.ReactNode }[] }) {
  const rows = useRef<{ key: string; node: React.ReactNode; show: boolean }[]>([]);
  const [, redraw] = useReducer((n: number) => n + 1, 0);
  const first = useRef(true);
  useEffect(() => {
    first.current = false;
  }, []);

  const next = items.map((x) => ({ ...x, show: true }));
  rows.current.forEach((old, i) => {
    if (items.some((x) => x.key === old.key)) return;
    const before = rows.current[i - 1];
    next.splice(before ? next.findIndex((x) => x.key === before.key) + 1 : 0, 0, { ...old, show: false });
  });
  rows.current = next;

  return next.map((r) => (
    <Reveal
      key={r.key}
      show={r.show}
      enter={!first.current}
      onGone={() => {
        rows.current = rows.current.filter((x) => x.key !== r.key);
        redraw();
      }}
    >
      {r.node}
    </Reveal>
  ));
}

let leaving = false;
/** Fade the whole screen out before loading another page. */
export function leavePage(go: () => void) {
  if (leaving) return;
  leaving = true;
  document.body.classList.add("leaving");
  setTimeout(go, 500);
  // Still here (a blocked load, or the back button): never stay dark
  setTimeout(() => {
    leaving = false;
    document.body.classList.remove("leaving");
  }, 10_000);
}
