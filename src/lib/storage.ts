/**
 * Veilige opslag via expo-secure-store (iOS Keychain / Android Keystore).
 * Sleutels beginnen met `studiemaat_`. Nooit direct expo-secure-store gebruiken in componenten.
 *
 * iOS en de vergrendelde telefoon (Sentry, 15 nov 2026: "KeyChainException: User interaction is not allowed"):
 * expo-secure-store bewaart standaard met WHEN_UNLOCKED, dus alleen leesbaar terwijl de telefoon ontgrendeld is.
 * iOS start apps soms al vooraf op de achtergrond ("prewarming"), en de app kan ook op de achtergrond nog even
 * doorlopen (bv. de les die verwerkt wordt elke 5 s opvragen) terwijl het scherm op slot gaat. Lezen faalt dan.
 * Daarom:
 * - alles bewaren met AFTER_FIRST_UNLOCK: leesbaar zodra de telefoon na het aanzetten één keer ontgrendeld is
 *   (gaat net als WHEN_UNLOCKED mee in een versleutelde back-up naar een nieuwe telefoon);
 * - bestaande sleutels één keer opnieuw bewaren met die instelling (`migrate`), want bijwerken verandert hem niet;
 * - het sessietoken in het geheugen houden, zodat niet elk verzoek de sleutelhanger leest;
 * - lukt lezen of bewaren toch niet, dan wachten tot de app weer actief is en het opnieuw proberen.
 *   Een leesfout is nooit "geen token": dan zou de leerling onterecht uitgelogd worden.
 */

import * as Crypto from 'expo-crypto'
import * as SecureStore from 'expo-secure-store'
import { AppState, Platform } from 'react-native'

import type { Me } from '@/api/types'

const TOKEN_KEY = 'studiemaat_token'
const ME_KEY = 'studiemaat_me'
const DEVICE_KEY = 'studiemaat_device'
const LOGIN_SECRET_KEY = 'studiemaat_login_secret'
const AI_CONSENT_KEY = 'studiemaat_ai_consent'
const WEERGAVE_KEY = 'studiemaat_weergave'
const MARK_KEY = 'studiemaat_arceerkleur'
/** Staat er 'ja' in, dan zijn de sleutels hierboven al opnieuw bewaard met AFTER_FIRST_UNLOCK. */
const MIGRATED_KEY = 'studiemaat_keychain_v2'

const OPTIONS: SecureStore.SecureStoreOptions = { keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK }

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms))

/** Wacht tot de app op de voorgrond staat (meteen klaar als dat al zo is). */
function whenActive(): Promise<void> {
  if (AppState.currentState === 'active') return Promise.resolve()
  return new Promise((resolve) => {
    const sub = AppState.addEventListener('change', (state) => {
      if (state !== 'active') return
      sub.remove()
      resolve()
    })
  })
}

/**
 * Sleutelhanger-actie met herkansing: bij een fout wachten tot de app actief is (telefoon ontgrendeld) en
 * opnieuw, hooguit 4 keer. Lukt het dan nog niet, dan gaat de fout door (en komt hij in Sentry).
 */
async function withRetry<T>(action: () => Promise<T>): Promise<T> {
  for (let attempt = 1; ; attempt++) {
    try {
      return await action()
    } catch (e) {
      if (attempt >= 4) throw e
      await whenActive()
      await sleep(attempt * 500)
    }
  }
}

/**
 * Eén keer per installatie (iOS): bestaande sleutels opnieuw bewaren met AFTER_FIRST_UNLOCK. Alleen terwijl de app
 * actief is, en alle lezen en bewaren hieronder wacht hierop, zodat niemand een sleutel ziet die even weg is.
 */
let migration: Promise<void> | null = null
function migrate(): Promise<void> {
  if (Platform.OS !== 'ios') return Promise.resolve()
  migration ??= (async () => {
    try {
      await whenActive()
      if ((await SecureStore.getItemAsync(MIGRATED_KEY)) === 'ja') return
      const keys = [TOKEN_KEY, ME_KEY, DEVICE_KEY, LOGIN_SECRET_KEY, AI_CONSENT_KEY, WEERGAVE_KEY, MARK_KEY]
      for (const key of keys) {
        const value = await SecureStore.getItemAsync(key)
        if (value === null) continue
        // Bijwerken laat de oude instelling staan, dus eerst weg en dan opnieuw (direct na elkaar, op de voorgrond).
        await SecureStore.deleteItemAsync(key)
        await withRetry(() => SecureStore.setItemAsync(key, value, OPTIONS))
      }
      await SecureStore.setItemAsync(MIGRATED_KEY, 'ja', OPTIONS)
    } catch {
      // Niet erg: de volgende start probeert het opnieuw. De sleutels zelf werken gewoon.
    }
  })()
  return migration
}

