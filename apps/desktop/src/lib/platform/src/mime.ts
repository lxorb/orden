export const UNKNOWN_TYPE = 'application/octet-stream'
export const MIME_TYPES: Readonly<Record<string, string>> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  webp: 'image/webp',
  avif: 'image/avif',
  svg: 'image/svg+xml',
  bmp: 'image/bmp',
  ico: 'image/x-icon',
  tif: 'image/tiff',
  tiff: 'image/tiff',
  heic: 'image/heic',
  heif: 'image/heif',
  pdf: 'application/pdf',
  mp3: 'audio/mpeg',
  m4a: 'audio/mp4',
  aac: 'audio/aac',
  wav: 'audio/wav',
  ogg: 'audio/ogg',
  oga: 'audio/ogg',
  opus: 'audio/ogg',
  weba: 'audio/webm',
  flac: 'audio/flac',
  mp4: 'video/mp4',
  webm: 'video/webm',
  mov: 'video/quicktime',
}
export function mimeOfPath(path: string): string | null {
  const extension = /\.([a-z0-9]+)(?:[?#]|$)/i.exec(path)?.[1]?.toLowerCase() ?? ''
  return MIME_TYPES[extension] ?? null
}
const HEIC = /^ftyp(?!avi[fs])(?:[\s\S]{4})*?he[iv][cmsx]/
export async function drawable<Given extends Blob>(given: Given & { name?: string }): Promise<Given | File> {
  const head = await given.slice(4, 64).arrayBuffer()
  if (!HEIC.test(String.fromCharCode(...new Uint8Array(head)))) return given
  const jpeg = await import('./heic').then(({ jpegOf }) => jpegOf(given))
  const name = (given.name ?? 'picture').replace(/\.hei[cf]$/i, '')
  return jpeg ? new File([jpeg], `${name}.jpg`, { type: jpeg.type }) : given
}
