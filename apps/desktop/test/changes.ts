import type { Make } from '../src/lib/file-writes/src/api'

export const changesIn = (files: Map<string, string>, changed: string[] = []) => ({
  changeText: (_ws: unknown, path: string, make: Make) => {
    const before = files.get(path)
    const said = before === undefined ? null : make(before, (_was, edits) => [...edits])
    const after = typeof said === 'string' ? said : (before ?? '')
    if (typeof said === 'string' && said !== before) {
      files.set(path, said)
      changed.push(path)
    }
    return Promise.resolve({
      kind: said === null ? ('left' as const) : ('written' as const),
      before: before ?? '',
      after,
      back: [],
      why: '',
    })
  },
  writeWhole: (_ws: unknown, path: string, text: string) => {
    files.set(path, text)
    changed.push(path)
    return Promise.resolve()
  },
  writeIfAbsent: (path: string, text: string) => {
    if (files.has(path)) return Promise.resolve(false)
    files.set(path, text)
    changed.push(path)
    return Promise.resolve(true)
  },
})
