interface Readable {
  getReader(): {
    read(): Promise<{ done: boolean; value?: unknown }>
    cancel(reason?: unknown): Promise<void>
    releaseLock(): void
  }
}
async function* values(this: Readable): AsyncGenerator<unknown, void, undefined> {
  const reader = this.getReader()
  let done = false
  try {
    for (;;) {
      const step = await reader.read()
      if (step.done) {
        done = true
        return
      }
      yield step.value
    }
  } finally {
    if (!done) await reader.cancel().catch(() => undefined)
    reader.releaseLock()
  }
}
function withResolvers<T>(this: PromiseConstructor) {
  let resolve: (value: T | PromiseLike<T>) => void = () => undefined
  let reject: (reason?: unknown) => void = () => undefined
  const promise = new this<T>((yes, no) => {
    resolve = yes
    reject = no
  })
  return { promise, resolve, reject }
}
function canParse(url: string | URL, base?: string | URL): boolean {
  try {
    return new URL(url, base).href !== ''
  } catch {
    return false
  }
}
function transferToFixedLength(this: ArrayBuffer, length: number = this.byteLength): ArrayBuffer {
  const made = new ArrayBuffer(length)
  new Uint8Array(made).set(new Uint8Array(this, 0, Math.min(length, this.byteLength)))
  return made
}
function supply(owner: unknown, name: PropertyKey, value: unknown): void {
  if (typeof owner !== 'object' && typeof owner !== 'function') return
  if (owner === null || typeof Reflect.get(owner, name) === 'function') return
  Object.defineProperty(owner, name, { configurable: true, writable: true, value })
}
export function lay(scope: object = globalThis): void {
  const stream: unknown = Reflect.get(scope, 'ReadableStream')
  const shape: unknown = typeof stream === 'function' ? Reflect.get(stream, 'prototype') : null
  const buffer: unknown = Reflect.get(scope, 'ArrayBuffer')
  const bytes: unknown = typeof buffer === 'function' ? Reflect.get(buffer, 'prototype') : null
  supply(Reflect.get(scope, 'Promise'), 'withResolvers', withResolvers)
  supply(Reflect.get(scope, 'URL'), 'canParse', canParse)
  supply(shape, Symbol.asyncIterator, values)
  supply(shape, 'values', values)
  supply(bytes, 'transferToFixedLength', transferToFixedLength)
}
lay()
