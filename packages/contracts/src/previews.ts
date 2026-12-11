import type { Reach } from './shell'
export interface PreviewedTab {
  readonly id: string
  readonly doc: string
  readonly home: string | null
}
export interface ScreenPreview {
  readonly text: string
  readonly cols: number
}
export interface TerminalPreviewPort {
  readonly scrollback: (tab: PreviewedTab) => Promise<ScreenPreview | null>
}
export interface PlaneCamera {
  readonly x: number
  readonly y: number
  readonly scale: number
}
export type PlaneLook =
  | { readonly kind: 'camera'; readonly camera: PlaneCamera | null; readonly width: number; readonly height: number }
  | { readonly kind: 'top'; readonly width: number; readonly height: number }
export interface PlaneShown {
  readonly text: string
  readonly name: string
  readonly path: string | null
  readonly root: string | null
  readonly note: string | null
  readonly look?: PlaneLook
}
export interface PlanePicturePort {
  readonly svg: (plane: PlaneShown) => Promise<string | null>
  readonly view: (path: string) => Promise<PlaneCamera | null>
}
export interface NoteShown {
  readonly source: string
  readonly name: string
  readonly path: string | null
}
export interface NotePicturePort {
  readonly png: (
    note: NoteShown,
    width: number,
    look: 'light' | 'dark' | 'app',
    reach: Reach,
  ) => Promise<Uint8Array | null>
}
export interface PreviewPorts {
  readonly 'terminal.previews': TerminalPreviewPort
  readonly 'canvas.pictures': PlanePicturePort
  readonly 'export.notePicture': NotePicturePort
}
