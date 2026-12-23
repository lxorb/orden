import { expect, test } from 'vitest'

test('the start, the frame and who may pass it are all a phone app takes', async () => {
  expect(Object.keys(await import('../src/api')).sort()).toEqual(['PhoneApp', 'signedIn', 'startPhoneApp'])
})
