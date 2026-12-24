import { randomUUID } from 'node:crypto'
import { shaOf, type World } from './world.ts'

export interface Way {
  name: string
  people: readonly string[]
  before(world: World): Promise<unknown>
  go(world: World): Promise<unknown>
}
type Part = (world: World) => Promise<unknown>
const ways: Way[] = []
const way = (name: string, people: string, before: Part, go: Part) =>
  ways.push({ name, people: people.split(' '), before, go })
const PICTURE = '<svg xmlns="http://www.w3.org/2000/svg"><path d="M0 0"/></svg>'
const BYTES = 'the bytes of an attachment'
const OTHER = 'other bytes, for the same attachment'
async function plans(world: World): Promise<void> {
  await world.signIn('ann')
  await world.space('ann', 'Plans')
}
async function noted(world: World): Promise<void> {
  await plans(world)
  await world.note('ann', 'Plans', 'day.md', '# Day\none\n')
}
async function both(world: World): Promise<void> {
  await noted(world)
  await world.signIn('bea')
}
const share = (world: World, item = '') => `/v1/spaces/${world.id('Plans')}/share${item}`
const about = (world: World, path: string) => `?item=${world.id(path)}`
async function invited(world: World, role = 'write', item = ''): Promise<string> {
  await world.sure('ann', 'POST', `${share(world, '/invite')}${item}`, { email: 'bea@example.com', role })
  return /\/join\/([a-f0-9]+)/.exec(await world.lastMail('bea@example.com'))?.[1] ?? ''
}
async function joined(world: World, path?: string): Promise<void> {
  await both(world)
  await world.sure('bea', 'POST', `/v1/join/${await invited(world, 'write', path ? about(world, path) : '')}`)
}
async function linked(world: World, mode: string, item = ''): Promise<void> {
  const answer = await world.sure('ann', 'PUT', `${share(world, '/link')}${item}`, { role: 'write', mode })
  world.ids.link = /\/join\/([a-f0-9]+)/.exec((answer.link as { url: string }).url)?.[1] ?? ''
}
const ops = (world: World, who: string, list: object[]) =>
  world.ask(who, 'POST', `/v2/spaces/${world.id('Plans')}/ops`, {
    ops: list.map((one) => ({ seen: Number.MAX_SAFE_INTEGER, ...one })),
  })
async function filed(world: World): Promise<void> {
  await noted(world)
  await ops(world, 'ann', [])
  world.ids.hash = await world.blob('ann', BYTES, 'Plans')
  world.ids.paper = randomUUID()
  const create = { op: 'c1', t: 'create', id: world.ids.paper, kind: 'file', parent: null, name: 'paper.pdf' }
  await ops(world, 'ann', [{ ...create, hash: world.ids.hash }])
}
async function foldered(world: World): Promise<void> {
  await noted(world)
  world.ids.folder = randomUUID()
  world.ids.inside = randomUUID()
  await ops(world, 'ann', [
    { op: 'f1', t: 'mkdir', id: world.ids.folder, parent: null, name: 'Work' },
    { op: 'f2', t: 'create', id: world.ids.inside, kind: 'note', parent: world.ids.folder, name: 'in.md' },
  ])
}
async function typesTheCode(world: World, who: string, guest?: string): Promise<void> {
  const email = `${who}@example.com`
  const typed = async () => {
    const code = await world.codeFor(email)
    const { json } = await world.ask(null, 'POST', '/v1/auth/verify', { email, code, ...(guest && { guest }) })
    if (typeof json.token === 'string') world.tokens[who] = json.token
    return !!json.token
  }
  if (world.ids.typed && !(await typed())) await world.ask(null, 'POST', '/v1/auth/code', { email })
  world.ids.typed = 'once'
  if (!world.tokens[who] || guest) await typed()
}
const drop =
  (path: string): Part =>
  (world) =>
    world.ask('ann', 'DELETE', `/v1/notes/${world.id(path)}`)
