const BOX = 'M2 0H11A2 2 0 0 1 13 2V11A2 2 0 0 1 11 13H2A2 2 0 0 1 0 11V2A2 2 0 0 1 2 0Z'
const EMPTY = 'M2 1A1 1 0 0 0 1 2V11A1 1 0 0 0 2 12H11A1 1 0 0 0 12 11V2A1 1 0 0 0 11 1Z'
const DONE = 'M2.3 6.9L5.4 10L10.7 4.4L9.4 3.1L5.4 7.4L3.6 5.6Z'
export const tickPath = (done: boolean): string => BOX + (done ? DONE : EMPTY)
const tick = (done: boolean): string =>
  `<svg class="tick" role="checkbox" aria-checked="${done}" aria-disabled="true" viewBox="-4 0 20 13" width="20" height="13"><path d="${tickPath(done)}"/></svg>`
export const ticked = (html: string): string =>
  html.replace(/<input (checked="" )?disabled="" type="checkbox">/g, (_all, done?: string) => tick(done !== undefined))
