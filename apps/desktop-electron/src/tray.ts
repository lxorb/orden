import { Menu, nativeImage, Tray } from 'electron'
import type { NativeImage } from 'electron'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import type { TrayIcon } from './wire'

function icon(): NativeImage {
  if (process.platform !== 'darwin') return nativeImage.createFromPath(join(__dirname, 'icon.ico'))
  const mark = nativeImage.createFromBuffer(readFileSync(join(__dirname, 'tray.png')), { scaleFactor: 2 })
  mark.setTemplateImage(true)
  return mark
}
export class TrayKeeper {
  readonly #picked: (row: string | null) => void
  #tray: Tray | null = null
  #menu: Menu | null = null
  constructor(picked: (row: string | null) => void) {
    this.#picked = picked
  }
  show(said: TrayIcon | null): void {
    if (!said) {
      this.#tray?.destroy()
      this.#tray = null
      return
    }
    this.#menu = Menu.buildFromTemplate(
      said.rows.map((row) =>
        row.text === null
          ? { type: 'separator' }
          : {
              label: row.text,
              click: () => {
                this.#picked(row.id)
              },
            },
      ),
    )
    this.#tray ??= this.#built()
    this.#tray.setToolTip(said.tooltip)
  }
  #built(): Tray {
    const tray = new Tray(icon())
    tray.setIgnoreDoubleClickEvents(true)
    tray.on('click', () => {
      this.#picked(null)
    })
    tray.on('right-click', () => {
      if (this.#menu) tray.popUpContextMenu(this.#menu)
    })
    return tray
  }
}
