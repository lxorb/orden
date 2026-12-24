import { matches, perTestFile } from '../per-file.mjs'

const WAIT =
  /(?<![\w$])(?:set(?:Timeout|Interval|Immediate)|request(?:AnimationFrame|IdleCallback))(?![\w$])|\bvi\.(?:advanceTimers|runAllTimers|runOnlyPendingTimers)\w*/g

const NAMES_THEM = new Set([
  'apps/desktop/test/effects/settle.ts',
  'apps/desktop/test/hand-retry.test.ts',
  'apps/desktop/test/table.ts',
])
export const count = () =>
  perTestFile(
    (text: string) => matches(text, [WAIT]),
    (path: string) => !NAMES_THEM.has(path),
  )
