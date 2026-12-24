import { envelopeIn, vaultMetaIn } from '../envelope'
import { EXPORT_FORMAT, isSealedExport } from '../export'
import { Collector, ImportError, folderPaths, jsonOf, recordOf, recordsOf } from './build'
import type { Imported } from './types'

export function parseOrden(text: string): Imported {
  if (isSealedExport(text)) {
    throw new ImportError('This export is sealed with a passphrase; open it with the passphrase first.')
  }
  const root = recordOf(jsonOf(text))
  if (root.format !== EXPORT_FORMAT) throw new ImportError('This is not an Orden Pass export.')
  if (root.version !== 1) throw new ImportError('This export is from a newer Orden.')
  const into = new Collector('Imported')
  for (const [index, raw] of recordsOf(root.vaults).entries()) {
    const meta = vaultMetaIn(raw.meta)
    const name = (meta?.name ?? '').trim() || `Vault ${String(index + 1)}`
    if (meta === null) into.skip('The vault could not be read; its items came in anyway.', name)
    const paths = folderPaths(meta?.folders, 'id', 'name', 'parent')
    for (const one of recordsOf(raw.items)) {
      const envelope = envelopeIn(one)
      if (envelope === null) {
        into.skip('The item could not be read.', recordOf(one.content).title)
        continue
      }
      const { content, trashed, folder, ...around } = envelope
      into.add(content, { ...around, trashed: trashed !== null, folder: paths.get(folder ?? '') }, name)
    }
  }
  return into.result()
}
