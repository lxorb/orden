import { quietly } from '../../platform/src/api'
import { LanguageDescription, type LanguageSupport } from '@codemirror/language'
import { fenceLanguages } from '@orden/editor/languages'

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
