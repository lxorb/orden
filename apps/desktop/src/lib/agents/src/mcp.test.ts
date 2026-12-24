import { describe, expect, it } from 'vitest'
import { mcpLine } from './mcp'

describe('the line that adds Orden to a client', () => {
  it('names the installed exe in quotes on Windows, at user scope', () => {
    expect(mcpLine('C:\\Users\\me\\AppData\\Local\\Orden\\orden.exe', 'claude-code')).toBe(
      'claude mcp add --scope user orden -- "C:\\Users\\me\\AppData\\Local\\Orden\\orden.exe" mcp',
    )
    expect(mcpLine('C:\\Program Files\\Orden\\orden.exe', 'codex')).toBe(
      'codex mcp add orden -- "C:\\Program Files\\Orden\\orden.exe" mcp',
    )
  })
  it('quotes a path elsewhere only when the shell would split it', () => {
    expect(mcpLine('/usr/bin/orden', 'claude-code')).toBe('claude mcp add --scope user orden -- /usr/bin/orden mcp')
    expect(mcpLine('/Applications/Orden.app/Contents/MacOS/orden', 'codex')).toBe(
      'codex mcp add orden -- /Applications/Orden.app/Contents/MacOS/orden mcp',
    )
    expect(mcpLine("/home/a/Apps/Emil's Orden.AppImage", 'claude-code')).toBe(
      "claude mcp add --scope user orden -- '/home/a/Apps/Emil'\\''s Orden.AppImage' mcp",
    )
  })
  it('is an entry for a client configured by file', () => {
    expect(JSON.parse(mcpLine('C:\\Orden\\orden.exe', 'other'))).toEqual({
      mcpServers: { orden: { command: 'C:\\Orden\\orden.exe', args: ['mcp'] } },
    })
  })
})
