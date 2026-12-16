interface Asking {
  name: string
  run: (lock: Lock | null) => unknown
  done: (value: unknown) => void
  fail: (error: unknown) => void
}
const aborted = (why: string) => new DOMException(why, 'AbortError')
export function fakeLocks(): LockManager {
  const held = new Map<string, Asking>()
  const waiting: Asking[] = []
  const free = (one: Asking) => {
    if (held.get(one.name) !== one) return
    held.delete(one.name)
    const next = waiting.find((other) => other.name === one.name)
    if (next) grant(waiting.splice(waiting.indexOf(next), 1)[0] ?? next)
  }
  const grant = (one: Asking) => {
    held.set(one.name, one)
    const ran = Promise.resolve().then(() => one.run({ name: one.name, mode: 'exclusive' }))
    ran.then(
      (value) => {
        free(one)
        one.done(value)
      },
      (error: unknown) => {
        free(one)
        one.fail(error)
      },
    )
  }
  const request = (name: string, ...rest: unknown[]) =>
    new Promise((done, fail) => {
      const one: Asking = { name, run: rest.at(-1) as Asking['run'], done, fail }
      const how = (rest.length > 1 ? rest[0] : {}) as LockOptions
      const was = held.get(name)
      if (how.signal?.aborted) {
        fail(aborted('the wait was called off'))
      } else if (how.steal || (!was && !waiting.some((other) => other.name === name))) {
        if (was) held.delete(name)
        was?.fail(aborted('the lock was stolen'))
        grant(one)
      } else if (how.ifAvailable) {
        Promise.resolve()
          .then(() => one.run(null))
          .then(done, fail)
      } else {
        waiting.push(one)
        how.signal?.addEventListener('abort', () => {
          if (!waiting.includes(one)) return
          waiting.splice(waiting.indexOf(one), 1)
          fail(aborted('the wait was called off'))
        })
      }
    })
  const shown = (one: Asking) => ({ name: one.name, mode: 'exclusive', clientId: 'here' })
  const query = () => Promise.resolve({ held: [...held.values()].map(shown), pending: waiting.map(shown) })
  return { request, query } as unknown as LockManager
}
