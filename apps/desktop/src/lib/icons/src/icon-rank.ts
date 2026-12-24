import { fuzzy } from '../../matching/src/api'
import { squash } from '../../ui-kit/src/api'

const SYNONYMS: Record<string, string[]> = {
  work: ['Briefcase', 'Building2', 'Laptop'],
  job: ['Briefcase'],
  office: ['Building2', 'Briefcase'],
  personal: ['User', 'Heart', 'House'],
  home: ['House'],
  house: ['House'],
  note: ['NotebookPen', 'StickyNote', 'FileText'],
  journal: ['NotebookPen', 'BookOpen', 'PenLine'],
  diary: ['NotebookPen', 'BookHeart'],
  writing: ['PenLine', 'Feather', 'PenTool'],
  idea: ['Lightbulb', 'Sparkles'],
  project: ['FolderKanban', 'Hammer', 'Target'],
  task: ['ListChecks', 'SquareCheck'],
  todo: ['ListChecks', 'SquareCheck'],
  study: ['GraduationCap', 'BookOpen', 'Library'],
  school: ['GraduationCap', 'Backpack'],
  uni: ['GraduationCap'],
  university: ['GraduationCap'],
  research: ['Microscope', 'FlaskConical', 'Telescope'],
  science: ['Atom', 'FlaskConical', 'Microscope'],
  math: ['Sigma', 'Calculator', 'Radical'],
  money: ['Wallet', 'PiggyBank', 'Banknote', 'CreditCard'],
  finance: ['ChartLine', 'Wallet', 'Banknote'],
  travel: ['Plane', 'Map', 'Luggage'],
  trip: ['Plane', 'Luggage', 'Map'],
  food: ['Utensils', 'ChefHat', 'Apple'],
  cooking: ['ChefHat', 'CookingPot'],
  recipe: ['ChefHat', 'CookingPot', 'Utensils'],
  health: ['HeartPulse', 'Stethoscope', 'Dumbbell'],
  fitness: ['Dumbbell', 'Bike', 'Footprints'],
  sport: ['Dumbbell', 'Trophy', 'Bike'],
  music: ['Music', 'Headphones', 'Guitar'],
  photo: ['Camera', 'Image'],
  film: ['Clapperboard', 'Film', 'Video'],
  game: ['Gamepad2', 'Dices'],
  code: ['Code', 'Terminal', 'Braces'],
  dev: ['Code', 'Terminal', 'Bug'],
  design: ['Palette', 'PenTool', 'Shapes'],
  art: ['Palette', 'Brush'],
  garden: ['Sprout', 'Flower', 'TreePine'],
  plant: ['Sprout', 'Leaf', 'Flower'],
  pet: ['Dog', 'Cat', 'PawPrint'],
  family: ['Users', 'Heart', 'House'],
  meeting: ['Users', 'Calendar', 'Presentation'],
  calendar: ['Calendar', 'CalendarDays'],
  archive: ['Archive', 'Box'],
  private: ['Lock', 'Shield', 'EyeOff'],
  secret: ['Lock', 'KeyRound', 'EyeOff'],
  star: ['Star', 'Sparkles'],
  important: ['Star', 'Flag', 'CircleAlert'],
  reading: ['BookOpen', 'Library', 'Bookmark'],
  book: ['Book', 'BookOpen', 'Library'],
  list: ['List', 'ListChecks'],
  inbox: ['Inbox', 'Mail'],
  draft: ['FilePen', 'PencilLine'],
  blog: ['Rss', 'Newspaper', 'Globe'],
  web: ['Globe', 'Link'],
}
interface Match {
  name: string
  score: number
}
export interface IconEntry {
  name: string
  words: string
  terms?: string
}
const MEANINGS = new Map(Object.entries(SYNONYMS).map(([word, named]) => [word, named.map(squash)]))
function singular(word: string): string {
  return word.endsWith('s') ? word.slice(0, -1) : word
}
function meant(needle: string): Set<string> {
  const found = new Set<string>()
  for (const asked of [needle, ...needle.split(' ')]) {
    for (const key of [asked, singular(asked)]) {
      for (const name of MEANINGS.get(key) ?? []) found.add(name)
    }
  }
  return found
}
function scored(text: string, needle: string): number {
  if (text === needle) return 100
  if (text.startsWith(`${needle} `)) return 80
  if (text.split(' ').includes(needle)) return 70
  if (text.startsWith(needle)) return 60
  return text.includes(needle) ? 40 : 0
}
const KEYWORD = 0.75
const LOOSE = 20
export function rankIcons(entries: readonly IconEntry[], query: string, limit = 120): string[] {
  const needle = query.trim().toLowerCase()
  if (!needle) return entries.slice(0, limit).map((one) => one.name)
  const boosted = meant(needle)
  const matches: Match[] = []
  for (const { name, words: label, terms } of entries) {
    let score = Math.max(
      scored(label, needle),
      boosted.size > 0 && boosted.has(squash(name)) ? 90 : 0,
      terms ? scored(terms, needle) * KEYWORD : 0,
    )
    if (!score) {
      const loose = fuzzy(needle, label)
      if (loose !== null) score = LOOSE + Math.min(Math.max(loose, 0), 99) / 100
    }
    if (score) matches.push({ name, score: score - label.length / 100 })
  }
  return matches
    .sort((a, b) => b.score - a.score || a.name.localeCompare(b.name))
    .slice(0, limit)
    .map((match) => match.name)
}
