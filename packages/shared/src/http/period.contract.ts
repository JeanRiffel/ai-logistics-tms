import { z } from 'zod';

/** An instant with its offset (`Z` or `±hh:mm`), from 2000 to 2099 like every stored timestamp. */
const InstantSchema = z.iso.datetime({ offset: true }).refine((value) => {
  const time = Date.parse(value);
  return time >= Date.UTC(2000, 0, 1) && time < Date.UTC(2100, 0, 1);
}, 'Must be between the years 2000 and 2099');

/**
 * A half-open period `[from, to)` of instants, as query parameters. The caller decides where a day
 * starts: the API has no time zone of its own, so "today" in a given zone is sent as two instants.
 */
export const PeriodQuerySchema = z
  .object({ from: InstantSchema, to: InstantSchema })
  .refine((period) => Date.parse(period.from) < Date.parse(period.to), {
    message: 'Must be after `from`',
    path: ['to'],
  });

/** The period a count covers, echoed in UTC. */
export const PeriodSchema = z.object({ from: z.iso.datetime(), to: z.iso.datetime() });

/** A count for every value of `keys`, including those with no record. */
export const countsOf = <const K extends readonly [string, ...string[]]>(keys: K) =>
  z.record(z.enum(keys), z.number().int().nonnegative());

export type PeriodQuery = z.infer<typeof PeriodQuerySchema>;
export type Period = z.infer<typeof PeriodSchema>;
