import { sayNotice } from '@orden/contracts'
import Copy from 'lucide/dist/esm/icons/copy.mjs'
import { pictureBytes, quietly } from '../../platform/src/api'
import type { MenuItem } from '../../ui-kit/src/api'

export async function copyPicture(url: string): Promise<void> {
  try {
    await navigator.clipboard.write([new ClipboardItem({ 'image/png': pngOf(url) })])
  } catch (error) {
    quietly(error)
    sayNotice('That picture could not be read.')
  }
}
export const copyPictureRow = (url: string): MenuItem => ({
  label: 'Copy picture',
  icon: Copy,
  run: () => void copyPicture(url),
})
async function pngOf(url: string): Promise<Blob> {
  const blob = await pictureBytes(url)
  if (!blob) throw new Error(`${url} could not be read`)
  return blob.type === 'image/png' ? blob : drawn(blob)
}
async function drawn(blob: Blob): Promise<Blob> {
  const url = URL.createObjectURL(blob)
  try {
    const image = new Image()
    image.src = url
    await image.decode()
    const canvas = document.createElement('canvas')
    canvas.width = image.naturalWidth
    canvas.height = image.naturalHeight
    canvas.getContext('2d')?.drawImage(image, 0, 0)
    return await new Promise((resolve, reject) => {
      canvas.toBlob((png) => (png ? resolve(png) : reject(new Error('the picture could not be drawn'))), 'image/png')
    })
  } finally {
    URL.revokeObjectURL(url)
  }
}
