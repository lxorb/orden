import './lib/backend-ports'
import './lib/sync-base-ports'
import './lib/no-workspace-ports'
import '@orden/themes'
import { account } from './lib/accounts/src/api'
import { ChatNav, hostFor, loadChatApp, watchHanded, watchPhone } from './lib/chat-app/src/api'
import { clearPushed, clearWhenLeaving, watchPush, watchTaken } from './lib/chat-push/src/api'
import {
  chatFiles,
  chatHosting,
  chatsOnAccount,
  chatStore,
  dndUntil,
  hush,
  loadBlocked,
  loadChatsPanel,
  loadChatTab,
  loadKept,
  takeOldShares,
  wakeChats,
} from './lib/chats-client/src/api'
import { hub } from './lib/hub/src/api'
import { startPhoneApp } from './lib/phone-app/src/api'
import { telling } from './lib/platform/src/api'

async function load() {
  hub.start()
  const nav = new ChatNav()
  const [{ default: ChatApp }, { hostChats }, { chats }, panel, tab, blocked, remote, kept] = await Promise.all([
    loadChatApp(),
    chatHosting(),
    chatStore(),
    loadChatsPanel(),
    loadChatTab(),
    loadBlocked(),
    chatsOnAccount(),
    loadKept(),
    takeOldShares().then(wakeChats),
  ])
  const writes = (space: string) => account.spaces.some((one) => one.id === space && one.role !== 'read')
  hostChats(
    hostFor(nav, () => chats.list, writes, { makeIn: remote.makeIn, rename: remote.rename, remove: remote.remove }),
  )
  watchHanded(nav, chats, async (...what) => (await chatFiles()).sendFiles(...what))
  watchPush('chat')
  clearWhenLeaving()
  watchTaken(
    () => chats.ready,
    (chat, seq) => void chats.markRead(chat, seq),
  )
  watchPhone(nav, {
    quiet: () => ({ hours: hush.hours, dndUntil: dndUntil(), previews: hush.previews, sound: hush.sound }),
    tell: telling('pushQuiet'),
    clear: clearPushed,
  })
  if (__DRIVEABLE__) Object.assign(window, { ordenApp: { account, nav, chats } })
  const parts = { Blocked: blocked.default, ChatsPanel: panel.default, ChatTab: tab.default, Kept: kept.default }
  return [ChatApp, { nav, quiet: hush, parts }] as const
}
await startPhoneApp(load)
