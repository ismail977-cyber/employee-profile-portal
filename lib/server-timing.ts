/** Build a Server-Timing header from elapsed phase durations in milliseconds. */
export function serverTimingHeader(
  requestStartedAt: number,
  phases: Record<string, number>,
): string {
  const entries = Object.entries(phases)
    .filter(([, duration]) => Number.isFinite(duration) && duration >= 0)
    .map(([name, duration]) => `${name};dur=${duration.toFixed(1)}`);
  entries.push(`total;dur=${(performance.now() - requestStartedAt).toFixed(1)}`);
  return entries.join(', ');
}
