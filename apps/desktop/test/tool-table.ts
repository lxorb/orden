import { readFileSync } from 'node:fs'
import { join } from 'node:path'

export const TOOL_TABLE: unknown = JSON.parse(
  readFileSync(join(import.meta.dirname, '../src-tauri/crates/ai/src/mcp/tools.json'), 'utf8'),
)
