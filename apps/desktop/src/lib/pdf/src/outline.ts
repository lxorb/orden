import { quietly } from '../../platform/src/api'
import type { PDFDocumentProxy } from 'pdfjs-dist'
import { paperOfDest } from './links'

export interface PdfHeading {
  title: string
  page: number
  level: number
}
const MOST = 2000
interface Item {
  title: string
  dest: string | unknown[] | null
  items: Item[]
}
type Reading = Pick<PDFDocumentProxy, 'getOutline' | 'getDestination' | 'getPageIndex'>
export async function readOutline(doc: Reading): Promise<PdfHeading[]> {
  const top = ((await doc.getOutline().catch(quietly)) ?? []) as Item[]
  const out: PdfHeading[] = []
  const walk = async (items: readonly Item[], level: number) => {
    for (const item of items) {
      if (out.length >= MOST) return
      const page = await paperOfDest(doc, item.dest)
      const title = item.title.trim()
      if (page !== null && title) out.push({ title, page, level })
      if (item.items.length) await walk(item.items, level + 1)
    }
  }
  await walk(top, 0)
  return out
}
export const sameOutline = (one: readonly PdfHeading[], two: readonly PdfHeading[]): boolean =>
  JSON.stringify(one) === JSON.stringify(two)
