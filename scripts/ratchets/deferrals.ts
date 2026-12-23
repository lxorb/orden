import { matches, perFile } from '../per-file.mjs'

const PLACES = /^(apps\/desktop\/src|packages\/[^/]+\/src|services\/[^/]+\/src)\/.*\.(ts|svelte|js|mjs)$/
const TESTS = /\.test\.m?[jt]s$|\.long\.ts$|\/tests?\//
const DEFERRAL =
  /(?<![\w$]|typeof\s+)(setTimeout|setInterval|requestAnimationFrame|requestIdleCallback|queueMicrotask)(?![\w$])/g

export const count = () =>
  perFile(
    ['apps/desktop/src', 'packages', 'services'],
    (text: string) => matches(text, [DEFERRAL]),
    (path: string) => PLACES.test(path) && !TESTS.test(path),
  )
