import { expect, test, vi } from 'vitest'
import { emptyCanvas, parseAhead, takeParsed, writeCanvas } from './canvas'

const plane = (name: string): string =>
  writeCanvas({
    ...emptyCanvas(),
    nodes: [{ id: name, type: 'text', x: 0, y: 0, width: 10, height: 10, text: name }],
  })
test('a plane read ahead is handed over once and not read again', () => {
  const parse = vi.spyOn(JSON, 'parse')
  const text = plane('one')
  expect(parseAhead(text)).toBe(true)
  expect(takeParsed(text)?.nodes).toHaveLength(1)
  expect(parse).toHaveBeenCalledTimes(1)
  expect(takeParsed(text)).toBeNull()
  parse.mockRestore()
})
test('and only for the words it was read for, never past text that is not a plane (#534)', () => {
  parseAhead(plane('one'))
  expect(takeParsed(plane('two'))).toBeNull()
  expect(parseAhead('{"nodes":[],}')).toBe(false)
  expect(takeParsed(plane('one'))).toBeNull()
})
