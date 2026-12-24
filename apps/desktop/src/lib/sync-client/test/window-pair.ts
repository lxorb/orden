interface Line {
  onmessage: ((event: MessageEvent<unknown>) => void) | null
  postMessage(message: unknown): void
}
export function lineHub(): () => Line {
  const ends: Line[] = []
  return () => {
    const line: Line = {
      onmessage: null,
      postMessage: (message) => {
        for (const one of ends) {
          if (one !== line) one.onmessage?.({ data: message } as MessageEvent<unknown>)
        }
      },
    }
    ends.push(line)
    return line
  }
}
export function linePair(): [Line, Line] {
  const end = lineHub()
  return [end(), end()]
}
export function locksOf() {
  const holders = new Map<string, boolean>()
  const waiting = new Map<string, (() => void)[]>()
  const release = (name: string) => {
    holders.delete(name)
    waiting.get(name)?.shift()?.()
  }
  const manager = {
    request(name: string, ...rest: unknown[]) {
      const run = rest.at(-1) as (lock: unknown) => Promise<unknown> | undefined
      const options = (rest.length > 1 ? rest[0] : {}) as {
        ifAvailable?: boolean
        signal?: AbortSignal
      }
      if (options.ifAvailable && holders.get(name)) return Promise.resolve(run(null))
      return new Promise((resolve, reject) => {
        const go = () => {
          holders.set(name, true)
          void Promise.resolve(run({ name })).then((value) => {
            release(name)
            resolve(value)
          })
        }
        if (!holders.get(name)) {
          go()
          return
        }
        const queue = waiting.get(name) ?? []
        waiting.set(name, queue)
        queue.push(go)
        options.signal?.addEventListener('abort', () => {
          const at = queue.indexOf(go)
          if (at < 0) return
          queue.splice(at, 1)
          reject(new DOMException('gave up', 'AbortError'))
        })
      })
    },
    query: () =>
      Promise.resolve({
        held: [...holders.keys()].map((name) => ({ name })),
        pending: [...waiting].flatMap(([name, queue]) => queue.map(() => ({ name }))),
      }),
  } as unknown as LockManager
  return {
    manager,
    busy: (name: string) => holders.set(name, true),
    free: release,
  }
}
