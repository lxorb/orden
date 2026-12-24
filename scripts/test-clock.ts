const toFake = [
  'setTimeout',
  'clearTimeout',
  'setInterval',
  'clearInterval',
  'requestAnimationFrame',
  'cancelAnimationFrame',
  'requestIdleCallback',
  'cancelIdleCallback',
  'performance',
  'Date',
] as const
export const fakeTimers = {
  now: Date.parse(process.env.ORDEN_TEST_CLOCK ?? '2026-06-10T12:00:00Z'),
  toFake: [...toFake],
}
