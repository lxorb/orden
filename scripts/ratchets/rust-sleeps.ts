import { matches, perFile } from '../per-file.mjs'

const NAMES = '(?:sleep|sleep_until|sleep_ms|park_timeout|usleep|nanosleep|Sleep|SleepEx)'
const SLEEP = new RegExp(`(?<!\\bfn\\s+)\\b${NAMES}\\s*\\(|::${NAMES}\\b(?!\\s*\\()`, 'g')

export const count = () =>
  perFile(
    ['apps/desktop/src-tauri/*.rs'],
    (text: string) => matches(text, [SLEEP]),
    (path: string) => !path.startsWith('apps/desktop/src-tauri/patches/'),
  )
