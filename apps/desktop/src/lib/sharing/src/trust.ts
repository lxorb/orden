export function pastesMarkup(types: readonly string[], text: string): boolean {
  if (types.includes('text/html')) return true
  return /<[a-z][\w:-]*(?:[\s/>]|$)/i.test(text)
}
