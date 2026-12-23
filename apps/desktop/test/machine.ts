import { Disk } from './disk'

export const disk = new Disk()
export const machine = (over: object = {}) => ({
  isDesktop: true,
  isNative: true,
  invoke: (command: string, args?: Record<string, unknown>) => disk.invoke(command, args),
  ...over,
})
