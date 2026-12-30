import { readFileSync } from 'node:fs'
import { relative } from 'node:path'
import { expect, test } from 'vitest'
import { code, SOURCE, walk } from './files'

test('one function writes the name and the id of the device, so no request says the one without the other (lxorb/orden-issues#3432)', () => {
  const saying = walk(SOURCE, code).filter((path) => readFileSync(path, 'utf8').includes('x-orden-device'))
  expect(saying.map((path) => relative(SOURCE, path))).toEqual(['lib/platform/src/device.ts'])
})
