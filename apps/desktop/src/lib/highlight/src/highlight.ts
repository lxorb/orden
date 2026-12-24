import { quietly } from '../../platform/src/api'
import { LanguageDescription, type LanguageSupport } from '@codemirror/language'
import { CODE_PALETTE, type CodePalette } from '@orden/editor/code-theme'
import { fenceLanguages } from '@orden/editor/languages'
import { everySurface } from '@orden/themes/write'

export type Parser = LanguageSupport['language']['parser']
export async function loadParsers(names: Iterable<string>): Promise<Map<string, Parser>> {
  const parsers = new Map<string, Parser>()
  const known = await fenceLanguages()
  await Promise.all(
    [...new Set(names)].map(async (name) => {
      const description =
        LanguageDescription.matchLanguageName(known, name, true) ??
        LanguageDescription.matchFilename(known, `code.${name}`)
      if (!description) return
      const support = await description.load().catch(quietly)
      if (support) parsers.set(name, support.language.parser)
    }),
  )
  return parsers
}
export function paletteCss(palette: CodePalette): string {
  const colours: [string, string][] = [
    ['keyword', palette.keyword],
    ['string', palette.string],
    ['number', palette.number],
    ['comment', palette.comment],
    ['function', palette.function],
    ['type', palette.type],
    ['punctuation', palette.punctuation],
    ['property', palette.property],
    ['invalid', 'var(--danger)'],
    ['inserted', 'var(--success)'],
    ['deleted', 'var(--danger)'],
  ]
  return colours.map(([name, colour]) => `#write .hl-${name} { color: ${colour}; }`).join('\n')
}
const PALETTE_ID = 'orden-code-palette'
export function paintCodePalette() {
  let sheet = document.getElementById(PALETTE_ID)
  if (!sheet) {
    sheet = document.createElement('style')
    sheet.id = PALETTE_ID
    document.head.prepend(sheet)
  }
  sheet.textContent = everySurface(paletteCss(CODE_PALETTE))
}
