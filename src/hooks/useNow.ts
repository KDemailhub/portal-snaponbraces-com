/**
 * useNow — shared ticking "current time" hook to power SLA chips, countdowns,
 * and freshness badges without each consumer spinning its own interval.
 * Returns a Date that updates every `intervalMs` (default 30s).
 */
import { useEffect, useState } from 'react';

export function useNow(intervalMs = 30_000): Date {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const id = setInterval(() => setNow(new Date()), intervalMs);
    return () => clearInterval(id);
  }, [intervalMs]);
  return now;
}
