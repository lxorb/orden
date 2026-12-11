import { busy } from '../../../ui-kit/src/api'
import { basename, inTurn, keep, storedText } from '../../../platform/src/api'
import { readsAsText } from '../web/commands'
import { mountRows } from '../web/store'
import { folderBytes } from './bytes'
import { type InternalBytes, InternalFolder, type InternalWorld, type Reading } from './folder'
import { mountRoot } from './roots'
import { internalRows } from './rows'

let count = 0
const INDEX_TURN_AT_MOST = 10_000
const NEWEST = 'orden:internal-index:'
function newestOf(folder: string): NonNullable<InternalWorld['newest']> {
  const name = `${NEWEST}${folder}`
  const read = () => Number(storedText(name)) || 0
  return {
    read,
    write: (gen) => {
      if (gen > read()) keep(name, String(gen))
    },
  }
}
function desktopWorld(folder: string, foldsCase: boolean): InternalWorld {
  const world: InternalWorld = {
    now: () => Date.now(),
    key: () => crypto.randomUUID(),
    foldsCase,
    newest: newestOf(folder),
  }
  world.exclusive = (name, then) => inTurn(() => name, then, INDEX_TURN_AT_MOST)
  if (typeof BroadcastChannel === 'function') {
    world.channel = (name, heard) => {
      const channel = new BroadcastChannel(name)
      channel.onmessage = (event: MessageEvent<unknown>) => {
        heard(event.data)
      }
      return {
        post: (message) => {
          channel.postMessage(message)
        },
        close: () => {
          channel.close()
        },
      }
    }
  }
  return world
}
export async function mountInternal(
  root: string,
  folder: string,
  how: { foldsCase: boolean; world?: InternalWorld; bytes?: InternalBytes },
): Promise<() => void> {
  const opened = await InternalFolder.open(
    folder,
    how.bytes ?? folderBytes(folder),
    how.world ?? desktopWorld(folder, how.foldsCase),
  )
  const told = (now: Reading) => {
    if (now.kind === 'unreadable')
      busy.failed(`Cannot read ${basename(root)} right now. Nothing in it is changed until it can be.`)
  }
  told(opened.now)
  opened.readable(told)
  count += 1
  const web = `/internal-${String(count)}`
  const unmount = mountRows(web, internalRows(opened, web, readsAsText))
  const unroot = mountRoot({ root, web, folder: opened })
  return () => {
    unroot()
    unmount()
    opened.close()
  }
}
