export type { Paths, Written } from './brought'
export { grouped } from './told'
export {
  links,
  type Outgoing,
  readsWords,
  type Reference,
  type Retargeting,
  type Saved,
  spaceLinks,
} from './links.svelte'
export { notePicture, pictureBeside, picturePath, picturesOf, placeOfPicture } from './note-images'
export { elsewhere } from './marks-elsewhere.svelte'
export { pressQueryRow, queryRowsHtml, serveLinks } from './services'
export const parts = () =>
  Promise.all([
    import('./brought'),
    import('./canvas-rewrite'),
    import('./leaving'),
    import('./mentions'),
    import('./query-block'),
    import('./rebased'),
    import('./retarget'),
    scanning(),
    import('@orden/chats/pointer'),
    import('@orden/markdown/block-names'),
    import('@orden/online/term'),
    import('@orden/scan/canvas'),
    import('@orden/scan/search/match'),
  ])
async function scanning() {
  const { scanSpace } = await import('../../crate/src/api')
  return scanSpace
}
