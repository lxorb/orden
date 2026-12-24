export const FLUSH_EVERY = 1000
export function readMeta(sql: SqlStorage, key: string): string | null {
  return sql.exec<{ value: string | null }>('select value from meta where key = ?', key).toArray()[0]?.value ?? null
}
export function setMeta(sql: SqlStorage, key: string, value: string | null): void {
  sql.exec(
    `insert into meta (key, value) values (?, ?)
     on conflict(key) do update set value = excluded.value`,
    key,
    value,
  )
}
export function flushSoon(sql: SqlStorage): void {
  if (readMeta(sql, 'flush_at') !== null) return
  const last = Number(readMeta(sql, 'flushed_at') ?? 0)
  setMeta(sql, 'flush_at', String(Math.max(Date.now(), last + FLUSH_EVERY)))
}
