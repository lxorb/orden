import { escapeAll } from '@orden/markdown/html'
import { wellFormed, written } from './xhtml'

export interface ImageOptions {
  mime: string
  scale?: number
  background: string
  pageHeight?: number | null
  quality?: number
  width?: number
}
const DEFAULT_WIDTH = 800
const DEFAULT_SCALE = 2
export interface Page {
  top: number
  height: number
}
export function pagesOf(totalHeight: number, pageHeight: number | null | undefined): Page[] {
  const total = Math.max(0, totalHeight)
  if (pageHeight === null || pageHeight === undefined || pageHeight <= 0 || total <= pageHeight) {
    return [{ top: 0, height: total }]
  }
  return Array.from({ length: Math.ceil(total / pageHeight) }, (_unused, index) => {
    const top = index * pageHeight
    return { top, height: Math.min(pageHeight, total - top) }
  })
}
interface Size {
  width: number
  height: number
  rem: string
}
export function svgOf(html: string, size: Size, background: string) {
  const page = wellFormed(html).documentElement
  const scheme = escapeAll(page.dataset.theme ?? 'light')
  return [
    `<svg xmlns="http://www.w3.org/2000/svg" data-theme="${scheme}" style="font-size: ${size.rem}" width="${size.width}" height="${size.height}" viewBox="0 0 ${size.width} ${size.height}">`,
    `<rect width="100%" height="100%" fill="${escapeAll(background)}" />`,
    '<foreignObject width="100%" height="100%">',
    written(page),
    '</foreignObject>',
    '</svg>',
  ].join('')
}
function svgUrl(svg: string): string {
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`
}
async function decoded(picture: HTMLImageElement): Promise<void> {
  await picture.decode().catch(() => undefined)
}
async function measured(html: string, width: number): Promise<Size> {
  const frame = document.createElement('iframe')
  frame.setAttribute('aria-hidden', 'true')
  frame.style.cssText = `position:fixed;left:-10000px;top:0;width:${width}px;height:100px;border:0;visibility:hidden;`
  try {
    await new Promise<void>((resolve) => {
      frame.addEventListener(
        'load',
        () => {
          resolve()
        },
        { once: true },
      )
      frame.srcdoc = html
      document.body.append(frame)
    })
    const inside = frame.contentDocument
    if (!inside) throw new Error('The note could not be laid out, so it cannot be pictured.')
    await inside.fonts.ready.catch(() => undefined)
    await Promise.all([...inside.images].map(decoded))
    const { scrollHeight, scrollWidth } = inside.documentElement
    return {
      width: Math.max(scrollWidth, width),
      height: Math.max(scrollHeight, inside.body.scrollHeight, 1),
      rem: getComputedStyle(inside.documentElement).fontSize,
    }
  } finally {
    frame.remove()
  }
}
const loadedPicture = (url: string): Promise<HTMLImageElement> =>
  new Promise((resolve, reject) => {
    const picture = new Image()
    picture.addEventListener('load', () => {
      resolve(picture)
    })
    picture.addEventListener('error', () => {
      reject(new Error('The note could not be drawn, because its markup did not parse as XML.'))
    })
    picture.src = url
  })
interface Paper {
  width: number
  scale: number
  background: string
  mime: string
  quality: number | undefined
}
async function bytesOf(canvas: HTMLCanvasElement, mime: string, quality: number | undefined): Promise<Uint8Array> {
  let picture: Blob | null
  try {
    picture = await new Promise<Blob | null>((resolve) => {
      canvas.toBlob(
        (made) => {
          resolve(made)
        },
        mime,
        quality,
      )
    })
  } catch (error) {
    throw new Error(
      'The note could not be saved as a picture, because something in it was loaded from outside the document.',
      { cause: error },
    )
  }
  if (!picture) throw new Error(`This browser cannot write a picture as ${mime}.`)
  return new Uint8Array(await picture.arrayBuffer())
}
async function pageBytes(drawing: HTMLImageElement, page: Page, paper: Paper): Promise<Uint8Array> {
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.round(paper.width * paper.scale))
  canvas.height = Math.max(1, Math.round(page.height * paper.scale))
  const context = canvas.getContext('2d')
  if (!context) throw new Error('This browser gave the export no canvas to draw the note on.')
  context.fillStyle = paper.background
  context.fillRect(0, 0, canvas.width, canvas.height)
  context.scale(paper.scale, paper.scale)
  context.drawImage(drawing, 0, -page.top)
  return bytesOf(canvas, paper.mime, paper.quality)
}
export async function toImages(html: string, options: ImageOptions): Promise<Uint8Array[]> {
  const laid = options.width ?? DEFAULT_WIDTH
  const still = html.replace(/^([\s\S]*?)<\/head>/, (_, head: string) => {
    const width = `<style>body { width: ${laid}px !important; }</style></head>`
    return head.replaceAll('@media screen', '@media print') + width
  })
  const size = await measured(still, laid)
  const drawing = await loadedPicture(svgUrl(svgOf(still, size, options.background)))
  const paper: Paper = {
    width: size.width,
    scale: options.scale ?? DEFAULT_SCALE,
    background: options.background,
    mime: options.mime,
    quality: options.quality,
  }
  const pages: Uint8Array[] = []
  for (const page of pagesOf(size.height, options.pageHeight)) {
    pages.push(await pageBytes(drawing, page, paper))
  }
  return pages
}
