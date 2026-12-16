/**
 * Where an operations day starts. The API has no time zone: the web app turns "today" into two
 * instants in this zone, the same for every user, and says so next to each windowed figure.
 */
export const OPERATIONS_TIME_ZONE = 'America/Sao_Paulo';

/** A half-open period `[from, to)` of instants, as the API's period parameters take it. */
export interface Period {
  from: Date;
  to: Date;
}

interface CalendarDay {
  year: number;
  month: number;
  day: number;
}

function calendarDay(instant: Date, timeZone: string): CalendarDay {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    year: 'numeric',
    month: 'numeric',
    day: 'numeric',
  }).formatToParts(instant);
  const part = (type: Intl.DateTimeFormatPartTypes) =>
    Number(parts.find((p) => p.type === type)?.value);
  return { year: part('year'), month: part('month'), day: part('day') };
}

/** How far the zone's wall clock is ahead of UTC at `instant`, in milliseconds. */
function offsetMs(instant: Date, timeZone: string): number {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    hourCycle: 'h23',
    year: 'numeric',
    month: 'numeric',
    day: 'numeric',
    hour: 'numeric',
    minute: 'numeric',
    second: 'numeric',
  }).formatToParts(instant);
  const part = (type: Intl.DateTimeFormatPartTypes) =>
    Number(parts.find((p) => p.type === type)?.value);
  const wallClock = Date.UTC(
    part('year'),
    part('month') - 1,
    part('day'),
    part('hour'),
    part('minute'),
    part('second'),
  );
  return wallClock - Math.floor(instant.getTime() / 1000) * 1000;
}

/** The first instant of a calendar day in the zone; `day` may overflow into the next month. */
function startOf({ year, month, day }: CalendarDay, timeZone: string): Date {
  const midnightUtc = Date.UTC(year, month - 1, day);
  const guess = midnightUtc - offsetMs(new Date(midnightUtc), timeZone);
  // Corrects the guess when the offset at local midnight differs from the one at UTC midnight.
  return new Date(midnightUtc - offsetMs(new Date(guess), timeZone));
}

/** The calendar day that contains `now`, in the zone. */
export function today(now: Date, timeZone = OPERATIONS_TIME_ZONE): Period {
  const day = calendarDay(now, timeZone);
  return { from: startOf(day, timeZone), to: startOf({ ...day, day: day.day + 1 }, timeZone) };
}

/** `days` whole calendar days ending with today, in the zone. */
export function lastDays(days: number, now: Date, timeZone = OPERATIONS_TIME_ZONE): Period {
  const day = calendarDay(now, timeZone);
  return {
    from: startOf({ ...day, day: day.day - (days - 1) }, timeZone),
    to: startOf({ ...day, day: day.day + 1 }, timeZone),
  };
}

/** The period as the API's query parameters. */
export function toQuery({ from, to }: Period): { from: string; to: string } {
  return { from: from.toISOString(), to: to.toISOString() };
}

/**
 * The calendar days of a period in the zone, for display: `16 Dec 2026` for one day,
 * `10–16 Dec 2026` for several. `to` is excluded, so the last day shown is the one before it.
 */
export function describePeriod({ from, to }: Period, timeZone = OPERATIONS_TIME_ZONE): string {
  const format = (instant: Date, options: Intl.DateTimeFormatOptions) =>
    new Intl.DateTimeFormat('en-GB', { timeZone, ...options }).format(instant);
  const last = new Date(to.getTime() - 1);
  const full = (instant: Date) =>
    format(instant, { day: 'numeric', month: 'short', year: 'numeric' });
  if (full(from) === full(last)) return full(from);
  const monthYear = (instant: Date) => format(instant, { month: 'short', year: 'numeric' });
  return monthYear(from) === monthYear(last)
    ? `${format(from, { day: 'numeric' })}–${full(last)}`
    : `${full(from)} – ${full(last)}`;
}
