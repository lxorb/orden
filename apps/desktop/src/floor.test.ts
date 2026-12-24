import { describe, expect, test } from 'vitest'
import { lay } from './floor'

function engineWithout() {
  class Stream {
    cancelled = false
    released = false
    constructor(private readonly parts: unknown[]) {}
    getReader() {
      return {
        read: () => Promise.resolve(this.parts.length ? { done: false, value: this.parts.shift() } : { done: true }),
        cancel: () => {
          this.cancelled = true
          return Promise.resolve()
        },
        releaseLock: () => {
          this.released = true
        },
      }
    }
  }
  class Waiting<T> extends Promise<T> {
    static withResolvers = undefined
  }
  class Address {
    constructor(url: string, base?: string) {
      if (!/^[a-z]+:/.test(url) && !base) throw new TypeError('Invalid URL')
    }
    href = 'x'
  }
  class Bytes extends ArrayBuffer {}
  Object.defineProperty(Bytes.prototype, 'transferToFixedLength', {
    value: undefined,
    configurable: true,
    writable: true,
  })
  return { ReadableStream: Stream, Promise: Waiting, URL: Address, ArrayBuffer: Bytes }
}
interface Resolvable {
  withResolvers(): { promise: Promise<string>; resolve: (value: string) => void; reject: (reason: unknown) => void }
}
describe('an engine Orden supports that never learnt a built-in Orden or its libraries call', () => {
  test('has Promise.withResolvers, as pdf.js opens every PDF with before Chrome 119 and Safari 17.4', async () => {
    const scope = engineWithout()
    lay(scope)
    const made = scope.Promise as unknown as Resolvable
    const { promise, resolve } = made.withResolvers()
    expect(promise).toBeInstanceOf(scope.Promise)
    resolve('opened')
    await expect(promise).resolves.toBe('opened')
    const failed = made.withResolvers()
    failed.reject(new Error('shut'))
    await expect(failed.promise).rejects.toThrow('shut')
  })
  test('has URL.canParse, as the diagram links are checked with before Chrome 120 and Safari 17', () => {
    const scope = engineWithout()
    lay(scope)
    const address = scope.URL as unknown as typeof URL
    expect(address.canParse('https://orden.so')).toBe(true)
    expect(address.canParse('no address')).toBe(false)
    expect(address.canParse('page', 'https://orden.so')).toBe(true)
  })
  test('has ArrayBuffer.transferToFixedLength, as pdf.js hands a font to the page with before Chrome 114 and Safari 17.4', () => {
    const scope = engineWithout()
    lay(scope)
    const held = new scope.ArrayBuffer(4) as ArrayBuffer & { transferToFixedLength(length?: number): ArrayBuffer }
    new Uint8Array(held).set([1, 2, 3, 4])
    expect([...new Uint8Array(held.transferToFixedLength(2))]).toEqual([1, 2])
    expect([...new Uint8Array(held.transferToFixedLength(5))]).toEqual([1, 2, 3, 4, 0])
    expect([...new Uint8Array(held.transferToFixedLength())]).toEqual([1, 2, 3, 4])
  })
  test('reads a stream with for await, as pdf.js reads a page’s text before Safari 26', async () => {
    const scope = engineWithout()
    lay(scope)
    const stream = new scope.ReadableStream(['one', 'two'])
    const read: unknown[] = []
    for await (const part of stream as unknown as AsyncIterable<unknown>) read.push(part)
    expect(read).toEqual(['one', 'two'])
    expect(stream.released).toBe(true)
    expect(stream.cancelled).toBe(false)
  })
  test('lets go of a stream left early', async () => {
    const scope = engineWithout()
    lay(scope)
    const stream = new scope.ReadableStream(['one', 'two'])
    for await (const part of stream as unknown as AsyncIterable<unknown>) {
      expect(part).toBe('one')
      break
    }
    expect(stream.cancelled).toBe(true)
    expect(stream.released).toBe(true)
  })
  test('keeps what the engine has of its own', () => {
    const own = () => undefined
    const scope = engineWithout()
    const held: [object, PropertyKey][] = [
      [scope.Promise, 'withResolvers'],
      [scope.URL, 'canParse'],
      [scope.ReadableStream.prototype, Symbol.asyncIterator],
      [scope.ReadableStream.prototype, 'values'],
      [scope.ArrayBuffer.prototype, 'transferToFixedLength'],
    ]
    for (const [owner, name] of held) Object.defineProperty(owner, name, { value: own })
    lay(scope)
    expect(held.map(([owner, name]) => Reflect.get(owner, name) as unknown)).toEqual([own, own, own, own, own])
  })
})
