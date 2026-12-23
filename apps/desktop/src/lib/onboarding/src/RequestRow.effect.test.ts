import { mount, unmount } from 'svelte'
import { expect, test, vi } from 'vitest'

const service = vi.hoisted(() => ({
  sent: [] as unknown[][],
  answers: [] as { resolve: (said: unknown) => void; reject: (error: Error) => void }[],
}))
vi.mock('../../accounts/src/api', async (original) => ({
  ...(await original<typeof import('../../accounts/src/api')>()),
  request: (...call: unknown[]) => {
    service.sent.push(call)
    return new Promise((resolve, reject) => service.answers.push({ resolve, reject }))
  },
}))
const { loadSetup } = await import('./api')
test('a request has its check mark only once the service kept it, and says the name and nothing else', async () => {
  localStorage.setItem('orden:setup', JSON.stringify({ step: 'browser', answers: {}, trail: ['browser'] }))
  const Setup = (await loadSetup()).default
  const target = document.createElement('div')
  document.body.append(target)
  const shown = mount(Setup, { target, intro: false })
  const labelled = (label: string) =>
    [...target.querySelectorAll('button')].find((one) => one.textContent.includes(label))
  const button = () => labelled('Request')
  const done = () => target.querySelector('[role="status"][aria-label="Done"]')
  labelled('Other')?.click()
  await vi.waitFor(() => expect(labelled('Orion')).toBeDefined())
  labelled('Orion')?.click()
  await vi.waitFor(() => expect(button()).toBeDefined())
  button()?.click()
  await vi.waitFor(() => expect(button()?.disabled).toBe(true))
  expect(done()).toBeNull()
  service.answers[0]?.reject(new Error('offline'))
  await vi.waitFor(() => expect(button()?.disabled).toBe(false))
  expect(done()).toBeNull()
  button()?.click()
  service.answers[1]?.resolve({ ok: true })
  await vi.waitFor(() => expect(done()).not.toBeNull())
  const said = ['/v1/feedback', { body: { text: 'Setup request: Orion' } }]
  expect(service.sent).toEqual([said, said])
  void unmount(shown)
  target.remove()
})
