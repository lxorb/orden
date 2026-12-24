import { account, api, type RemoteSpace, type SpaceSetup } from '../../accounts/src/api'
import { writeWhole } from '../../file-writes/src/api'
import { links } from '../../link-index/src/api'
import { isString, isVault, quietly, samePath, VAULT_MARK, vaultTemplates } from '../../platform/src/api'
import { workspace } from '../../workspace/src/api'

export async function adoptVault(
  root: string,
  remote: Pick<RemoteSpace, 'id' | 'role'> & Pick<SpaceSetup, 'vault'>,
): Promise<boolean> {
  const token = account.signIn
  let theirs = remote.vault
  let told = true
  if (theirs === undefined || !token) return told
  const mine = (await isVault(root)) ? await vaultTemplates(root) : null
  if (remote.role !== 'read' && mine !== null && mine !== theirs && !theirs) {
    theirs = await api.saveSpacePart(token, remote.id, 'vault', { vault: mine }).then(
      ({ vault }) => (isString(vault) ? vault : mine),
      (error: unknown) => {
        quietly(error)
        told = false
        return mine
      },
    )
  }
  if (!workspace.spaces.some((one) => samePath(one.root, root))) return told
  if (theirs !== null && theirs !== mine) {
    await writeWhole(workspace, `${root}/${VAULT_MARK}`, JSON.stringify({ folder: theirs || undefined })).catch(quietly)
  }
  if (theirs !== null || mine !== null) await links.seeVault(root)
  return told
}
