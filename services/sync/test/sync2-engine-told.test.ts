import { expect, test } from 'vitest'
import { engineSpace } from './engine-kit'

const { at, device, passed } = engineSpace()
test('an app that asks the moment it is told of a change gets the words of it (lxorb/orden-issues#2499)', async () => {
  const mine = await device('laptop', { 'Plan.md': 'one\n' })
  const other = await device('phone')
  await passed(mine, other)
  await mine.disk.typed(`${mine.root}/Plan.md`, 'one\ntwo\n')
  await mine.engine.foreign(`${mine.root}/Plan.md`)
  await mine.engine.pass(at.space)
  let asking: Promise<unknown> | undefined
  const { env } = at
  const put = env.NOTES.put.bind(env.NOTES)
  env.NOTES.put = (async (...sent: Parameters<typeof put>) => {
    await asking
    return await put(...sent)
  }) as typeof put
  env.HUB = {
    idFromName: (name: string) => name,
    get: () => ({
      fetch: () => {
        asking ??= other.engine.pass(at.space)
        return Promise.resolve(new Response(null, { status: 204 }))
      },
    }),
  } as unknown as DurableObjectNamespace
  await at.rooms.settle()
  expect(asking).toBeDefined()
  await asking
  expect(await other.disk.read(`${other.root}/Plan.md`)).toBe('one\ntwo\n')
})
