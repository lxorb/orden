import { serve } from '../../check/serve.mjs'
import { fileURLToPath } from 'node:url'

const { port } = await serve(fileURLToPath(new URL('dist/ui', import.meta.url)), Number(process.env.PORT ?? 0))
console.log(`http://localhost:${port}/`)
