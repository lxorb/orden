import { describe, expect, it } from 'vitest'
import { configured } from '../src/names'

describe('the name and version the shell is built under', () => {
  it('come from the TAURI_CONFIG the core is built with, and only from what it really says', () => {
    const probe = '{"identifier":"so.orden.Orden.Electron.probe","version":"99.0.0"}'
    expect(configured(probe, 'identifier')).toBe('so.orden.Orden.Electron.probe')
    expect(configured(probe, 'version')).toBe('99.0.0')
    expect(configured(undefined, 'identifier')).toBeUndefined()
    expect(configured('', 'identifier')).toBeUndefined()
    expect(configured('{"identifier":7}', 'identifier')).toBeUndefined()
    expect(configured('{"identifier":""}', 'identifier')).toBeUndefined()
    expect(configured('not json', 'identifier')).toBeUndefined()
    expect(configured('null', 'version')).toBeUndefined()
  })
})
