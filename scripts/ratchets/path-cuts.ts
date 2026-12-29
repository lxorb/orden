import { matches, perFile } from '../per-file.mjs'

const CUT = String.raw`[\w.()]+\.slice\(\s*(?:\w+\.)*(?:from|was|path|root|base|folder|source|inside)\.length\s*\)`
const REROOTED = [new RegExp(String.raw`\$\{[^{}]+\}\$\{${CUT}\}`, 'g'), new RegExp(String.raw`[\w)] \+ ${CUT}`, 'g')]

export const cuts = (text: string): number => matches(text, REROOTED)

export const count = () =>
  perFile(
    ['apps/desktop/src/lib/*.ts', 'apps/desktop/src/lib/*.svelte'],
    cuts,
    (path: string) => !/\.(?:test|long)\.ts$|\/tests?\//.test(path),
  )
