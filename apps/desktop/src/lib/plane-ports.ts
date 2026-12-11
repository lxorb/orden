import { providePort } from '@orden/contracts'

providePort('canvas.pictures', {
  svg: (plane) => import('./plane/src/api').then((one) => one.planeSvg(plane)),
  view: (path) =>
    import('./canvas/src/api').then((one) => {
      const kept = one.viewOf(path)
      return kept ? { x: kept.x, y: kept.y, scale: kept.scale } : null
    }),
})
providePort('export.notePicture', {
  png: (note, width, look, reach) =>
    import('./export/src/api').then((one) => one.notePicture(note, width, look, reach)),
})
