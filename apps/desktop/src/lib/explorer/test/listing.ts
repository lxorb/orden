export const listing = (path: string, names: readonly string[]) => ({
  path,
  parent: null,
  own: false,
  refused: [],
  cut: false,
  entries: names.map((name) => {
    const folder = !name.slice(1).includes('.')
    return {
      name,
      kind: folder ? ('folder' as const) : ('file' as const),
      folder,
      size: 2048,
      modified: 0,
      created: 0,
      hidden: name.startsWith('.'),
    }
  }),
})
