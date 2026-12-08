export function stands(status: { until: number | null } | null | undefined, now: number): boolean {
  return !!status && (status.until === null || status.until > now)
}
