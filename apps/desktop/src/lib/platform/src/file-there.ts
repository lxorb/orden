import { invoke } from './tauri'

export const fileThere = (path: string): Promise<boolean> => invoke<boolean>('file_there', { path }).catch(() => true)
