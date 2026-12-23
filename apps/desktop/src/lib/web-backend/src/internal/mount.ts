import { busy } from '../../../ui-kit/src/api'
import { basename, inTurn } from '../../../platform/src/api'
import { mountRows } from '../web/store'
import { folderBytes } from './bytes'
import { InternalFolder, type InternalWorld, type Reading } from './folder'
import { mountRoot } from './roots'
import { internalRows } from './rows'

let count = 0
const INDEX_TURN_AT_MOST = 10_000
function desktopWorld(foldsCase: boolean): InternalWorld {
  const world: InternalWorld = {
    now: () => Date.now(),
    key: () => crypto.randomUUID(),
    foldsCase,
    exclusive: (name, then) => inTurn(() => name, then, INDEX_TURN_AT_MOST),
  }
  if (typeof BroadcastChannel === 'function') {
    world.channel = (name, heard) => {
      const channel = new BroadcastChannel(name)
      channel.onmessage = (event: MessageEvent<unknown>) => heard(event.data)
      return { post: (message) => channel.postMessage(message), close: () => channel.close() }
    }
  }
  return world
}
export async function mountInternal(
  root: string,
  folder: string,
  { foldsCase }: { foldsCase: boolean },
): Promise<() => void> {
  const opened = await InternalFolder.open(folder, folderBytes(folder), desktopWorld(foldsCase))
  const told = (now: Reading) => {
    if (now.kind === 'unreadable')
      busy.failed(`Cannot read ${basename(root)} right now. Nothing in it is changed until it can be.`)
  }
  told(opened.now)
  opened.readable(told)
  const again = () => void opened.fresh().catch(() => undefined)
  window.addEventListener('focus', again)
  count += 1
  const web = `/internal-${String(count)}`
  const unmount = mountRows(web, internalRows(opened, web))
  const unroot = mountRoot({ root, web, folder: opened })
  return () => {
    window.removeEventListener('focus', again)
    unroot()
    unmount()
    opened.close()
  }
}
