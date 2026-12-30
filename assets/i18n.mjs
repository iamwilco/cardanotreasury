// Zero-dependency i18n engine for treasury.cardanodefi.io.
// Keeps on-chain proposal titles, entity/person names, and verbatim quotes untranslated
// while localizing every UI chrome label, tooltip, summary, filter, and share card.

export const LANGUAGES = [
  {code: 'en', label: 'English', short: 'EN', locale: 'en-US', cjk: false},
  {code: 'ja', label: '日本語', short: 'JA', locale: 'ja-JP', cjk: true},
  {code: 'es', label: 'Español', short: 'ES', locale: 'es-ES', cjk: false},
  {code: 'fr', label: 'Français', short: 'FR', locale: 'fr-FR', cjk: false},
  {code: 'de', label: 'Deutsch', short: 'DE', locale: 'de-DE', cjk: false},
  {code: 'pt', label: 'Português', short: 'PT', locale: 'pt-BR', cjk: false},
  {code: 'zh', label: '简体中文', short: 'ZH', locale: 'zh-CN', cjk: true},
  {code: 'vi', label: 'Tiếng Việt', short: 'VI', locale: 'vi-VN', cjk: false},
  {code: 'sw', label: 'Kiswahili', short: 'SW', locale: 'sw-KE', cjk: false}
]
export const SUPPORTED_LANGS = LANGUAGES.map(l => l.code)
const byCode = new Map(LANGUAGES.map(l => [l.code, l]))

let current = 'en'
const cache = new Map()

export function normalizeLang(raw) {
  if (!raw) return null
  const base = String(raw).toLowerCase().trim().split(/[-_]/)[0]
  return byCode.has(base) ? base : null
}

export function detectLang({search = '', stored = '', navigatorLangs = []} = {}) {
  const fromUrl = normalizeLang(new URLSearchParams(search).get('lang'))
  if (fromUrl) return fromUrl
  const fromStorage = normalizeLang(stored)
  if (fromStorage) return fromStorage
  for (const l of navigatorLangs) {
    const match = normalizeLang(l)
    if (match) return match
  }
  return 'en'
}

export async function loadLanguage(lang, request = fetch) {
  const code = normalizeLang(lang) || 'en'
  if (!cache.has('en')) {
    const r = await request(new URL('./i18n/en.json', import.meta.url))
    if (!r.ok) throw Error('Could not load en.json')
    cache.set('en', await r.json())
  }
  if (code !== 'en' && !cache.has(code)) {
    const r = await request(new URL('./i18n/' + code + '.json', import.meta.url))
    if (r.ok) cache.set(code, await r.json())
  }
  current = cache.has(code) ? code : 'en'
  return current
}

export function setMessages(lang, dict) {
  const code = normalizeLang(lang) || 'en'
  if (code === 'en') sourceKeys.clear()
  cache.set(code, dict)
  current = code
}

export const getLang = () => current
export const getLangMeta = (code = current) => byCode.get(code) || byCode.get('en')
export const getLocale = (code = current) => getLangMeta(code).locale

// Source records have no translation IDs. Match complete, reviewed wording only.
// If a publisher changes a note, display the new original until it is translated.
const sourceKeys = new Map()
export function sourceText(prefix, original) {
  if (current === 'en' || !cache.has('en')) return original
  if (!sourceKeys.has(prefix)) {
    const keys = Object.entries(cache.get('en')).filter(([key]) => key.startsWith(prefix))
    sourceKeys.set(prefix, new Map(keys.map(([key, text]) => [text, key])))
  }
  const key = sourceKeys.get(prefix).get(original)
  return key ? t(key) : original
}

export function t(key, vars) {
  const dict = cache.get(current)
  const fallback = cache.get('en')
  let text = dict?.[key] ?? fallback?.[key] ?? key
  if (vars) {
    for (const [k, v] of Object.entries(vars)) {
      text = text.replaceAll('{' + k + '}', String(v))
    }
  }
  return text
}
