import { invoke, isDesktop, Kept, recordOf, quietly } from '../../platform/src/api'

export const APP_ICONS = 'orden:app-icons'
const MOST = 200
const PICTURE = /^data:image\/[a-z0-9.+-]+;base64,[a-z0-9+/]+=*$/i
const drawable = (picture: unknown): picture is string =>
  typeof picture === 'string' &&
  picture.length <= (picture.startsWith('data:image/svg+xml') ? 64 : 22) * 1024 &&
  PICTURE.test(picture)
class AppIcons {
  private readonly pictures = new Kept(APP_ICONS, (saved) => recordOf(saved, drawable))
  private asked: string[] = []
  of(app: string): string | null {
    const wanted = app.trim().toLowerCase()
    const found = Object.entries(this.pictures.value).find(([key]) => key.trim().toLowerCase() === wanted)
    return found?.[1] ?? null
  }
  seen(app: string): void {
    if (!isDesktop || !app || this.asked.includes(app) || this.of(app) !== null) return
    this.asked.push(app)
    void invoke<unknown>('app_icon', { app })
      .then((picture) => {
        if (!drawable(picture)) return
        this.pictures.change((held) =>
          Object.fromEntries([...Object.entries(held), [app, picture] as const].slice(-MOST)),
        )
      })
      .catch(quietly)
  }
}
export const appIcons = new AppIcons()
