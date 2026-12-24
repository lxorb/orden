import { found, log } from '../../platform/src/api'

export async function untilRead<T>(read: () => Promise<T>, wanted: () => boolean): Promise<T | undefined> {
  const kept = await found<{ value?: T }>(() =>
    read().then(
      (value) => ({ value }),
      (error: unknown) => {
        log('warn', `chats: what this device holds could not be read: ${String(error)}`)
        return wanted() ? null : {}
      },
    ),
  )
  return kept?.value
}
