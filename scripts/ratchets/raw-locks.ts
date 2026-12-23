import { matches, perFile } from '../per-file.mjs'

const SKIPPED =
  /\/(?:patches|linux|tests|drive)\/|\/crates\/base\/src\/(?:lib|one_app)\.rs$|\/src-tauri\/src\/scans\.rs$/
const TESTS = /#\[cfg\((?:all\()?test\b.*\]\n(?:pub(?:\(\w+\))? )?mod \w+ \{/
const REPLACE = 'pub fn replace(from: &Path, to: &Path) -> io::Result<()> {\n    fs::rename(from, to)?;'
const RAW = [
  /\bfs::rename\b|\bRwLock\b|\.try_lock\(\)/g,
  /\.lock\(\)\s*(?:\?|\.(?:ok|map|is_ok|is_err|unwrap|expect|and_then)\w*\()/g,
  /\b(?:Ok|Err)\([^()]*\)\s*=(?!>)[^;{]*\.lock\(\)/g,
]
const LOCK = /(?<!stdin\(\))\s*\.lock\(\)(?!\s*\.await)/g

export const seen = () => ['take a lock through orden_base::Held, replace a file through orden_base::carry::replace']
export const count = () =>
  perFile(
    ['apps/desktop/src-tauri/*.rs'],
    (text: string) => {
      const code = (text.split(TESTS)[0] ?? '').replace(REPLACE, '')
      return matches(code, code.includes('fn lock(&self)') ? RAW : [...RAW, LOCK])
    },
    (path: string) => !SKIPPED.test(path),
  )
