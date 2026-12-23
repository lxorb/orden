import { type Canvas, type CanvasNode, isPage, type PageNode, readCanvas, writeCanvas } from '@orden/markdown/canvas'
import { holderOf, pagesFromPdf, pagesOf, paperOf } from '@orden/markdown/pages'
import { folderOf, nameOf, placesOf, samePath, joinPath, type Standing } from '../../platform/src/api'
import { shownName } from '@orden/markdown/note-name'

type Sizes = (path: string) => Promise<{ width: number; height: number }[]>
async function sized(pdf: string, sizes: Sizes): Promise<{ width: number; height: number }[]> {
  const all = await sizes(pdf)
  if (!all.length) throw new Error(`${pdf} has no pages`)
  return all
}
export interface Turning {
  root: string | null
  stands(path: string): Promise<Standing>
  read(path: string): Promise<string | null>
  make(path: string, text: string): Promise<boolean>
  move(from: string, to: string): Promise<void>
  discard(path: string): Promise<void>
  sizes: Sizes
}
export async function asPageNote(pdf: string, how: Turning): Promise<string> {
  const holder = holderOf(pdf)
  if (holder && (await how.stands(holder)) === 'there') return holder
  const wanted = holder ?? pdf.replace(/\.pdf$/i, '.pages')
  if (!holder && (await how.stands(wanted)) === 'there' && (await movedIn(pdf, wanted, how))) return wanted
  const sizes = await sized(pdf, how.sizes)
  const make = (note: string) => how.make(note, writeCanvas(pagesFromPdf(nameOf(paperOf(note)), sizes)))
  if (holder) {
    await make(holder)
    return holder
  }
  const note = await madeUnder(wanted, how, make)
  const paper = paperOf(note)
  try {
    await how.move(pdf, paper)
  } catch (error) {
    if ((await how.stands(pdf)) === 'there') await how.discard(note).catch(() => undefined)
    else if ((await how.stands(paper)) === 'there') return note
    throw error
  }
  return note
}
export async function noteHolding(pdf: string, how: Pick<Turning, 'root' | 'stands' | 'read'>): Promise<string | null> {
  const holder = holderOf(pdf)
  if (holder) return (await how.stands(holder)) === 'there' ? holder : null
  const note = pdf.replace(/\.pdf$/i, '.pages')
  if ((await how.stands(note)) !== 'there' || (await how.stands(paperOf(note))) !== 'gone') return null
  const text = await how.read(note)
  return text !== null && besideIts(text, note, pdf, how.root) ? note : null
}
export const asItself = async (pdf: string, sizes: Sizes): Promise<string> =>
  writeCanvas(pagesFromPdf(nameOf(pdf), await sized(pdf, sizes)))
export const asDraft = async (pdf: string, sizes: Sizes): Promise<string> =>
  writeCanvas(pagesFromPdf(pdf, await sized(pdf, sizes)))
export function paperOutside(text: string, inSpace: (path: string) => boolean): string | null {
  let pages
  try {
    pages = pagesOf(readCanvas(text))
  } catch {
    return null
  }
  const file = pages.find((page) => page.file && isAbsolute(page.file))?.file
  return file && !inSpace(file) ? file : null
}
export function paperNamed(canvas: Canvas, from: string, name: string): Canvas {
  const held = (node: CanvasNode): node is PageNode => isPage(node) && !!node.file && samePath(node.file, from)
  if (!canvas.nodes.some(held)) return canvas
  return {
    ...canvas,
    nodes: canvas.nodes.map((node) => (held(node) ? { ...node, file: name } : node)),
  }
}
function isAbsolute(path: string): boolean {
  return /^[/\\]/.test(path) || /^[A-Za-z]:/.test(path)
}
export async function adoptBeside(note: string, how: Turning): Promise<boolean> {
  const pdf = note.replace(/\.pages$/i, '.pdf')
  return (await how.stands(pdf)) === 'there' && (await movedIn(pdf, note, how))
}
async function movedIn(pdf: string, note: string, how: Turning): Promise<boolean> {
  if ((await how.stands(paperOf(note))) !== 'gone') return false
  const text = await how.read(note)
  if (text === null || !besideIts(text, note, pdf, how.root)) return false
  await how.move(pdf, paperOf(note))
  return true
}
function besideIts(text: string, note: string, pdf: string, root: string | null): boolean {
  let pages
  try {
    pages = pagesOf(readCanvas(text))
  } catch {
    return false
  }
  return (
    pages.length > 0 &&
    pages.every((page) => !!page.file && placesOf(page.file, note, root).some((one) => samePath(one, pdf)))
  )
}
const MOST_TRIED = 1000
async function madeUnder(wanted: string, how: Turning, make: (note: string) => Promise<boolean>): Promise<string> {
  const folder = folderOf(wanted)
  const stem = shownName(nameOf(wanted))
  for (let counter = 1; counter <= MOST_TRIED; counter += 1) {
    const name = counter === 1 ? `${stem}.pages` : `${stem} ${String(counter)}.pages`
    const path = folder ? joinPath(folder, name) : name
    if ((await how.stands(paperOf(path))) === 'gone' && (await make(path))) return path
  }
  throw new Error(`no name is free for ${wanted}`)
}
