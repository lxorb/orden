import type { Look } from '@orden/sync-core'

export function carried(mine: Look, heard: Look | null): Look {
  if (!heard) return mine
  const look: Look = { theme: heard.theme, scheme: mine.scheme, values: mine.values }
  return heard.css === undefined ? look : { ...look, css: heard.css }
}
