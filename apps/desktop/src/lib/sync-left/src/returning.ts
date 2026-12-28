export function apartName(name: string, taken: ReadonlySet<string>): string {
  let counter = 2
  while (taken.has(`${name} ${counter}`)) counter += 1
  return `${name} ${counter}`
}
