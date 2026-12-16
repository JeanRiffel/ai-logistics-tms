/** A half-open interval of instants: `from` included, `to` excluded, `from` before `to`. */
export interface Period {
  from: Date;
  to: Date;
}

export function contains(period: Period, instant: Date): boolean {
  return instant >= period.from && instant < period.to;
}
