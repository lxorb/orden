import { describe, expect, test } from 'vitest'
import { turned } from './encode'
import { withoutMetadata } from './without-metadata'

const ascii = (text: string) => Array.from({ length: text.length }, (_, at) => text.charCodeAt(at))
const le32 = (value: number) => [value & 255, (value >> 8) & 255, (value >> 16) & 255, value >>> 24]
function webp(chunks: [string, number[]][]): Uint8Array {
  const body = chunks.flatMap(([name, bytes]) => [
    ...ascii(name),
    ...le32(bytes.length),
    ...bytes,
    ...(bytes.length % 2 ? [0] : []),
  ])
  return new Uint8Array([...ascii('RIFF'), ...le32(body.length + 4), ...ascii('WEBP'), ...body])
}
const GPS = [...ascii('Exif'), 0, 0, ...ascii('MM'), 0, 42, 0, 0, 0, 8, 0, 1, 0x88, 0x25, ...ascii('N')]
function jpeg(segments: [number, number[]][]): Uint8Array {
  const body = segments.flatMap(([marker, bytes]) => [
    0xff,
    marker,
    ((bytes.length + 2) >> 8) & 255,
    (bytes.length + 2) & 255,
    ...bytes,
  ])
  return new Uint8Array([0xff, 0xd8, ...body, 0xff, 0xda, 0, 2, 1, 0xff, 0, 0xff, 0xd0, 3, 0xff, 0xd9])
}
describe('a picture about to leave the device', () => {
  test('is kept as it is when it is pixels alone', () => {
    const plainWebp = webp([['VP8 ', [1, 2, 3, 4]]])
    const plainJpeg = jpeg([[0xe0, [...ascii('JFIF'), 0]]])
    expect(withoutMetadata(plainWebp)).toEqual(plainWebp)
    expect(withoutMetadata(plainJpeg)).toEqual(plainJpeg)
  })
  test('loses what the encoder wrote about where it was taken, and keeps its pixels (#2076)', () => {
    expect(
      withoutMetadata(
        webp([
          ['VP8X', [8, 0, 0, 0, 0, 0, 0, 0, 0, 0]],
          ['VP8 ', [1, 2, 3]],
          ['EXIF', GPS],
        ]),
      ),
    ).toEqual(
      webp([
        ['VP8X', [0, 0, 0, 0, 0, 0, 0, 0, 0, 0]],
        ['VP8 ', [1, 2, 3]],
      ]),
    )
    const taken = jpeg([
      [0xe0, [...ascii('JFIF'), 0]],
      [0xe1, GPS],
    ])
    expect(withoutMetadata(new Uint8Array([...taken, ...GPS]))).toEqual(jpeg([[0xe0, [...ascii('JFIF'), 0]]]))
    const part = (name: string, body: number[]) => [0, 0, 0, body.length, ...ascii(name), ...body, 1, 2, 3, 4]
    const png = (...parts: number[][]) => new Uint8Array([0x89, ...ascii('PNG\r\n\x1a\n'), ...parts.flat()])
    const [data, end] = [part('IDAT', [1, 2]), part('IEND', [])]
    expect(withoutMetadata(png(part('eXIf', GPS), data, part('tEXt', GPS), end, GPS))).toEqual(png(data, end))
  })
  test('keeps only the parts a WebP is drawn from, in its frames too, and is none when a part is cut off', () => {
    const drawn: [string, number[]][] = [['VP8 ', [1, 2, 3, 4]]]
    const told: [string, number[]][] = [...drawn, ['XMP ', ascii('<x:xmpmeta/>')], ['exif', GPS]]
    const frame = (parts: [string, number[]][]) => [...Array<number>(16).fill(7), ...webp(parts).slice(12)]
    const full = webp([...told, ['ANMF', frame(told)]])
    const kept = webp([...drawn, ['ANMF', frame(drawn)]])
    expect(withoutMetadata(new Uint8Array([...full, ...GPS]))).toEqual(kept)
    expect(withoutMetadata(full.slice(0, -2))).toBeNull()
  })
  test('keeps the frames, times and loops of a GIF, and is none when a frame is cut off', () => {
    const head = [...ascii('GIF89a'), 1, 0, 1, 0, 0x80, 0, 0, ...Array<number>(6).fill(9)]
    const app = (name: string, body: number[]) => [0x21, 0xff, 11, ...ascii(name), body.length, ...body, 0]
    const loops = app('NETSCAPE2.0', [1, 0, 0])
    const time = [0x21, 0xf9, 4, 0, 10, 0, 0, 0]
    const frame = [0x2c, 0, 0, 0, 0, 1, 0, 1, 0, 0x81, ...Array<number>(12).fill(0x21), 2, 2, 0x4c, 1, 0]
    const told = [0x21, 0xfe, GPS.length, ...GPS, 0, ...app('XMP DataXMP', GPS)]
    const shown = [...time, ...frame]
    const full = new Uint8Array([...head, ...told, ...loops, ...shown, ...told, ...shown, 0x3b, ...GPS])
    const kept = new Uint8Array([...head, ...loops, ...shown, ...shown, 0x3b])
    expect(withoutMetadata(full)).toEqual(kept)
    expect(withoutMetadata(kept.slice(0, -2))).toBeNull()
  })
  test('that is no format it knows is not one this app made', () => {
    expect(withoutMetadata(new Uint8Array([0x89, ...ascii('PNG')]))).toBeNull()
  })
})
describe('a picture turned in quarters', () => {
  test('turns a picture on its side by swapping its sides', () => {
    expect(turned(1200, 800, 0)).toEqual([1200, 800])
    expect(turned(1200, 800, 1)).toEqual([800, 1200])
    expect(turned(1200, 800, 2)).toEqual([1200, 800])
    expect(turned(1200, 800, 3)).toEqual([800, 1200])
  })
})
