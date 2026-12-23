import { matches, perTestFile } from '../per-file.mjs'

const WAIT =
  /(?<![\w$])(?:set(?:Timeout|Interval|Immediate)|request(?:AnimationFrame|IdleCallback))(?![\w$])|\bvi\.(?:advanceTimers|runAllTimers|runOnlyPendingTimers)\w*/g

export const count = () =>
  perTestFile(
    (text: string) => matches(text, [WAIT]),
    (path: string) => path !== 'apps/desktop/test/effects/settle.ts',
  )
