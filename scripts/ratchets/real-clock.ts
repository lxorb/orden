import { matches, perTestFile } from '../per-file.mjs'

const CLOCK = /\bnew Date\(\)|\bDate\.now\(\)/g
const TODO = /tasks?|todo|occurrence|recurrence|agent-verbs/i

export const count = () =>
  perTestFile(
    (text: string) => matches(text, [CLOCK]),
    (path: string) => TODO.test(path),
  )
