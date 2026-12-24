import { test } from 'vitest'

test('has no end', () => {
  while (process.pid);
})
