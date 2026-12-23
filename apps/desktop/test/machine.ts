import { Disk } from './disk'

export const disk = new Disk()
export async function machine(original: () => Promise<object>, over: object = {}): Promise<object> {
  return {
    ...(await original()),
    isDesktop: true,
    isNative: true,
    invoke: (command: string, args?: Record<string, unknown>) => disk.invoke(command, args),
    ...over,
  }
}
