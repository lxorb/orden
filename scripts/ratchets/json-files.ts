import { matches, perFile } from '../per-file.mjs'

const SKIPPED = /\/(?:patches|tests)\/|\/crates\/base\/src\/kept\.rs$/
const READS = /\bserde_json::from_(?:str|slice|reader)\b/g
const WRITES =
  /\b(?:write_atomically|write_privately|write_in_place|fs::write|fs::rename|File::create|added_to|open_again|draft_file|lock_file)\b/
const TESTS = /#\[cfg\(test\)\]\n(?:pub(?:\(\w+\))? )?mod /

export const count = () =>
  perFile(
    ['apps/desktop/src-tauri/*.rs'],
    (text: string) => {
      const code = text.split(TESTS)[0] ?? ''
      return WRITES.test(code) ? matches(code, [READS]) : 0
    },
    (path: string) => !SKIPPED.test(path),
  )
