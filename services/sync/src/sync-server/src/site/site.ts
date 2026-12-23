import { objectIn } from '../body'

export const SVG_POLICY = "default-src 'none'; style-src 'unsafe-inline'; sandbox"
export interface Site {
  rules: { include: string[]; exclude: string[]; otherwise: 'all' | 'none' }
  description?: string
  image?: string
  icon?: string
  theme?: { name: string; hash: string }
  analytics?: { url: string; domain?: string }
  password?: object
}
export function readSite(raw: string | null | undefined): Site {
  return { rules: { include: [], exclude: [], otherwise: 'all' }, ...objectIn(raw) }
}
export function presentSite({ rules, description, image, icon, theme, analytics, password }: Site) {
  return { rules, description, image, icon, theme, analytics, password: !!password }
}
