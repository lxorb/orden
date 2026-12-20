import { perTestFile } from '../test-files.mjs'

const WAIT =
  /(?<![\w$])(?:set(?:Timeout|Interval|Immediate)|request(?:AnimationFrame|IdleCallback))(?![\w$])|\bvi\.(?:advanceTimers|runAllTimers|runOnlyPendingTimers)\w*/g

export const count = (): Record<string, number> =>
  perTestFile((text) => text.match(WAIT)?.length ?? 0, ['apps/desktop/test/effects/settle.ts'])
