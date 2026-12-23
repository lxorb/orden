export function joined(first: string, second: string): string {
  const head = first.replace(/\s+$/, '')
  const tail = second.trim()
  if (!tail) return first
  if (!head) return `${tail}\n`
  return `${head}\n\n${tail}\n`
}
