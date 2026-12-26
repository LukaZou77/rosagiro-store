// Use the frozen engine's São Paulo business day, even outside Brazil.
const day = 86_400_000;
const offset = 3 * 3_600_000;
export function jtQuoteDeadline(start: number) {
  const next = (Math.floor((start - offset) / day) + 1) * day + offset;
  return Math.min(next, start + 7_200_000);
}

export function jtQuoteCurrent(start: number, now: number) {
  return now >= start && now < jtQuoteDeadline(start);
}
