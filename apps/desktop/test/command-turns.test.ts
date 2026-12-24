import { providePort } from '@orden/contracts'
import { expect, onTestFinished, test } from 'vitest'
import { invoke, invokeArriving } from '../src/lib/platform/src/api'

test.each([
  ['invoke', invoke],
  ['invokeArriving', invokeArriving],
])(
  'a command by %s is sent at once, or with ORDEN_COMMAND_TURNS set only after that many microtasks',
  async (_, send) => {
    const sent: string[] = []
    onTestFinished(
      providePort('backend.web', {
        invoke: <T>(command: string) => {
          sent.push(command)
          return Promise.resolve(undefined as T)
        },
      }),
    )
    const answered = send('web_zoom', { tab: 'a', factor: 1 })
    expect(sent).toEqual(process.env.ORDEN_COMMAND_TURNS ? [] : ['web_zoom'])
    await answered
    expect(sent).toEqual(['web_zoom'])
  },
)
