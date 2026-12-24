import { expect, test } from 'vitest'
import { linearly } from '../../../../../../scripts/growth'
import { sseJson, sseLines, SSE_DONE } from './stream'

function inPieces(stream: string, size: number): string[] {
  let held = ''
  const out: string[] = []
  for (let at = 0; at < stream.length; at += size) {
    const { payloads, rest } = sseLines(held, stream.slice(at, at + size))
    held = rest
    out.push(...payloads)
  }
  return out
}
test('a stream is read as the same events however its chunks fall, and what is no event is left out', () => {
  const beside = ': keep-alive\nid: 4\nretry: 100\nevent: ping\ndata:\n\ndata: \n\n'
  const stream = `data: {"a":1}\n\n${beside}data: {"b":2}\r\n\r\ndata: ${SSE_DONE}\n\ndata: {"half":`
  for (const size of [1, 2, 3, 5, 7, 11, 13, 17, 31, stream.length]) {
    expect(inPieces(stream, size), `chunks of ${size}`).toEqual(['{"a":1}', '{"b":2}', SSE_DONE])
  }
  expect(['{"a":1}', SSE_DONE, 'OK', '{"half":'].map(sseJson)).toEqual([{ a: 1 }, null, null, null])
})
test('one huge event in small chunks is read without going over what is held each time', () => {
  const event = (length: number) => `data: {"text":"${'x'.repeat(length)}"}\n\n`
  const read = linearly((length) => inPieces(event(length), 64), 1_000_000)
  expect(read.map((one) => one.length)).toEqual([event(1_000_000).length - 'data: \n\n'.length])
})
