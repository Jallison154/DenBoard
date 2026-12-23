"use client";

import { useLayoutEffect, useMemo, useRef, useState } from "react";
import { DateTime } from "luxon";
import type { CalEvent } from "@/lib/types";
import { eventEnd, eventStart, fmtTime } from "@/lib/time";

/* Keep these in step with the .cal-* rules in globals.css */
const HEAD = 34; // day number, including the cell's top padding
const GAP = 5; // space under each event
const INSET = 20; // cell padding + event stripe, left and right together
const MIN_ROW = 70;
/** Spare height each week may take: filling a column, or sitting snug at the bottom */
const MAX_AIR = 90;
const SNUG_AIR = 26;
/** Text sizes to try, biggest first. 1px is about 0.02in on the 43" TV. */
const SIZES = [13, 12];
/** Narrowest and widest a day column may get, as a share of the row (even would be 0.143) */
const MIN_COL = 0.112;
const MAX_COL = 0.2;
const EVEN = Array<number>(7).fill(1 / 7);
const lineOf = (size: number) => Math.round(size * 1.2);
const laneOf = (size: number) => Math.round(size * 1.2) + 9;

let ctx: CanvasRenderingContext2D | null = null;
const widths = new Map<string, number>();
/** Real text width at 100px, so other sizes just scale. Digits are drawn at equal width. */
function width100(text: string, family: string) {
  text = text.replace(/\d/g, "0");
  const key = `${family}|${text}`;
  let w = widths.get(key);
  if (w == null) {
    ctx ??= document.createElement("canvas").getContext("2d");
    if (!ctx) return text.length * 56;
    ctx.font = `500 100px ${family}`;
    w = ctx.measureText(text).width * 1.04;
    if (widths.size > 4000) widths.clear();
    widths.set(key, w);
  }
  return w;
}

/** How a title wraps in a day: line count, and a smaller size only if one word is too wide. */
function wrap(text: string, room: number, size: number, family: string) {
  const parts = text.split(/(?<=[\s\-–—])/).filter(Boolean);
  const longest = Math.max(...parts.map((w) => width100(w.trimEnd(), family)));
  const fitSize = Math.max(11, Math.min(size, Math.floor((room / longest) * 100)));
  let lines = 1;
  let line = "";
  for (const part of parts) {
    if (line && (width100((line + part).trimEnd(), family) * fitSize) / 100 > room) {
      lines++;
      line = part;
    } else line += part;
  }
  return { lines, size: fitSize };
}

type Item = { e: CalEvent; first: DateTime; last: DateTime };
type Bar = Item & { col: number; span: number; lane: number; startsHere: boolean; endsHere: boolean };
type Chip = { e: CalEvent; time: string; lines: number; size: number; short?: boolean };

/**
 * This week and the next few, with the appointments written on each day.
 * Titles are written out in full at the largest size that fits all the weeks. Only when even
 * the smallest size is too big do titles shorten, and then the day ends in "+N more".
 *
 * With a `gap` (an empty element that takes up the layout's spare height) the calendar is only
 * as tall as it needs to be, and grows into that gap when the weeks are busy.
 */
