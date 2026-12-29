import { isMobile, mimeOfPath } from '../../platform/src/api'

export const PICTURES = 'image/*,.png,.jpg,.jpeg,.gif,.webp,.avif,.svg,.bmp,.heic,.heif'
const WRITTEN: Readonly<Record<string, string>> = {
  json: 'application/json',
  md: 'text/markdown',
  markdown: 'text/markdown',
  txt: 'text/plain',
  csv: 'text/csv',
  html: 'text/html',
  htm: 'text/html',
  zip: 'application/zip',
}
export function typesOf(accept: string): string | undefined {
  const types = new Set<string>()
  for (const one of accept.split(',').map((part) => part.trim())) {
    if (!one) continue
    const type = one.startsWith('.') ? (WRITTEN[one.slice(1).toLowerCase()] ?? mimeOfPath(one)) : one
    if (!type) return undefined
    types.add(type)
  }
  const any = 'image/*'
  const asked = [...types].filter((one) => one === any || !types.has(any) || !one.startsWith('image/'))
  return asked.length ? asked.join(',') : undefined
}
const SAME_ASKING = 1000
interface Asking {
  accept?: string
  multiple?: boolean
  camera?: boolean
  folder?: boolean
}
let asked: { at: number; files: Promise<File[]> } | null = null
export function chooseFiles(asking: Asking = {}): Promise<File[]> {
  if (typeof document === 'undefined') return Promise.resolve([])
  const now = performance.now()
  if (asked && now - asked.at < SAME_ASKING) return asked.files
  const files = opened(asking)
  const mine = { at: now, files }
  asked = mine
  void files.then(() => {
    if (asked === mine) asked = null
  })
  return files
}
function opened({ accept, multiple = false, camera = false, folder = false }: Asking) {
  return new Promise<File[]>((settle) => {
    const input = document.createElement('input')
    input.type = 'file'
    const types = accept !== undefined && isMobile ? typesOf(accept) : accept
    if (types !== undefined) input.accept = types
    input.multiple = multiple
    if (camera) input.capture = 'environment'
    input.webkitdirectory = folder
    Object.assign(input.style, { position: 'fixed', left: '-1000px', opacity: '0' })
    const answer = (files: File[]) => {
      input.remove()
      settle(files)
    }
    input.addEventListener('change', () => answer([...(input.files ?? [])]))
    input.addEventListener('cancel', () => answer([]))
    document.body.append(input)
    input.click()
  })
}
