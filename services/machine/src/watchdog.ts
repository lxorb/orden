import { Worker } from 'node:worker_threads'

const STALL = 60_000
const BEAT = 1000
const WORKER = `
const { workerData } = require('node:worker_threads')
const { writeSync } = require('node:fs')
const turns = new Int32Array(workerData.turns)
let seen = 0
let missed = 0
setInterval(() => {
  const now = Atomics.load(turns, 0)
  missed = now === seen ? missed + 1 : 0
  seen = now
  const late = missed * workerData.beat
  if (late <= workerData.limit) return
  try { writeSync(2, 'ordend: the event loop has not turned for ' + late + ' ms; ending\\n') } catch {}
  process.kill(process.pid, 'SIGKILL')
}, workerData.beat)
`
export function watch(limit = STALL, beat = BEAT): () => void {
  const turns = new SharedArrayBuffer(4)
  const worker = new Worker(WORKER, {
    eval: true,
    execArgv: [],
    workerData: { turns, limit, beat },
  })
  worker.unref()
  const timer = setInterval(() => Atomics.add(new Int32Array(turns), 0, 1), beat)
  timer.unref()
  return () => {
    clearInterval(timer)
    void worker.terminate()
  }
}
