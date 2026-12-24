import { unawaited } from '@orden/contracts'

if (document.documentElement.dataset.demo)
  Object.assign(window, {
    ordenDemo: import('./api').then(async ({ demoRun }) => {
      const run = await demoRun()
      await run.seed()
      unawaited(run.play())
    }),
  })