way(
  'sign in for the first time',
  'ann',
  async (world) => {
    await world.sure(null, 'POST', '/v1/auth/code', { email: 'ann@example.com' })
  },
  (world) => typesTheCode(world, 'ann'),
)
way(
  'make a space',
  'ann',
  (world) => world.signIn('ann'),
  (world) => world.ask('ann', 'POST', '/v1/spaces', { name: 'Plans' }),
)
way('delete a space', 'ann', noted, (world) => world.ask('ann', 'DELETE', `/v1/spaces/${world.id('Plans')}`))
way(
  'restore a space',
  'ann',
  async (world) => {
    await noted(world)
    await world.sure('ann', 'DELETE', `/v1/spaces/${world.id('Plans')}`)
  },
  (world) => world.ask('ann', 'POST', `/v1/trash/spaces/${world.id('Plans')}/restore`),
)
way(
  'purge a space',
  'ann',
  async (world) => {
    await filed(world)
    await world.sure('ann', 'DELETE', `/v1/spaces/${world.id('Plans')}`)
  },
  (world) => world.ask('ann', 'DELETE', `/v1/trash/spaces/${world.id('Plans')}`),
)
way('write a new note', 'ann', plans, (world) =>
  world.ask('ann', 'POST', `/v1/spaces/${world.id('Plans')}/notes`, { path: 'day.md', content: '# Day\none\n' }),
)
way('save a note', 'ann', noted, (world) =>
  world.ask('ann', 'PUT', `/v1/notes/${world.id('day.md')}`, { content: '# Day\none\ntwo\n' }),
)
way('rename a note', 'ann', noted, (world) =>
  world.ask('ann', 'PUT', `/v1/notes/${world.id('day.md')}`, { path: 'night.md', content: '# Day\none\n' }),
)
way('delete a note', 'ann', noted, drop('day.md'))
way(
  'restore a note',
  'ann',
  async (world) => {
    await noted(world)
    await drop('day.md')(world)
  },
  (world) => world.ask('ann', 'POST', `/v1/trash/notes/${world.id('day.md')}/restore`),
)
way(
  'purge a note',
  'ann',
  async (world) => {
    await noted(world)
    await drop('day.md')(world)
  },
  (world) => world.ask('ann', 'DELETE', `/v1/trash/notes/${world.id('day.md')}`),
)
way(
  'empty the trash',
  'ann',
  async (world) => {
    await filed(world)
    await drop('day.md')(world)
    await ops(world, 'ann', [{ op: 'd1', t: 'delete', id: world.id('paper') }])
  },
  (world) => world.ask('ann', 'DELETE', '/v1/trash'),
)
way(
  'the night after two weeks in the trash',
  'ann',
  async (world) => {
    await filed(world)
    await drop('day.md')(world)
    await ops(world, 'ann', [{ op: 'd1', t: 'delete', id: world.id('paper') }])
    await world.ahead(15)
  },
  (world) => world.cron(),
)
way(
  'the night after two weeks of a deleted space',
  'ann bea',
  async (world) => {
    await joined(world)
    await world.sure('ann', 'DELETE', `/v1/spaces/${world.id('Plans')}`)
    await world.ahead(15)
  },
  (world) => world.cron(),
)
way(
  'make a folder and a note in it',
  'ann',
  async (world) => {
    await noted(world)
    world.ids.folder = randomUUID()
    world.ids.inside = randomUUID()
  },
  (world) =>
    ops(world, 'ann', [
      { op: 'f1', t: 'mkdir', id: world.id('folder'), parent: null, name: 'Work' },
      { op: 'f2', t: 'create', id: world.id('inside'), kind: 'note', parent: world.id('folder'), name: 'in.md' },
      { op: 'f3', t: 'move', id: world.id('day.md'), parent: world.id('folder') },
    ]),
)
way('rename a folder', 'ann', foldered, (world) =>
  ops(world, 'ann', [{ op: 'r1', t: 'rename', id: world.id('folder'), name: 'Home' }]),
)
way('delete a folder', 'ann', foldered, (world) =>
  ops(world, 'ann', [{ op: 'r1', t: 'delete', id: world.id('folder') }]),
)
way(
  'restore a folder',
  'ann',
  async (world) => {
    await foldered(world)
    await ops(world, 'ann', [{ op: 'r1', t: 'delete', id: world.id('folder') }])
  },
  (world) => world.ask('ann', 'POST', `/v1/trash/folders/${world.id('folder')}/restore`),
)
way(
  'purge a folder',
  'ann',
  async (world) => {
    await foldered(world)
    await ops(world, 'ann', [{ op: 'r1', t: 'delete', id: world.id('folder') }])
  },
  (world) => world.ask('ann', 'DELETE', `/v1/trash/folders/${world.id('folder')}`),
)
way('invite somebody to a space', 'ann bea', both, (world) =>
  world.ask('ann', 'POST', share(world, '/invite'), { email: 'bea@example.com', role: 'write' }),
)
way(
  'accept an invitation to a space',
  'ann bea',
  async (world) => {
    await both(world)
    world.ids.link = await invited(world)
  },
  (world) => world.ask('bea', 'POST', `/v1/join/${world.id('link')}`),
)
way(
  'accept an invitation to a note',
  'ann bea',
  async (world) => {
    await both(world)
    world.ids.link = await invited(world, 'write', about(world, 'day.md'))
  },
  (world) => world.ask('bea', 'POST', `/v1/join/${world.id('link')}`),
)
way('change what somebody may do', 'ann bea', joined, (world) =>
  world.ask('ann', 'PATCH', share(world, '/members/bea@example.com'), { role: 'read' }),
)
way('take somebody out', 'ann bea', joined, (world) =>
  world.ask('ann', 'DELETE', share(world, '/members/bea@example.com')),
)
way('leave a space', 'ann bea', joined, (world) => world.ask('bea', 'DELETE', share(world, '/me')))
way(
  'leave a note',
  'ann bea',
  (world) => joined(world, 'day.md'),
  (world) => world.ask('bea', 'DELETE', `/v1/shared/${world.id('day.md')}`),
)
way('make a link', 'ann', noted, (world) =>
  world.ask('ann', 'PUT', share(world, '/link'), { role: 'write', mode: 'open' }),
)
way(
  'take a link away with somebody waiting',
  'ann bea',
  async (world) => {
    await both(world)
    await linked(world, 'approval')
    await world.sure('bea', 'POST', `/v1/join/${world.id('link')}`)
  },
  (world) => world.ask('ann', 'DELETE', share(world, '/link')),
)
way(
  'join by an open link',
  'ann bea',
  async (world) => {
    await both(world)
    await linked(world, 'open')
  },
  (world) => world.ask('bea', 'POST', `/v1/join/${world.id('link')}`),
)
way(
  'ask to join by a link',
  'ann bea',
  async (world) => {
    await both(world)
    await linked(world, 'approval')
  },
  (world) => world.ask('bea', 'POST', `/v1/join/${world.id('link')}`),
)
way(
  'let somebody in who asked',
  'ann bea',
  async (world) => {
    await both(world)
    await linked(world, 'approval')
    await world.sure('bea', 'POST', `/v1/join/${world.id('link')}`)
  },
  (world) => world.ask('ann', 'POST', share(world, '/requests/bea@example.com')),
)
way(
  'turn away somebody who asked',
  'ann bea',
  async (world) => {
    await both(world)
    await linked(world, 'approval')
    await world.sure('bea', 'POST', `/v1/join/${world.id('link')}`)
  },
  (world) => world.ask('ann', 'DELETE', share(world, '/requests/bea@example.com')),
)
async function guested(world: World, mode: string): Promise<void> {
  await noted(world)
  await linked(world, mode, about(world, 'day.md'))
  const made = await world.sure(null, 'POST', `/v1/join/${world.id('link')}`, { name: 'Gus', device: 'phone' })
  world.tokens.gus = String(made.token)
  world.ids.gus = (made.guest as { id: string }).id
}
way(
  'open a note by its link as a guest',
  'ann',
  async (world) => {
    await noted(world)
    await linked(world, 'open', about(world, 'day.md'))
  },
  (world) => world.ask(null, 'POST', `/v1/join/${world.id('link')}`, { name: 'Gus', device: 'phone' }),
)
way(
  'ask for a note by its link as a guest',
  'ann',
  async (world) => {
    await noted(world)
    await linked(world, 'approval', about(world, 'day.md'))
  },
  (world) => world.ask(null, 'POST', `/v1/join/${world.id('link')}`, { name: 'Gus', device: 'phone' }),
)
way(
  'let a guest in',
  'ann',
  (world) => guested(world, 'approval'),
  (world) => world.ask('ann', 'POST', share(world, `/guests/${world.id('gus')}${about(world, 'day.md')}`)),
)
way(
  'take a guest out',
  'ann',
  (world) => guested(world, 'open'),
  (world) => world.ask('ann', 'DELETE', share(world, `/guests/${world.id('gus')}${about(world, 'day.md')}`)),
)
way(
  'sign in as somebody who was a guest',
  'ann gus',
  async (world) => {
    await guested(world, 'open')
    await world.sure(null, 'POST', '/v1/auth/code', { email: 'gus@example.com' })
    world.ids.guest = world.tokens.gus ?? ''
  },
  (world) => typesTheCode(world, 'gus', world.id('guest')),
)
const page = (world: World) => `/v1/spaces/${world.id('Plans')}/publish/${world.id('day.md')}`
way('publish a note', 'ann', noted, (world) => world.ask('ann', 'PUT', page(world), {}))
way(
  'publish a note again with other options',
  'ann',
  async (world) => {
    await noted(world)
    await world.sure('ann', 'PUT', page(world), {})
  },
  (world) => world.ask('ann', 'PUT', page(world), { options: { byline: true, indexed: true } }),
)
way(
  'take a page down',
  'ann',
  async (world) => {
    await noted(world)
    await world.sure('ann', 'PUT', page(world), {})
  },
  (world) => world.ask('ann', 'DELETE', page(world)),
)
way(
  'delete a note that is published',
  'ann',
  async (world) => {
    await noted(world)
    await world.sure('ann', 'PUT', page(world), {})
  },
  drop('day.md'),
)
way('send bytes', 'ann', plans, (world) => world.blob('ann', BYTES, 'Plans').catch(() => undefined))
way(
  'attach a file',
  'ann',
  async (world) => {
    await noted(world)
    world.ids.hash = await world.blob('ann', BYTES, 'Plans')
    world.ids.paper = randomUUID()
  },
  (world) =>
    ops(world, 'ann', [
      {
        op: 'c1',
        t: 'create',
        id: world.id('paper'),
        kind: 'file',
        parent: null,
        name: 'paper.pdf',
        hash: world.id('hash'),
      },
    ]),
)
way(
  'replace an attachment',
  'ann',
  async (world) => {
    await filed(world)
    world.ids.next = await world.blob('ann', OTHER, 'Plans')
  },
  (world) =>
    world.ask('ann', 'PUT', `/v2/files/${world.id('Plans')}/${world.id('paper')}`, {
      hash: world.id('next'),
      base: world.id('hash'),
    }),
)
way(
  'delete an attachment and purge it',
  'ann',
  async (world) => {
    await filed(world)
    await ops(world, 'ann', [{ op: 'd1', t: 'delete', id: world.id('paper') }])
  },
  (world) => world.ask('ann', 'DELETE', `/v1/trash/notes/${world.id('paper')}`),
)
way(
  'the bytes nothing uses, a month on',
  'ann',
  async (world) => {
    await filed(world)
    await ops(world, 'ann', [{ op: 'd1', t: 'delete', id: world.id('paper') }])
    await world.sure('ann', 'DELETE', `/v1/trash/notes/${world.id('paper')}`)
    await world.ahead(31)
  },
  (world) => world.cron(),
)
way('send a picture for a note', 'ann', plans, async (world) => {
  await world.ask('ann', 'PUT', `/v1/blobs/${shaOf(PICTURE)}?space=${world.id('Plans')}`, PICTURE, 'image/svg+xml')
})
async function codeToLeave(world: World): Promise<void> {
  await joined(world)
  await world.sure('ann', 'POST', '/v1/account/delete/code', {})
  const code = await world.codeFor('ann@example.com')
  world.ids.ticket = String((await world.sure('ann', 'POST', '/v1/account/delete/verify', { code })).ticket)
}
way('ask for the account to be deleted', 'ann bea', codeToLeave, (world) =>
  world.ask('ann', 'DELETE', '/v1/account', { ticket: world.id('ticket') }),
)
way(
  'the night an account is deleted',
  'bea',
  async (world) => {
    await codeToLeave(world)
    await world.sure('ann', 'DELETE', '/v1/account', { ticket: world.id('ticket') })
    await world.ahead(31)
    await world.signIn('bea')
  },
  (world) => world.cron(),
)
way(
  'the night a member’s account is deleted',
  'ann',
  async (world) => {
    await joined(world)
    await world.sure('bea', 'POST', '/v1/account/delete/code', {})
    const code = await world.codeFor('bea@example.com')
    const { ticket } = await world.sure('bea', 'POST', '/v1/account/delete/verify', { code })
    await world.sure('bea', 'DELETE', '/v1/account', { ticket })
    await world.ahead(31)
    await world.signIn('ann')
  },
  (world) => world.cron(),
)
way(
  'change the address',
  'ann bea',
  async (world) => {
    await joined(world)
    await world.sure('bea', 'POST', '/v1/account/addresses/code', { email: 'bea@work.example' })
    world.ids.code = await world.codeFor('bea@work.example')
  },
  (world) =>
    world.ask('bea', 'POST', '/v1/account/addresses', {
      email: 'bea@work.example',
      code: world.id('code'),
      as: 'primary',
    }),
)
way(
  'put the address back',
  'ann bea',
  async (world) => {
    await joined(world)
    await world.sure('bea', 'POST', '/v1/account/addresses/code', { email: 'bea@work.example' })
    const code = await world.codeFor('bea@work.example')
    await world.sure('bea', 'POST', '/v1/account/addresses', { email: 'bea@work.example', code, as: 'primary' })
    world.ids.undo = /\/undo\/([a-f0-9]+)/.exec(await world.lastMail('bea@example.com'))?.[1] ?? ''
  },
  (world) => world.ask(null, 'POST', `/v1/account/undo/${world.id('undo')}`),
)
way(
  'sign out everywhere else',
  'ann',
  async (world) => {
    await world.signIn('ann')
    await world.signIn('phone', 'ann@example.com')
  },
  (world) => world.ask('ann', 'DELETE', '/v1/sessions'),
)
export { ways }
