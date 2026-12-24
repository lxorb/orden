import { door } from '@orden/markdown/door'
import { account } from '../../accounts/src/api'
import { show, unshow } from '../../notify/src/api'
import { oneAtATime, retrying } from '../../platform/src/api'
import { people } from '../../profiles/src/api'
import { residency } from '../../quitting/src/api'
import { deviceActivity, hub } from '../../sync-client/src/api'
import { dndUntil, hush } from './hush.svelte'
import { ChatNotices, type NoticeWorld } from './notify'
import { inFront } from './on-screen'
import { chats } from './store.svelte'

const opening = () => import('./view/host-here').then(() => import('./view/open'))
const world: NoticeWorld = {
  me: () => chats.me,
  account: () => chats.accountId,
  chat(chat) {
    const entry = chats.entry(chat)
    if (!entry) return Promise.resolve(null)
    const space = account.spaces.find((one) => one.id === entry.space)?.name ?? null
    return Promise.resolve({
      place: entry.name ? `#${entry.name}` : space,
      members: entry.members,
      notify: entry.notify,
      mutedUntil: entry.mutedUntil,
      readSeq: entry.readSeq,
    })
  },
  authorOf: async (chat, message) => (await chats.message(chat, message))?.author ?? null,
  async nameOf(chat, who) {
    const [kind, id] = who.split(':')
    const known = kind === 'user' && id ? people.called(id, chats.entry(chat)?.space) : undefined
    if (known) return known
    return (await chats.members(chat)).find((one) => one.who === who)?.name ?? ''
  },
  chosen: () => ({
    hours: hush.hours,
    dndUntil: dndUntil(),
    previews: hush.previews,
    sound: hush.sound,
  }),
  active: () => deviceActivity().active,
  seen: inFront,
  now: () => Date.now(),
  show,
  unshow,
  open(chat, message) {
    const path = chats.entry(chat)?.path
    if (path) void opening().then(({ openChat }) => openChat(path, {}, message))
  },
  reply: (chat, body, parent, as) => chats.answer(chat, { body, account: as, ...(parent ? { parent } : {}) }),
  read: (chat, seq) => void chats.markRead(chat, seq),
}
const notices = new ChatNotices(world, () => ({
  hidden: 'New message',
  reply: 'Reply',
  send: 'Send',
}))
chats.heard((chat, messages) => {
  if (hub.leads) notices.arrived(chat, messages)
})
const ringing = door(async () => {
  const { reminders } = await import('./view/reminders.svelte')
  reminders.ringWith({
    leads: () => hub.leads,
    ring: (one) =>
      notices.ring({
        title: 'Reminder',
        body: one.line,
        tag: `reminder:${one.id}`,
        opened: () => world.open(one.chat, one.message),
      }),
  })
  return reminders
})
void ringing().catch(() => undefined)
const reminding = retrying(() => void remind())
const remind = oneAtATime(async () => {
  if (!chats.ready) return
  const told = await ringing()
    .then((one) => one.load())
    .catch(() => false)
  if (told) reminding.rest()
  else reminding.again()
})
hub.on('chats', () => void remind())
hub.opened(() => void remind())
let ready = false
account.forgetWithSession(() => {
  ready = false
  reminding.rest()
  notices.forget()
})
chats.watch(() => {
  residency.chats = chats.list.length > 0
  if (chats.ready && !ready) void remind()
  ready = chats.ready
  for (const entry of chats.list) notices.read(entry.id, entry.readSeq)
})