async function read(key: string): Promise<string | null> {
  await migrate()
  return withRetry(() => SecureStore.getItemAsync(key))
}

async function write(key: string, value: string): Promise<void> {
  await migrate()
  await withRetry(() => SecureStore.setItemAsync(key, value, OPTIONS))
}

async function remove(key: string): Promise<void> {
  await migrate()
  await withRetry(() => SecureStore.deleteItemAsync(key))
}

/** Willekeurige tekst van letters, cijfers, - en _ (zoals de website verwacht). */
function randomId(bytes: number): string {
  const raw = Crypto.getRandomBytes(bytes)
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_'
  return Array.from(raw, (b) => alphabet[b % 64]).join('')
}

/** Sessietoken in het geheugen (undefined = nog niet gelezen); elk verzoek naar de website vraagt erom. */
let tokenCache: string | null | undefined
export async function getToken(): Promise<string | null> {
  if (tokenCache !== undefined) return tokenCache
  const token = await read(TOKEN_KEY)
  // Intussen ingelogd of uitgelogd? Dan wint die nieuwere stand.
  if (tokenCache === undefined) tokenCache = token
  return tokenCache
}

export async function saveSession(token: string, me: Me) {
  tokenCache = token
  await Promise.all([write(TOKEN_KEY, token), saveMe(me)])
}

export async function clearSession() {
  tokenCache = null
  await Promise.all([remove(TOKEN_KEY), remove(ME_KEY)])
}

/** Laatst bekende accountgegevens, zodat de app meteen iets kan laten zien bij het opstarten. */
export const saveMe = (me: Me) => write(ME_KEY, JSON.stringify(me))

export async function getMe(): Promise<Me | null> {
  const raw = await read(ME_KEY)
  if (!raw) return null
  try {
    return JSON.parse(raw) as Me
  } catch {
    return null
  }
}

/** Vast apparaatnummer van deze installatie (zoals de cookie sm_apparaat op de website). */
let deviceCache: string | null = null
export async function getDeviceId(): Promise<string> {
  if (deviceCache) return deviceCache
  let id = await read(DEVICE_KEY)
  if (!id) {
    id = randomId(16)
    await write(DEVICE_KEY, id)
  }
  deviceCache = id
  return id
}

/**
 * Geheim van de lopende inlogpoging. De mailcode werkt alleen samen met dit geheim, zodat iemand die
 * de mail ziet er op een ander apparaat niets mee kan. Na inloggen weg.
 */
export async function loginSecret(fresh: boolean): Promise<string> {
  const have = fresh ? null : await read(LOGIN_SECRET_KEY)
  if (have) return have
  const secret = randomId(32)
  await write(LOGIN_SECRET_KEY, secret)
  return secret
}

export const clearLoginSecret = () => remove(LOGIN_SECRET_KEY)

/** Toestemming om foto's door een AI te laten verwerken (verplicht van Apple, eenmalig per installatie). */
export const hasAiConsent = async () => (await read(AI_CONSENT_KEY)) === 'ja'
export const saveAiConsent = () => write(AI_CONSENT_KEY, 'ja')

/** Weergave van de app: automatisch (zoals de telefoon), licht of donker. Alleen op dit toestel. */
export type Weergave = 'auto' | 'licht' | 'donker'
export async function getWeergave(): Promise<Weergave> {
  const v = await read(WEERGAVE_KEY)
  return v === 'licht' || v === 'donker' ? v : 'auto'
}
export const saveWeergave = (v: Weergave) => write(WEERGAVE_KEY, v)

/** Arceerkleur van de belangrijkste stof in uittreksels (zoals op de website). Alleen op dit toestel. */
export type MarkColor = 'geel' | 'roze' | 'groen' | 'blauw' | 'oranje'
export async function getMarkColor(): Promise<MarkColor> {
  const v = await read(MARK_KEY)
  return v === 'roze' || v === 'groen' || v === 'blauw' || v === 'oranje' ? v : 'geel'
}
export const saveMarkColor = (v: MarkColor) => write(MARK_KEY, v)
