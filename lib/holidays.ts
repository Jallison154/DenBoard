import { DateTime } from "luxon";

export type Holiday = { id: string; name: string; query: string; range: (year: number) => [DateTime, DateTime] };

const on = (y: number, month: number, day: number) => DateTime.utc(y, month, day);

function easter(y: number) {
  // Anonymous Gregorian algorithm
  const a = y % 19, b = Math.floor(y / 100), c = y % 100;
  const h = (19 * a + b - Math.floor(b / 4) - Math.floor((b - Math.floor((b + 8) / 25) + 1) / 3) + 15) % 30;
  const l = (32 + 2 * (b % 4) + 2 * Math.floor(c / 4) - h - (c % 4)) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const n = h + l - 7 * m + 114;
  return on(y, Math.floor(n / 31), (n % 31) + 1);
}

function thanksgiving(y: number) {
  const first = on(y, 11, 1);
  return first.plus({ days: ((4 - first.weekday + 7) % 7) + 21 });
}

/** Each season runs from the lead-up through the day itself. Dates never overlap. */
export const HOLIDAYS: Holiday[] = [
  { id: "newyear", name: "New Year", query: "new year fireworks", range: (y) => [on(y, 12, 30), on(y + 1, 1, 2)] },
  { id: "valentines", name: "Valentine's Day", query: "valentines hearts", range: (y) => [on(y, 2, 7), on(y, 2, 14)] },
  { id: "stpatricks", name: "St. Patrick's Day", query: "ireland green hills", range: (y) => [on(y, 3, 11), on(y, 3, 17)] },
  { id: "easter", name: "Easter", query: "easter spring flowers", range: (y) => [easter(y).minus({ days: 9 }), easter(y)] },
  { id: "july4", name: "Fourth of July", query: "fourth of july fireworks", range: (y) => [on(y, 6, 28), on(y, 7, 4)] },
  { id: "halloween", name: "Halloween", query: "halloween pumpkins", range: (y) => [on(y, 10, 10), on(y, 10, 31)] },
  { id: "thanksgiving", name: "Thanksgiving", query: "autumn thanksgiving", range: (y) => [on(y, 11, 10), thanksgiving(y)] },
  { id: "christmas", name: "Christmas", query: "christmas lights", range: (y) => [thanksgiving(y).plus({ days: 1 }), on(y, 12, 29)] }
];

export function currentHoliday(now: DateTime, skip: string[] = []): Holiday | null {
  const day = DateTime.utc(now.year, now.month, now.day);
  return (
    HOLIDAYS.find((h) => !skip.includes(h.id) && [now.year - 1, now.year].some((y) => {
      const [from, to] = h.range(y);
      return day >= from && day <= to;
    })) ?? null
  );
}
