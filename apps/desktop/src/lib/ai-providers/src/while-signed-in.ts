import { account } from '../../accounts/src/api'

const stoppers = new Set<AbortController>()
account.forgetWithSession(() => {
  for (const one of stoppers) one.abort(new DOMException('Stopped', 'AbortError'))
})
export async function whileSignedIn<T>(asked: AbortSignal | undefined, work: (signal: AbortSignal) => Promise<T>) {
  const stopper = new AbortController()
  const stop = () => stopper.abort(asked?.reason)
  if (asked?.aborted) stop()
  asked?.addEventListener('abort', stop, { once: true })
  stoppers.add(stopper)
  try {
    return await work(stopper.signal)
  } finally {
    stoppers.delete(stopper)
    asked?.removeEventListener('abort', stop)
  }
}
