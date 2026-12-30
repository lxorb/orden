import { LONGEST_PATH, staysInside } from '@orden/markdown/paths'
import { isHash, isObject, listIn, type SpaceFile } from '../../../sync-server/src/api'

const MOST = 200
const KEPT = /\.pdf$/i
const DRESSING = new Set(['publish.css', 'publish.js'])
const isDressing = (path: string) => DRESSING.has(path.toLowerCase())
function wrong(one: unknown): string | null {
  if (!isObject(one)) return 'a file must be an object'
  const { path, hash } = one
  if (typeof path !== 'string' || !path || path.length > LONGEST_PATH) {
    return `a file's path must be text of at most ${LONGEST_PATH} characters`
  }
  if (typeof hash !== 'string' || !isHash(hash.toLowerCase())) return "a file's hash must be the hash of its contents"
  if (!staysInside(path)) return 'a file sits inside its own space'
  return KEPT.test(path) || isDressing(path) ? null : 'only PDFs, publish.css and publish.js are kept beside the notes'
}
const plain = ({ path, hash }: SpaceFile): SpaceFile => ({ path, hash: hash.toLowerCase() })
export function readSpaceFiles(raw: string): SpaceFile[] {
  return (listIn(raw) ?? [])
    .filter((one): one is SpaceFile => wrong(one) === null)
    .map(plain)
    .slice(0, MOST)
}
