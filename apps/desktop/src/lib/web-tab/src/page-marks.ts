import Accessibility from 'lucide/dist/esm/icons/accessibility.mjs'
import AppWindow from 'lucide/dist/esm/icons/app-window.mjs'
import ArrowLeft from 'lucide/dist/esm/icons/arrow-left.mjs'
import ArrowRight from 'lucide/dist/esm/icons/arrow-right.mjs'
import BookPlus from 'lucide/dist/esm/icons/book-plus.mjs'
import Cast from 'lucide/dist/esm/icons/cast.mjs'
import CircleDot from 'lucide/dist/esm/icons/circle-dot.mjs'
import ClipboardPaste from 'lucide/dist/esm/icons/clipboard-paste.mjs'
import ClipboardType from 'lucide/dist/esm/icons/clipboard-type.mjs'
import CodeXml from 'lucide/dist/esm/icons/code-xml.mjs'
import Copy from 'lucide/dist/esm/icons/copy.mjs'
import Download from 'lucide/dist/esm/icons/download.mjs'
import Ellipsis from 'lucide/dist/esm/icons/ellipsis.mjs'
import FaceSlightlySmilingPlus from 'lucide/dist/esm/icons/face-slightly-smiling-plus.mjs'
import Image from 'lucide/dist/esm/icons/image.mjs'
import ImageDown from 'lucide/dist/esm/icons/image-down.mjs'
import KeyRound from 'lucide/dist/esm/icons/key-round.mjs'
import Languages from 'lucide/dist/esm/icons/languages.mjs'
import Link from 'lucide/dist/esm/icons/link.mjs'
import Mail from 'lucide/dist/esm/icons/mail.mjs'
import Minimize2 from 'lucide/dist/esm/icons/minimize-2.mjs'
import MousePointerClick from 'lucide/dist/esm/icons/mouse-pointer-click.mjs'
import PictureInPicture2 from 'lucide/dist/esm/icons/picture-in-picture-2.mjs'
import Pilcrow from 'lucide/dist/esm/icons/pilcrow.mjs'
import PilcrowLeft from 'lucide/dist/esm/icons/pilcrow-left.mjs'
import PilcrowRight from 'lucide/dist/esm/icons/pilcrow-right.mjs'
import Play from 'lucide/dist/esm/icons/play.mjs'
import Printer from 'lucide/dist/esm/icons/printer.mjs'
import QrCode from 'lucide/dist/esm/icons/qr-code.mjs'
import Redo2 from 'lucide/dist/esm/icons/redo-2.mjs'
import Repeat from 'lucide/dist/esm/icons/repeat.mjs'
import RotateCcwSquare from 'lucide/dist/esm/icons/rotate-ccw-square.mjs'
import RotateCw from 'lucide/dist/esm/icons/rotate-cw.mjs'
import RotateCwSquare from 'lucide/dist/esm/icons/rotate-cw-square.mjs'
import ScanSearch from 'lucide/dist/esm/icons/scan-search.mjs'
import Scissors from 'lucide/dist/esm/icons/scissors.mjs'
import Search from 'lucide/dist/esm/icons/search.mjs'
import Send from 'lucide/dist/esm/icons/send.mjs'
import Settings from 'lucide/dist/esm/icons/settings.mjs'
import Share from 'lucide/dist/esm/icons/share.mjs'
import SlidersHorizontal from 'lucide/dist/esm/icons/sliders-horizontal.mjs'
import SpellCheck from 'lucide/dist/esm/icons/spell-check.mjs'
import SquareArrowOutUpRight from 'lucide/dist/esm/icons/square-arrow-out-up-right.mjs'
import SquareCheck from 'lucide/dist/esm/icons/square-check.mjs'
import SquareDashedText from 'lucide/dist/esm/icons/square-dashed-text.mjs'
import Trash2 from 'lucide/dist/esm/icons/trash-2.mjs'
import Undo2 from 'lucide/dist/esm/icons/undo-2.mjs'
import VenetianMask from 'lucide/dist/esm/icons/venetian-mask.mjs'
import VolumeX from 'lucide/dist/esm/icons/volume-x.mjs'
import X from 'lucide/dist/esm/icons/x.mjs'
import type { IconNode } from 'lucide'

export const PAGE_MARKS: Readonly<Record<string, IconNode>> = {
  accessibility: Accessibility,
  'add-to-dictionary': BookPlus,
  back: ArrowLeft,
  cast: Cast,
  controls: SlidersHorizontal,
  copy: Copy,
  'copy-email': Mail,
  'copy-image': Copy,
  'copy-image-link': Link,
  'copy-link': Link,
  'copy-link-text': Copy,
  'copy-link-to-text': Link,
  'copy-media-link': Link,
  cut: Scissors,
  delete: Trash2,
  emoji: FaceSlightlySmilingPlus,
  'exit-full-screen': Minimize2,
  forward: ArrowRight,
  'go-to': SquareArrowOutUpRight,
  inspect: ScanSearch,
  'left-to-right': PilcrowRight,
  loop: Repeat,
  mute: VolumeX,
  'open-image': Image,
  'open-link': AppWindow,
  'open-link-private': VenetianMask,
  'open-link-window': AppWindow,
  'open-link-with': SquareArrowOutUpRight,
  'open-media': AppWindow,
  password: KeyRound,
  paste: ClipboardPaste,
  'paste-plain': ClipboardType,
  'picture-in-picture': PictureInPicture2,
  play: Play,
  print: Printer,
  'qr-code': QrCode,
  redo: Redo2,
  reload: RotateCw,
  'right-to-left': PilcrowLeft,
  'rotate-left': RotateCcwSquare,
  'rotate-right': RotateCwSquare,
  'save-image': ImageDown,
  'save-link': Download,
  'save-media': Download,
  'save-page': Download,
  search: Search,
  'search-image': ScanSearch,
  'select-all': SquareDashedText,
  send: Send,
  settings: Settings,
  share: Share,
  spelling: SpellCheck,
  'spelling-suggestion': SpellCheck,
  stop: X,
  translate: Languages,
  undo: Undo2,
  'view-source': CodeXml,
  'writing-direction': Pilcrow,
}
const BY_KIND: Readonly<Record<string, IconNode>> = {
  check: SquareCheck,
  radio: CircleDot,
  submenu: Ellipsis,
  command: MousePointerClick,
}
export function pageMark(name: string | null, kind: string): IconNode {
  return (name === null ? undefined : PAGE_MARKS[name]) ?? BY_KIND[kind] ?? MousePointerClick
}
