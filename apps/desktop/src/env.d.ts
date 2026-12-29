/// <reference types="vite/client" />
declare const __ORDEN_BUILD__: string
declare const __DRIVEABLE__: boolean
declare const __APP_VERSION__: string
declare const __ORDEN_RELEASE__: 'stable' | 'unstable' | null
declare const __RELEASE_NEWS__: { version: string; bugs: number; added: string[] }[]
declare const __APP_COMMIT__: string
declare const __CLAUDE_CODE__: boolean
declare const __AI__: boolean
declare const __WEB_BACKEND__: boolean
declare const __ORDEN_APP__: 'orden' | 'notes' | 'todo' | 'chat' | 'track'
declare const __ORDEN_ICON_SETS__: {
  readonly lucide: boolean
  readonly emoji: boolean
  readonly flatColorIcons: boolean
  readonly fluentEmojiHighContrast: boolean
  readonly site: boolean
  readonly simpleIcons: boolean
}
interface ImportMetaEnv {
  readonly VITE_ORDEN_API?: string
  readonly VITE_ORDEN_THEMES?: string
  readonly VITE_ORDEN_WEB?: string
  readonly VITE_ORDEN_LEGACY_WEB?: string
  readonly VITE_ORDEN_CHANNEL?: string
}
declare module 'virtual:brand-icons' {
  const parts: readonly {
    names: readonly string[]
    open: () => Promise<{ default: Record<string, { body: string }> }>
  }[]
  export default parts
}
declare module 'virtual:noto-outlines' {
  const drawn: Record<string, string>
  export default drawn
}
declare module 'pdfjs-dist/legacy/build/pdf.worker.mjs' {
  export const WorkerMessageHandler: unknown
}
