import { Features } from 'lightningcss'
import tauri from './src-tauri/tauri.conf.json'

export const ENGINES = ['chrome113', `safari${tauri.bundle.iOS.minimumSystemVersion}`]
export const LIGHTNINGCSS = { exclude: Features.DirSelector }
