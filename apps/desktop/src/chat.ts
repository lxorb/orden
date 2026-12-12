import './lib/backend-ports'
import './lib/sync-base-ports'
import './lib/no-workspace-ports'
import '@orden/themes'
import { mount } from 'svelte'
import { account } from './lib/accounts/src/api'
import { ChatNav, hostFor, loadChatApp, watchHanded, watchOutbox, watchPhone } from './lib/chat-app/src/api'
import { clearPushed, clearWhenLeaving, tellQuiet, watchPush, watchTaken } from './lib/chat-push/src/api'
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
  unlessOtherAccount,
  wakeChats,
} from './lib/chats-client/src/api'
import { hub } from './lib/hub/src/api'
import { startup } from './lib/launch/src/api'
import { followAccountLook } from './lib/look-sync/src/api'
import { handOutDownloads, markPainted } from './lib/platform/src/api'
import { loadSignIn } from './lib/sign-in/src/api'
import { theme } from './lib/theme/src/api'
import { viewport } from './lib/ui-kit/src/api'

viewport.start()
handOutDownloads()
theme.init()
void followAccountLook()
void account.restore()
hub.start()
const target = document.getElementById('app')
if (!target) throw new Error('chat.html has no #app to mount into')
const nav = new ChatNav()
const [{ default: ChatApp }, { hostChats }, { chats }, panel, tab, signIn, blocked, remote, kept] = await Promise.all([
  loadChatApp(),
  chatHosting(),
  chatStore(),
  loadChatsPanel(),
  loadChatTab(),
  loadSignIn(),
  loadBlocked(),
  chatsOnAccount(),
  loadKept(),
  wakeChats(),
])
const writes = (space: string) => account.spaces.some((one) => one.id === space && one.role !== 'read')
hostChats(
  hostFor(nav, () => chats.list, writes, { makeIn: remote.makeIn, rename: remote.rename, remove: remote.remove }),
)
const sharing = {
  get list() {
    return chats.list
  },
  get ready() {
    return chats.ready
  },
  post: (chat: string, draft: Parameters<typeof chats.post>[1]) => chats.post(chat, draft),
  answer: (chat: string, draft: Parameters<typeof chats.post>[1]) =>
    chats.post(chat, draft).then(
      () => true,
      (error: unknown) => {
        unlessOtherAccount(error)
        return false
      },
    ),
  refOf: (file: File) => chatFiles().then((one) => one.refOf(file)),
}
watchHanded(nav, sharing)
watchOutbox(sharing)
watchPush('chat')
clearWhenLeaving()
watchTaken((chat, seq) => void chats.markRead(chat, seq))
watchPhone(nav, {
  quiet: () => ({ hours: hush.hours, dndUntil: dndUntil(), previews: hush.previews, sound: hush.sound }),
  tell: (quiet) => void tellQuiet(quiet),
  clear: (chat) => void clearPushed(chat),
})
if (__DRIVEABLE__) Object.assign(window, { ordenApp: { account, nav, chats } })
const app = mount(ChatApp, {
  target,
  props: {
    nav,
    quiet: hush,
    parts: {
      Blocked: blocked.default,
      ChatsPanel: panel.default,
      ChatTab: tab.default,
      Kept: kept.default,
      SignIn: signIn.default,
    },
  },
})
markPainted('shell painted')
void startup.shown()
export default app
