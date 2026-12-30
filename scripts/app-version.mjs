import { readFileSync } from 'node:fs'

export const { version } = JSON.parse(
  readFileSync(new URL('../apps/desktop/src-tauri/tauri.conf.json', import.meta.url), 'utf8'),
)
