/**
 * Types van de koppeling met studiemaat.nl. Spiegel van wat de website teruggeeft
 * (studypro/src/lib/mobile.ts, src/lib/schemas.ts, src/lib/repo.ts). Bij wijzigingen daar: hier bijwerken.
 */

export type ApiResult<T> = { ok: true; data: T } | { ok: false; status: number; error: ApiError }

export interface ApiError {
  /** NETWORK_ERROR | UNAUTHORIZED | NO_ACCESS (402) | LIMIT (429) | API_ERROR */
  code: string
  message: string
  /** Reden van de website, als die er een meegaf (bv. "other_account" bij een winkelaankoop). */
  reason?: string
}

/** store: abonnement via de App Store of Google Play (opzeggen in de telefoon), anders null/afwezig. */
/** Eén periode uit de stapel die nu loopt of nog komt (proefweek, losse periode van de website, abonnement uit de app). */
export interface Period {
  plan: string
  label: string
  startsAt: string
  endsAt: string
  running: boolean
  paid: boolean
  /** Gekocht in de app (App Store/Google Play): doorlopend abonnement. Anders null (website, gratis of beheerder). */
  store: StoreName | null
  /** Winkelabonnement dat automatisch verlengt (niet opgezegd in de telefoon). */
  autoRenew: boolean
  cancelled: boolean
}

/** Lopend abonnement uit de app, ook als er daarnaast een periode van de website loopt. */
export interface StoreSubscription {
  store: StoreName
  plan: string
  label: string
  /** Volgende verlenging, of het einde als automatisch verlengen uit staat. */
  until: string
  autoRenew: boolean
}

// periods en storeSubscription zijn later toegevoegd (okt 2026); oudere versies van de website sturen ze niet.
type AccessExtra = {
  hasAccess: boolean
  label: string | null
  periods?: Period[]
  storeSubscription?: StoreSubscription | null
  /** Tegoed voor losse lessen (sinds 8 nov 2026). Zonder abonnement mag je hiermee nieuwe lessen maken. */
  lessonCredits?: number
}

export type Access =
  | ({ kind: 'gratis'; store?: null } & AccessExtra)
  | ({ kind: 'actief'; plan: string; until: string; cancelled?: boolean; store?: StoreName | null } & AccessExtra)
  | ({ kind: 'verlopen'; plan: string | null; until: string | null; store?: null } & AccessExtra)

export type StoreName = 'apple' | 'google'

/** GET /mobile/store */
export interface StoreInfo {
  products: { productId: string; plan: 'maand' | 'kwartaal' | 'jaar' }[]
  /** Vaste UUID van dit account; gaat mee als appAccountToken (iOS) / obfuscatedAccountId (Android). */
  /** Losse lessen als eenmalige aankoop (sinds 8 nov 2026). */
  lessonProducts?: { productId: string; lessons: number }[]
  accountId: string
  available: { apple: boolean; google: boolean }
}

/** POST /mobile/store/purchase */
export type PurchaseResult =
  | { ok: true; active: boolean; me: Me | null }
  | { ok: false; reason: 'not_configured' | 'not_found' | 'unknown_product' | 'unknown_user' | 'other_account' | 'wrong_app'; message: string }

export type Difficulty = 'makkelijker' | 'normaal' | 'uitdagend'
export type ScanPart = 'uittreksel' | 'begrippen' | 'tabellen' | 'vragen'
export type QuestionAmount = 'weinig' | 'normaal' | 'veel'

export interface Profile {
  level: string | null
  year: number | null
  difficulty: Difficulty
}

export interface ScanOptions {
  parts: ScanPart[]
  questions: QuestionAmount
}

export interface Me {
  user: { id: number; name: string; email: string | null }
  access: Access
  profile: Profile
  scan: ScanOptions
  /** Sinds 6 nov 2026; oudere website-versies sturen het niet mee (dan geldt: aan). */
  notifications?: { reminders: boolean }
}

export interface Session extends Me {
  token: string
  isNew: boolean
}

export interface Options {
  levels: { id: string; label: string; short: string; years: number; group: 'po' | 'vo' | 'vervolg' }[]
  difficulties: { id: Difficulty; label: string; text: string }[]
  scanParts: { id: ScanPart; label: string; text: string }[]
  questionAmounts: { id: QuestionAmount; label: string; count: string }[]
  plans: { id: string; label: string; months: number; cents: number; price: string; perMonth: string }[]
  trialDays: number
  /** Sinds 6 nov 2026 (oudere website: ontbreekt): verwachte duur van een nieuwe les = base + perPage × foto's, in seconden. */
  lessonEta?: { base: number; perPage: number }
  /** Vanaf hoeveel foto's de tip "maak liever een les per hoofdstuk" komt. */
  splitTipFrom?: number
}

export type LessonStatus = 'processing' | 'ready' | 'error'

