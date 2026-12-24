import type { PickedFile } from '@orden/contracts'
import { stemOf } from '@orden/markdown/shown'
import { isDesktop, platform } from '../../platform/src/api'
import { safeName } from './names'
import { folderOfFormat, type FormatId } from './plan'
import { pickedFolder } from './sources'

const MACHINE_MADE = /^(applejournalentries|export|takeout|backup|notion|graph|roam|logseq|keep|archive)(?:[\s_-]+|$)/i
export function folderNameFor(picked: readonly PickedFile[], format: FormatId): string {
  if (format === 'todoist') return folderOfFormat(format)
  const first = picked[0]
  const named = pickedFolder(picked) ?? (picked.length === 1 && first ? stemOf(first.name) : '')
  const stripped = (format === 'obsidian' ? named : named.replace(MACHINE_MADE, '')).trim()
  const wordy = /\p{L}{2,}/u.test(stripped) && !/^[0-9a-f-]+$/i.test(stripped)
  return wordy ? safeName(stripped) : folderOfFormat(format)
}
export const onMac = (): boolean => isDesktop && platform() === 'macos'
