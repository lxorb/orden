import { perTestFile } from '../test-files.mjs'

const QUOTED = /(['"])(?:\\.|(?!\1)[^\\\n])*\1|`(?:\\.|[^`\\])*`/g
const COMMENT = /\/\*[\s\S]*?\*\/|\/\/[^\n]*/g
const TICK = String.raw`await\s+(?:Promise\.resolve\([^()]*\)|null|undefined|void\s+0|0)\s*;?`
const HEAD = String.raw`\((?:[^()]|\([^()]*\))*\)`
const WAIT = new RegExp(
  String.raw`(?:${TICK}\s*){2,}|\b(?:for|while)\s*${HEAD}\s*\{?\s*${TICK}|\bdo\s*\{?\s*${TICK}`,
  'g',
)

export const ticks = (text: string): number => text.replace(QUOTED, "''").replace(COMMENT, '').match(WAIT)?.length ?? 0

export const count = (): Record<string, number> => perTestFile(ticks)
