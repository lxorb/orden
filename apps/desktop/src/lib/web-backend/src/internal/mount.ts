import { busy } from '../../../ui-kit/src/api'
import { basename, inTurn, platform, windows } from '../../../platform/src/api'
import { folderBytes, formerGoes } from './bytes'
import { InternalFolder, type InternalWorld, type Reading } from './folder'
import { mountRoot } from './roots'
import { internalRows } from './rows'

let count = 0
const INDEX_TURN_AT_MOST = 10_000
export const foldsCase = () => ['windows', 'macos', 'ios', ''].includes(platform())
export const aloneWorld = (): InternalWorld => ({
  now: () => Date.now(),
  key: () => crypto.randomUUID(),
  foldsCase: foldsCase(),
  formerGoes,
})
export async function mountInternal(root: string, folder: string) {
  const opened = await InternalFolder.open(folder, folderBytes(folder), {
    ...aloneWorld(),
    exclusive: (name, then) => inTurn(() => name, then, INDEX_TURN_AT_MOST),
    windows,
  })
  const told = (now: Reading) => {
    if (now.kind === 'unreadable')
      busy.failed(`Cannot read ${basename(root)} right now. Nothing in it is changed until it can be.`)
  }
  told(opened.now)
  opened.readable(told)
  count += 1
  const web = `/internal-${String(count)}`
  return mountRoot({ root, web, folder: opened, rows: internalRows(opened, web), from: null })
}
