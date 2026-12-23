import { isMobile, printsOut } from '../../platform/src/api'
import { type PaperInches, printInFrame, printOnPhone } from './frame'

export type Linking = (bytes: Blob) => string
export async function print(
  ofFrame: (link: Linking) => Promise<string | null>,
  ofPhone: () => Promise<{ html: string | Blob; page?: PaperInches | undefined } | null>,
): Promise<void> {
  if (isMobile || printsOut()) {
    const sheet = await ofPhone()
    if (sheet) await printOnPhone(sheet.html, sheet.page)
    return
  }
  const links: string[] = []
  const link = (bytes: Blob) => {
    const made = URL.createObjectURL(bytes)
    links.push(made)
    return made
  }
  try {
    const html = await ofFrame(link)
    if (html !== null) await printInFrame(html)
  } finally {
    for (const one of links) URL.revokeObjectURL(one)
  }
}
