let table: Record<string, string> = {}
export function setSnippets(next: Record<string, string>) {
  table = next
}
export const snippets = (): Record<string, string> => table
