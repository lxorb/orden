import { mount, unmount } from 'svelte'
import { expect, test, vi } from 'vitest'
import { settle } from '../../../../../test/effects/settle'

const asked = vi.hoisted(() => [] as string[])
const ALLOWANCE = { awakeS: 0, cpuS: 0, homeBytes: 0, egressBytes: 0 }
const MACHINE = {
  allowed: true,
  used: ALLOWANCE,
  limit: { awakeS: 3600, cpuS: 3600, homeBytes: 1e9, egressBytes: 1e9 },
  resetAt: 0,
  machine: {
    id: 'm1',
    state: 'asleep',
    held: false,
    host: 'hetzner',
    server: {
      type: 'cx43',
      location: 'fsn1',
      cores: 8,
      memoryGb: 16,
      diskGb: 160,
      price: 16.49,
      currency: 'EUR',
      spent: 7.31,
    },
    disk: { used: 1e9, total: 160e9 },
  },
}
vi.mock('../../../accounts/src/api', async (original) => {
  const { ApiError, ...rest } = await original<typeof import('../../../accounts/src/api')>()
  return {
    ...rest,
    ApiError,
    account: {
      me: 'token',
      user: null,
      spaces: [],
      forgetWithSession: () => undefined,
      askBeforeLeaving: () => undefined,
      holdsNoAccount: () => undefined,
    },
    request: (path: string) => {
      asked.push(path)
      if (path === '/v2/online/machine') return Promise.resolve(MACHINE)
      if (path === '/v2/online/terms') return Promise.resolve({ terms: [] })
      return Promise.reject(new ApiError(404, 'not here'))
    },
  }
})
const told = vi.hoisted(() => [] as string[])
vi.mock('../../../notify/src/api', async (original) => ({
  ...(await original<typeof import('../../../notify/src/api')>()),
  notify: (title: string, body: string) => void told.push(`${title}: ${body}`),
}))
const OnlinePane = (await import('./OnlinePane.svelte')).default
const { terminalCommands } = await import('../api')

test('Settings > Online terminal shows its one machine and asks for no machine to choose from (#2474)', async () => {
  const target = document.createElement('div')
  document.body.append(target)
  const pane = mount(OnlinePane, { target })
  await settle()
  await vi.waitFor(() => expect(target.textContent).toContain('CX43'))
  const row = target.querySelector('.online .orden-setting')
  expect(row?.textContent).toContain('Machine')
  expect(row?.textContent).toContain('Falkenstein')
  expect(row?.textContent).toMatch(/this\smonth/)
  expect([...(row?.querySelectorAll('button') ?? [])].map((one) => one.textContent.trim())).toEqual(['Start'])
  expect(target.querySelector('.picker')).toBe(null)
  expect(target.textContent).not.toMatch(/\b(Choose|Change|Resize)\b/)
  expect(asked.some((path) => path.includes('/v2/online/types'))).toBe(false)
  await unmount(pane)
  target.remove()
})
test('a machine that may not start says why, and goes on saying it once its state is read again', async () => {
  const target = document.createElement('div')
  document.body.append(target)
  const pane = mount(OnlinePane, { target })
  await vi.waitFor(() => expect(target.querySelector('.online button')?.textContent.trim()).toBe('Start'))
  asked.length = 0
  target.querySelector<HTMLButtonElement>('.online button')?.click()
  await vi.waitFor(() => expect(asked).toEqual(['/v2/online/machine/start', '/v2/online/machine']))
  await settle()
  expect(target.textContent).toContain('Online terminals are paused for now')
  await unmount(pane)
  target.remove()
})
test('a machine started from the palette that may not start says why', async () => {
  terminalCommands['terminal.machine-start']()
  await vi.waitFor(() => expect(told).toEqual(['Online terminal: Online terminals are paused for now']))
})
test('the disk is a quiet row of the Machine card, warning only when nearly full (lxorb/orden-issues#1917)', async () => {
  for (const [used, near] of [
    [1e9, false],
    [131e9, true],
  ] as const) {
    MACHINE.machine.disk = { used, total: 160e9 }
    const target = document.createElement('div')
    document.body.append(target)
    const pane = mount(OnlinePane, { target })
    await settle()
    const share = String(Math.round((used / 160e9) * 100))
    await vi.waitFor(() =>
      expect(target.querySelector('.disk [role="meter"]')?.getAttribute('aria-valuenow')).toBe(share),
    )
    const row = target.querySelector('.online .orden-setting')
    const disk = row?.querySelector('.name small.disk')
    expect(disk?.textContent).toMatch(/Disk\s*\S+\sGB \/ 160\sGB/)
    const bar = disk?.querySelector('.orden-meter[role="meter"]')
    expect(bar?.classList.contains('is-near')).toBe(near)
    expect(target.querySelectorAll('.orden-meter')).toHaveLength(1)
    expect(target.querySelector('.meter')).toBe(null)
    await unmount(pane)
    target.remove()
  }
})
