'use client';

import { useSyncExternalStore } from 'react';

const subscribe = () => () => {};

/**
 * A UTC instant in the reader's locale and time zone, which only the browser knows. The server
 * (and the page before hydration) shows it in UTC, labelled as such.
 */
export function LocalDateTime({ value }: { value: string }) {
  const text = useSyncExternalStore(
    subscribe,
    () => format(value),
    () => `${value.slice(0, 16).replace('T', ' ')} UTC`,
  );
  return <time dateTime={value}>{text}</time>;
}

function format(value: string): string {
  return new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' }).format(
    new Date(value),
  );
}
