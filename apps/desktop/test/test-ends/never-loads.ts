import { test } from 'vitest'

await new Promise(() => undefined)
test('is never reached', () => undefined)
