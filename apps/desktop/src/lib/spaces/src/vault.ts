import { account, type RemoteSpace, request } from '../../accounts/src/api'
import { writeWhole } from '../../file-writes/src/api'
import { links } from '../../link-index/src/api'
import { isVault, quietly, samePath, VAULT_MARK, vaultTemplates } from '../../platform/src/api'
import { workspace } from '../../workspace/src/api'

export async function adoptVault(root: string, remote: RemoteSpace): Promise<void> {
  const token = account.signIn
  let theirs = remote.vault
  if (theirs === undefined || !token) return
  const mine = (await isVault(root)) ? await vaultTemplates(root) : null
  if (remote.role !== 'read' && mine !== null && mine !== theirs && !theirs) {
    const sent = { method: 'PUT', token, body: { vault: mine } } as const
    theirs = await request<{ vault: string }>(`/v1/spaces/${remote.id}/vault`, sent).then(
      (kept) => kept.vault,
      () => mine,
    )
  }
  if (!workspace.spaces.some((one) => samePath(one.root, root))) return
  if (theirs !== null && theirs !== mine) {
    await writeWhole(workspace, `${root}/${VAULT_MARK}`, JSON.stringify({ folder: theirs || undefined })).catch(quietly)
  }
  if (theirs !== null || mine !== null) await links.seeVault(root)
}
