import { matches, perFile } from '../per-file.mjs'

const SHARED = 'scripts/native_app.py'
const PAGE_SCRIPT = /<script\b(?:(?!<\/script>|\.eval\(|\bdef\s)[\s\S])*<\/script>/g
const OWN = [
  /\.click(?:\(\s*\)|\.(?:call|apply)\()/g,
  /\bnew\s+(?:window\.)?(?:Mouse|Pointer)Event\s*\(/g,
  /\bnew\s+(?:window\.)?Event\s*\(\s*['"](?:click|(?:mouse|pointer)(?:down|up))['"]/g,
  /\bInput\.dispatchMouseEvent\b/g,
  /\bCGEventCreateMouseEvent\b/g,
  /\bmouse_event\s*\(/g,
  /(?<!class\s+)\b_?MOUSEINPUT\s*\(/g,
  /\b(?:Post|Send)MessageW?\s*\([^\n]*\bWM_[LMR]BUTTON(?:DOWN|UP)\b/g,
  /\bfake_input\s*\([^\n]*\b(?:Button|Motion)/g,
  /\bxdo\w*\b[^\n]*["'](?:click|mousedown|mouseup|mousemove)["']/gi,
]

export const presses = (text: string): number => matches(text.replace(PAGE_SCRIPT, ''), OWN)

export const count = () => perFile(['scripts/*.py'], presses, (path: string) => path !== SHARED)
