const NAME = /^[A-Za-z0-9][A-Za-z0-9-]{0,63}$/
const PREFIXED = /^[a-z][a-z\d-]{0,31}:[A-Za-z0-9][A-Za-z0-9-]{0,63}$/
const PICTURE = /^(?:mask:)?data:image\/png;base64,[A-Za-z0-9+/]+={0,2}$/
export const LONGEST_PICTURE_ICON = 2048
const KEYCAP = /^[#*\d]️?⃣$/
const LONGEST_MARK = 16
const NOT_A_MARK = /[A-Za-z0-9\s/\\]|\p{Cc}/u
const A_PICTURE = /\p{Extended_Pictographic}|\p{Regional_Indicator}/u
export function isIcon(value: string): boolean {
  if (NAME.test(value) || PREFIXED.test(value) || KEYCAP.test(value)) return true
  if (value.length <= LONGEST_PICTURE_ICON && PICTURE.test(value)) return true
  return value.length <= LONGEST_MARK && A_PICTURE.test(value) && !NOT_A_MARK.test(value)
}
