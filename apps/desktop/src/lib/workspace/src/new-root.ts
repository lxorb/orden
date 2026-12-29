import { unawaited } from '@orden/contracts'
import { account } from '../../accounts/src/api'
import { startup } from '../../launch/src/api'
import { log } from '../../platform/src/api'
import { notesOnly, protection } from '../../protect/src/api'
import { services } from './services'
import { workspace } from './workspace.svelte'

const unfetched = () => undefined
export function tidyRoot(root: string) {
  unawaited(
    startup.turn('index').then(() =>
      Promise.all([import('./setext'), import('./titles-moved')]).then(async ([{ dropSetext }, { moveTitles }]) => {
        const signedIn = () => !!account.signIn
        await dropSetext(workspace, root, signedIn).catch((error: unknown) => {
          log('error', `setext headings in ${root} not rewritten - ${String(error)}`)
        })
        await moveTitles(workspace, root, signedIn).catch((error: unknown) => {
          log('error', `titles in ${root} not moved out of the text - ${String(error)}`)
        })
      }, unfetched),
    ),
  )
  unawaited(
    Promise.all([import('./own-keys-moved'), account.looked]).then(
      ([{ moveOwnKeysSoon }]) => moveOwnKeysSoon(root, workspace, !!account.signIn),
      unfetched,
    ),
  )
  if (protection.any) void account.looked.then(() => notesOnly(root), unfetched)
  unawaited(Promise.all([import('./pictures-owed'), account.looked]).then(([{ carryOwed }]) => carryOwed(), unfetched))
  unawaited(
    Promise.all([import('./pictures-mended'), account.looked]).then(([{ mendPictures, mendWhenArrived }]) => {
      mendWhenArrived(workspace)
      return mendPictures(workspace, root).catch(unfetched)
    }, unfetched),
  )
  unawaited(services().warmSearch(root).catch(unfetched))
}
