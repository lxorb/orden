import { scryptSync } from 'node:crypto'
import { expect, test } from 'vitest'
import { scrypt } from './scrypt'

test('scrypt agrees with Node at the cost the app uses', () => {
  const salt = new TextEncoder().encode('a salt of sixteen')
  const ours = scrypt(new TextEncoder().encode('correct horse'), salt, { n: 32768, r: 8, p: 1 }, 32)
  const node = scryptSync('correct horse', salt, 32, { N: 32768, r: 8, p: 1, maxmem: 64 << 20 })
  expect(Buffer.from(ours).toString('hex')).toBe(node.toString('hex'))
})
