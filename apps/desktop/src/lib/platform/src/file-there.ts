import { invoke } from './tauri'

export const fileThere = (path: string, raw = false): Promise<boolean> =>
  invoke<boolean>('file_there', raw ? { path, raw } : { path }).catch(() => true)
