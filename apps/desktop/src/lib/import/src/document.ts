import type { PandocPicture } from '@orden/contracts'
import { stemOf } from '@orden/markdown/shown'
import { invoke, isDesktop, dialogAnswer } from '../../platform/src/api'
import { busy } from '../../ui-kit/src/api'

export async function importDocument(): Promise<{
  name: string
  markdown: string
  pictures: PandocPicture[]
} | null> {
  if (!isDesktop) return null
  const { open } = await import('@tauri-apps/plugin-dialog')
  const given = await dialogAnswer()
  const picked = given
    ? await given(false)
    : await open({
        filters: [
          {
            name: 'Documents',
            extensions: ['docx', 'odt', 'rtf', 'epub', 'rst', 'textile', 'tex', 'html', 'opml', 'org'],
          },
        ],
      })
  if (typeof picked !== 'string') return null
  const { markdown, leftOut, pictures } = await invoke<{
    markdown: string
    leftOut: string | null
    pictures: PandocPicture[]
  }>('import_document', { path: picked })
  if (leftOut) busy.failed(leftOut)
  const last = picked.split(/[\\/]/).pop()
  const name = last === undefined ? 'Imported' : stemOf(last)
  return { name: `${name}.md`, markdown, pictures }
}