export interface LessonListItem {
  id: number
  /** Met tegoed gekocht: blijft bruikbaar zonder abonnement (sinds 8 nov 2026). */
  unlocked?: boolean
  title: string
  subject: string
  status: LessonStatus
  error: string | null
  createdAt: string
  questionCount: number
  freshCount: number
}

export type QuestionKind = 'meerkeuze' | 'kort' | 'open'

export interface Question {
  id: string
  soort: QuestionKind
  onderwerp: string
  vraag: string
  opties: string[]
  /** -1 als de app het antwoord (nog) niet mag zien */
  juisteOptie: number
  antwoord: string
  alternatieven: string[]
  uitleg: string
  /** BCP-47, bv. nl-NL of en-GB: voor spraakherkenning en voorlezen */
  taal: string
}

export interface TestQuestion extends Question {
  lessonId: number
  lessonTitle: string
}

export type SidenoteKind = 'tip' | 'ezelsbruggetje' | 'let op' | 'voorbeeld' | 'weetje'

export interface LessonContent {
  titelSuggestie: string
  korteSamenvatting: string
  kernpunten: string[]
  secties: { titel: string; inhoud: string; onderwerp: string; sidenotes: { soort: SidenoteKind; tekst: string }[] }[]
  begrippen: { term: string; uitleg: string; voorbeeld: string }[]
  tabellen: { titel: string; kolommen: string[]; rijen: string[][] }[]
  onderwerpen: string[]
  vragen: Question[]
}

export interface TopicStat {
  lessonId: number
  topic: string
  total: number
  attempted: number
  avg: number
  grade: number
  verdict: 'onbekend' | 'voldoende' | 'twijfel' | 'onvoldoende'
}

export interface Lesson {
  id: number
  /** Met tegoed gekocht: blijft bruikbaar zonder abonnement (sinds 8 nov 2026). */
  unlocked?: boolean
  /** Met een losse les gemaakt maar geen lesstof: het tegoed is teruggezet (sinds 6 dec 2026). */
  creditReturned?: boolean
  title: string
  subject: string
  status: LessonStatus
  error: string | null
  createdAt: string
  instructions: string
  content: LessonContent | null
  pages: { id: number; position: number; url: string }[]
  topics: TopicStat[]
  freshCount: number
  makingQuestions: boolean
  // Sinds 2 nov 2026 (optioneel: een oudere website stuurt ze niet mee).
  /** Wanneer het maken van vragen begon (ISO, UTC), voor het balkje. Alleen gezet als makingQuestions. */
  questionsStartedAt?: string | null
  /** Geschatte duur van het maken van vragen in seconden. */
  questionsEtaSeconds?: number | null
  /** Worden er achteraf begrippen/overzichten gemaakt? */
  makingExtras?: boolean
  /** Wat er achteraf nog bij gemaakt kan worden (POST lessons/[id]/extras). */
  extrasAvailable?: ExtraPart[]
  /** Sinds 3 nov 2026: of opnieuw proberen zin heeft (niet bij "geen lesstof"). Oudere website: ontbreekt. */
  canRetry?: boolean
  /** Sinds 6 nov 2026: bij status processing wanneer het maken begon (ISO, UTC) en de verwachte duur in seconden. */
  processingStartedAt?: string | null
  processingEtaSeconds?: number | null
}

export type ExtraPart = 'begrippen' | 'tabellen'

export type TestMode = 'oefenen' | 'proeftoets' | 'herhaling'

export interface TestListItem {
  id: number
  title: string
  mode: TestMode
  score: number | null
  maxScore: number | null
  grade: number | null
  createdAt: string
  finishedAt: string | null
  questionCount: number
  answered: number
}

export interface AnswerRow {
  position: number
  answer: string
  score: number | null
  feedback: string | null
}

export interface Test {
  id: number
  title: string
  mode: TestMode
  lessonIds: number[]
  questions: TestQuestion[]
  score: number | null
  maxScore: number | null
  grade: number | null
  createdAt: string
  finishedAt: string | null
  answers: AnswerRow[]
}

export interface Grade {
  oordeel: 'goed' | 'deels' | 'fout'
  feedback: string
  score: number
  correctAnswer: number | string
  explanation: string
}

export interface VersionCheck {
  minSupported: string
  recommended: string
  message: string | null
}

export interface Invite {
  email: string
  accepted_at: string | null
}

/** Ambassadeursbeloning (sinds 8 nov 2026): een vriend nam een jaar, jij krijgt een gratis maand. */
export interface Reward {
  friend: string
  /** wacht = bedenktijd van de vriend loopt nog; tegoed = gaat in als je app-abonnement stopt. */
  status: 'wacht' | 'gegeven' | 'tegoed'
  dueAt: string | null
  /** periode (gratis maand erachter), apple of google (app-abonnement een maand later verlengd) */
  how: string | null
  startsAt: string | null
  endsAt: string | null
}
