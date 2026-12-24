import { extensionOf, folderOf, insideSpace, joinPath, nameOf, nameToWrite, takenOnDisk } from '../../platform/src/api'
import { workspace } from '../../workspace/src/api'

const MARKDOWN = /\.(md|markdown|mdown|mkd)$/i
export function withExtension(name: string): string {
  return MARKDOWN.test(name) ? name : `${name}.md`
}
export async function movedIn(root: string, from: string, to: string, undoing = false): Promise<string> {
  const folder = folderOf(to)
  const name = nameOf(to)
  const source = insideSpace(root, from)
  if (folder === folderOf(from)) {
    await workspace.rename(source, name)
    return to
  }
  const into = folder ? insideSpace(root, folder) : root
  if (name !== nameOf(from) && (await takenOnDisk(joinPath(into, name)))) throw new Error(`${to} is already there`)
  const here = folderOf(source)
  const passes = async (stop: string) =>
    (stop === nameOf(from) || !(await takenOnDisk(joinPath(here, stop)))) &&
    (stop === name || !(await takenOnDisk(joinPath(into, stop))))
  let stop = nameOf(from)
  for (let number = 1; !(await passes(stop)); number++) {
    stop = number === 1 ? name : name.replace(/(\.[^.]*)?$/, ` ${number}$1`)
  }
  if (stop !== nameOf(from)) await workspace.rename(source, stop)
  if (!(await workspace.moveMany([joinPath(here, stop)], into, undoing, true))) {
    throw new Error(`the move of ${from} to ${to} was refused`)
  }
  if (stop !== name) await workspace.rename(joinPath(into, stop), name)
  return to
}
export function movedPath(from: string, to: string, folder = false): string {
  const name = folder
    ? nameOf(to)
    : MARKDOWN.test(from)
      ? withExtension(nameOf(to))
      : nameToWrite(nameOf(to), extensionOf(nameOf(from), false))
  const into = folderOf(to)
  return into ? `${into}/${name}` : name
}
