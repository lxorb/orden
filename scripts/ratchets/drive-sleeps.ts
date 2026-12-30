import { matches, perFile } from '../per-file.mjs'

const SHELL = /\bsleep[ \t]+\S/g
const TIMERS = /\b(?:setTimeout|setInterval|waitForTimeout)\b/g
const RULES: [RegExp, RegExp[]][] = [
  [/\.py$/, [/\b(?:sleep|wait_for_timeout|setTimeout|setInterval)\(/g]],
  [/\.sh$/, [SHELL]],
  [/^\.github\/workflows\/.*\.yml$/, [SHELL, /\bStart-Sleep\b/gi]],
  [/^scripts\/.*\.ps1$/, [/\bStart-Sleep\b/gi]],
  [/^(scripts\/.*\.(mjs|ts)|apps\/desktop\/test\/e2e\/.*\.(ts|mjs))$/, [TIMERS]],
  [/^apps\/desktop\/test\/agents\/.*\.json$/, [TIMERS, /"pause"\s*:/g]],
]
const PLACES = [
  'scripts',
  'apps/desktop/test/e2e',
  'apps/desktop/test/agents',
  '.github/workflows',
  'services/*/test/*',
]
const SKIP = /^scripts\/(ratchets\/|ratchet\.ts$|syntax-laws\.mjs$|hand-retry\.mjs$|test-clock\.ts$)/

const patterns = (path: string) => RULES.find(([kind]) => kind.test(path))?.[1] ?? []

export const count = () =>
  perFile(
    PLACES,
    (text: string, path: string) => matches(text, patterns(path)),
    (path: string) => !SKIP.test(path),
  )
