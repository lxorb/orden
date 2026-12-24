import { account, api, type RemoteSpace, type SpaceSetup } from '../../accounts/src/api'
import { writeWhole } from '../../file-writes/src/api'
import { links } from '../../link-index/src/api'
import { isString, isVault, quietly, samePath, VAULT_MARK, vaultTemplates } from '../../platform/src/api'
import { workspace } from '../../workspace/src/api'

export async function adoptVault(
  root: string,
  remote: Pick<RemoteSpace, 'id' | 'role'> & Pick<SpaceSetup, 'vault'>,
): Promise<void> {
  const token = account.signIn
  let theirs = remote.vault
  if (theirs === undefined || !token) return
  const mine = (await isVault(root)) ? await vaultTemplates(root) : null
  if (remote.role !== 'read' && mine !== null && mine !== theirs && !theirs) {
    theirs = await api.saveSpacePart(token, remote.id, 'vault', { vault: mine }).then(
      ({ vault }) => (isString(vault) ? vault : mine),
      () => mine,
    )
  }
  if (!workspace.spaces.some((one) => samePath(one.root, root))) return
  if (theirs !== null && theirs !== mine) {
    await writeWhole(workspace, `${root}/${VAULT_MARK}`, JSON.stringify({ folder: theirs || undefined })).catch(quietly)
  }
  if (theirs !== null || mine !== null) await links.seeVault(root)
}