export function WeeksCalendar({ events, now, tz, h24, weekStartsOn, weeks = 3, gap }: { events: CalEvent[]; now: DateTime; tz: string; h24: boolean; weekStartsOn: 0 | 1; weeks?: number; gap?: React.RefObject<HTMLDivElement | null> }) {
  const ref = useRef<HTMLDivElement>(null);
  const [box, setBox] = useState({ w: 0, h: 0, family: "sans-serif" });
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const spare = gap?.current;
    const measure = () => {
      const next = { w: el.clientWidth, h: el.clientHeight + (spare?.clientHeight ?? 0), family: getComputedStyle(el).fontFamily };
      // Ignore rounding, or the calendar and the gap could trade a pixel back and forth forever
      setBox((b) => (b.w === next.w && b.family === next.family && Math.abs(b.h - next.h) <= 2 ? b : next));
    };
    measure();
    // While a neighbour glides open or shut, wait for it to settle instead of re-fitting every frame
    let settle: ReturnType<typeof setTimeout>;
    const ro = new ResizeObserver(() => {
      clearTimeout(settle);
      settle = setTimeout(measure, 120);
    });
    ro.observe(el);
    if (spare) ro.observe(spare);
    // Widths change once the real font arrives
    void document.fonts?.ready.then(() => {
      widths.clear();
      setBox((b) => ({ ...b }));
      measure();
    });
    return () => {
      clearTimeout(settle);
      ro.disconnect();
    };
  }, [gap]);

  const todayKey = now.toISODate();
  const rows = useMemo(() => {
    const today = now.startOf("day");
    const start = today.minus({ days: weekStartsOn === 0 ? today.weekday % 7 : today.weekday - 1 });
    const items: Item[] = events.map((e) => {
      const s = eventStart(e, tz);
      const en = eventEnd(e, tz);
      const first = s.startOf("day");
      // An evening that runs past midnight belongs to the day it started
      const long = e.allDay || en.diff(s, "hours").hours >= 24;
      const last = long && en > s ? en.minus({ milliseconds: 1 }).startOf("day") : first;
      return { e, first, last };
    });

    return Array.from({ length: weeks }, (_, w) => {
      const days = Array.from({ length: 7 }, (_, i) => start.plus({ days: w * 7 + i }));
      const inWeek = items.filter((x) => x.first <= days[6] && x.last >= days[0]);

      // Multi-day events become bars, each in the first lane that is free
      const laneEnds: number[] = [];
      const bars: Bar[] = inWeek
        .filter((x) => +x.last > +x.first)
        .sort((a, b) => +a.first - +b.first || +b.last - +a.last)
        .map((x) => {
          const col = Math.max(0, days.findIndex((d) => +d >= +x.first));
          const endCol = days.reduce((acc, d, i) => (+d <= +x.last ? i : acc), col);
          let lane = laneEnds.findIndex((end) => end < col);
          if (lane < 0) lane = laneEnds.length;
          laneEnds[lane] = endCol;
          return { ...x, col, span: endCol - col + 1, lane, startsHere: +days[col] === +x.first, endsHere: +days[endCol] === +x.last };
        });

      const singles = days.map((d) =>
        inWeek
          .filter((x) => +x.first === +x.last && +x.first === +d)
          .map((x) => x.e)
          .sort((a, b) => Number(b.allDay) - Number(a.allDay) || +eventStart(a, tz) - +eventStart(b, tz))
      );
      return { days, bars, singles };
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [events, todayKey, tz, weekStartsOn, weeks]);

  const today = now.startOf("day");
  const label = (e: CalEvent) => (e.allDay ? "" : fmtTime(eventStart(e, tz), h24, true));
  const evenLanes = Math.max(1, Math.floor((box.h / weeks - HEAD) / laneOf(12) / 2));

  // Work out what each day shows. Finished events leave today's box so what's left has room.
  const plan = (size: number, cols: number[]) =>
    rows.map(({ days, bars, singles }) => {
      const cells = days.map((d, i) => {
        const here = bars.filter((b) => b.col <= i && i < b.col + b.span);
        const list = +d === +today ? singles[i].filter((e) => e.allDay || eventEnd(e, tz) > now) : singles[i];
        const chips: Chip[] = list.map((e) => {
          const time = label(e);
          return { e, time, ...wrap(time ? `${time} ${e.title}` : e.title, box.w * cols[i] - INSET, size, box.family) };
        });
        const lanes = Math.min(evenLanes, here.reduce((m, b) => Math.max(m, b.lane + 1), 0));
        const need = HEAD + lanes * laneOf(size) + 8 + chips.reduce((h, c) => h + c.lines * lineOf(size) + GAP, 0);
        return { d, chips, lanes, need, hiddenBars: here.filter((b) => b.lane >= evenLanes).length };
      });
      return { days, bars, cells, need: Math.max(...cells.map((c) => c.need)) };
    });

  const { cols, size, view, fits } = useMemo(() => {
    type View = ReturnType<typeof plan>;
    const height = (v: View) => v.reduce((h, x) => h + Math.max(x.need, MIN_ROW), 0);
    if (!box.h) return { cols: EVEN, size: SIZES[0], view: [] as View, fits: true };

    // Busy days earn width from quiet ones, a sliver at a time, while it makes the calendar shorter.
    // Shrunken words and bars count heavily against a layout, so long ones get room to stay whole.
    const probe = 13;
    const cost = (v: View, cols: number[]) => {
      let n = height(v);
      for (const { cells, bars } of v) {
        for (const c of cells) for (const chip of c.chips) n += (probe - chip.size) * 12;
        for (const b of bars) {
          const room = cols.slice(b.col, b.col + b.span).reduce((x, y) => x + y, 0) * box.w - 28;
          n += Math.max(0, (width100(b.e.title, box.family) * probe) / 100 - room) * 2;
        }
      }
      return n;
    };
    let cols = EVEN;
    let best = cost(plan(probe, cols), cols);
    for (const step of [0.024, 0.012, 0.012, 0.012, 0.012, 0.006, 0.006, 0.006]) {
      let winner: number[] | null = null;
      for (let to = 0; to < 7; to++) {
        for (let from = 0; from < 7; from++) {
          if (to === from || cols[to] + step > MAX_COL || cols[from] - step < MIN_COL) continue;
          const next = cols.map((c, i) => (i === to ? c + step : i === from ? c - step : c));
          const n = cost(plan(probe, next), next);
          if (n < best - 1) {
            best = n;
            winner = next;
          }
        }
      }
      if (winner) cols = winner;
    }

    for (const size of SIZES) {
      const view = plan(size, cols);
      if (height(view) <= box.h) return { cols, size, view, fits: true };
    }
    const size = SIZES[SIZES.length - 1];
    return { cols, size, view: plan(size, cols), fits: false };
    // plan() depends only on these
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rows, box, h24, +now]);
  const leftOf = (i: number) => cols.slice(0, i).reduce((x, y) => x + y, 0);
  const template = cols.map((c) => `${c}fr`).join(" ");
  const LINE = lineOf(size);
  const LANE = laneOf(size);

  // Each week gets the height it needs plus a little air; the rest stays empty below
  const floor = fits ? MIN_ROW : (box.h / weeks) * 0.6;
  const spareH = box.h - floor * weeks;
  const wants = view.map((v) => Math.max(0, v.need - floor));
  const wanted = wants.reduce((x, y) => x + y, 0);
  const heights = wants.map((x) => Math.floor(floor + (wanted > spareH ? (x / wanted) * spareH : x + Math.min(gap ? SNUG_AIR : MAX_AIR, (spareH - wanted) / weeks))));

  /** Last resort for a very full calendar: one line each, spare lines to the longest titles. */
  const squeeze = (all: Chip[], rowH: number, lanes: number, hiddenBars: number) => {
    const space = rowH - HEAD - lanes * LANE - 4;
    const need = all.reduce((h, c) => h + c.lines * LINE + GAP, 0);
    if (need <= space && !hiddenBars) return { chips: all, more: 0 };
    const slots = Math.max(0, Math.floor(space / (LINE + GAP)));
    const overflow = hiddenBars > 0 || all.length > slots;
    const chips = (overflow ? all.slice(0, Math.max(0, slots - 1)) : all).map((c) => ({ ...c, lines: 1, want: c.lines, short: true }));
    let spare = Math.floor((space - (chips.length + (overflow ? 1 : 0)) * (LINE + GAP)) / LINE);
    for (let n = 2; n <= 6; n++) {
      for (const c of chips) {
        if (spare > 0 && c.want >= n) {
          c.lines = n;
          spare--;
        }
      }
    }
    return { chips, more: all.length - chips.length + hiddenBars };
  };

  return (
    <div className="cal">
      <div className="cal-dow" style={{ gridTemplateColumns: template }}>
        {rows[0].days.map((d) => (
          <div key={d.weekday} className={d.weekday === today.weekday ? "on" : ""}>
            {d.toFormat("ccc")}
          </div>
        ))}
      </div>
      <div className="cal-weeks" ref={ref} style={gap && { flex: `0 1 ${heights.reduce((x, y) => x + y, 0)}px` }}>
        {box.h > 0 &&
          view.map(({ days, bars, cells }, w) => (
            <div key={days[0].toISODate()} className="cal-week" style={{ height: heights[w], gridTemplateColumns: template }}>
              {cells.map(({ d, chips: all, lanes, hiddenBars }, i) => {
                const { chips, more } = squeeze(all, heights[w], lanes, hiddenBars);
                const isToday = +d === +today;
                return (
                  <div key={d.toISODate()} className={`cal-cell ${d < today ? "past" : ""} ${isToday ? "today" : ""}`}>
                    <div className="cal-num">
                      <span>{d.day}</span>
                      {((w === 0 && i === 0) || d.day === 1) && <em>{d.toFormat("LLL")}</em>}
                    </div>
                    <div style={{ height: lanes * LANE }} />
                    {chips.map(({ e, time, lines, size: fs, short }) => (
                      <div key={e.id} className={`cal-ev ${short && lines === 1 ? "one" : ""}`} style={{ ["--c" as string]: e.color }}>
                        <div className="cal-ev-text" style={{ ...(short && { WebkitLineClamp: lines, maxHeight: lines * LINE }), fontSize: fs, lineHeight: `${LINE}px` }}>
                          {time && <b>{time} </b>}
                          {e.title}
                        </div>
                      </div>
                    ))}
                    {more > 0 && <div className="cal-more" style={{ fontSize: size, lineHeight: `${LINE}px` }}>+{more} more</div>}
                  </div>
                );
              })}
              {bars
                .filter((b) => b.lane < evenLanes)
                .map((b) => (
                  <div
                    key={b.e.id}
                    className={`cal-bar ${b.startsHere ? "" : "from"} ${b.endsHere ? "" : "to"} ${days[b.col + b.span - 1] < today ? "past" : ""}`}
                    style={{ ["--c" as string]: b.e.color, left: `${leftOf(b.col) * 100}%`, width: `${(leftOf(b.col + b.span) - leftOf(b.col)) * 100}%`, top: HEAD + b.lane * LANE }}
                  >
                    <div style={{ height: LANE - 6, lineHeight: `${LANE - 6}px`, fontSize: Math.max(11, Math.min(size, Math.floor((((leftOf(b.col + b.span) - leftOf(b.col)) * box.w - 28) / width100(b.e.title, box.family)) * 100))) }}>{b.e.title}</div>
                  </div>
                ))}
            </div>
          ))}
      </div>
    </div>
  );
}
