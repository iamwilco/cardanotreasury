import {getLangMeta, LANGUAGES, t} from './i18n.mjs'
import {recordKey} from './model.mjs'

export const $ = selector => document.querySelector(selector)
export const esc = value => String(value).replaceAll('&', '&amp;').replaceAll('<', '&lt;')
  .replaceAll('>', '&gt;').replaceAll('"', '&quot;')
export const fmt = (n, digits = 0) => n.toLocaleString('en-US', {maximumFractionDigits: digits})
const symbols = {ADA: '₳', USD: '$', EUR: '€', GBP: '£'}
export const money = (n, currency = 'ADA') => symbols[currency] + fmt(n)
export const compact = (n, currency = 'ADA') =>
  symbols[currency] + n.toLocaleString('en-US', {notation: 'compact', maximumFractionDigits: 2})
export const pct = (value, total) => total ? fmt(value / total * 100, 1) + '%' : '—'
export const stamp = date => date.slice(0, 16).replace('T', ' ') + ' UTC'
export const site = 'https://treasury.cardanodefi.io'
export const github = 'https://github.com/iamwilco/cardanotreasury'

const paths = {
  download:'M12 3v12m-5-5 5 5 5-5M4 16v4h16v-4',
  panel:'M3 4h18v16H3zM9 4v16M16 9l-3 3 3 3',
  chain:'M10 14a5 5 0 0 0 7 0l4-4a5 5 0 0 0-7-7l-2 2M14 10a5 5 0 0 0-7 0l-4 4a5 5 0 0 0 7 7l2-2',
  out:'M6 18 18 6M7 6h11v11',
  menu:'M3 6h18M3 12h18M3 18h18',
  reports:'M12 6Q7 3 2 5v14q5-2 10 1 5-3 10-1V5q-5-2-10 1v14',
  changelog:'M3 11a9 9 0 1 1 2 7M3 5v6h6M12 7v5l4 2',
  overview:'M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z',
  rails:'m2 7 10-5 10 5-10 5z M2 12l10 5 10-5M2 17l10 5 10-5',
  contracts:'M5 21V3l3 2 4-2 4 2 3-2v18l-3-2-4 2-4-2z M9 10h6M9 14h4',
  cdh:'M3 4h18v5H3z M5 9v11h14V9 M10 13h4',
  entities:'M12 2l9 5v10l-9 5-9-5V7zM3 7l9 5 9-5M12 12v10',
  treasury:'M2 9V7l10-5 10 5v2zM5 12v6m5-6v6m4-6v6m5-6v6M2 21h20',
  proposals:'M4 3h16v18H4zM4 9h16M4 15h16M10 3v18',
  sources:'M3 6a9 3.5 0 1 0 18 0A9 3.5 0 1 0 3 6v12a9 3.5 0 0 0 18 0V6 M3 12a9 3.5 0 0 0 18 0',
  moon:'M21 14A9.4 9.4 0 0 1 10 3a9.3 9.3 0 1 0 11 11Z',
  sun:'M12 7a5 5 0 1 0 .01 0M12 1v2m0 18v2M1 12h2m18 0h2M4 4l1.5 1.5m13 13L20 20M4 20l1.5-1.5m13-13L20 4',
  info:'M12 2a10 10 0 1 0 .01 0M12 11v5m0-9v.4',
  copy:'M9 9h12v12H9zM15 6V3H3v12h3',
  arrow:'M3 12h17l-6-6m6 6-6 6', next:'m9 6 6 6-6 6', close:'M5 5l14 14M19 5 5 19',
  search:'M10 3a7 7 0 1 0 .01 0M15 15l6 6',
  dreps:'M4 13h3l2 3h6l2-3h3l2 8H2z M7 11V3h10v8M10 7l1.5 1.5L14 6',
  people:'M15 21v-2a5 5 0 0 0-5-5H7a5 5 0 0 0-5 5v2M12 7a3.5 3.5 0 1 0-7 0 3.5 3.5 0 1 0 7 0M16 4a3.5 3.5 0 0 1 0 6.5M18 14q4 1 4 6',
  catalyst:'M12 2a10 10 0 1 0 .01 0M12 6a6 6 0 1 0 .01 0M12 10a2 2 0 1 0 .01 0',
  directory:'M3 5h18v16H3zM7 3v4m10-4v4M7 12h10M7 16h6',
  back:'M21 12H4l6-6m-6 6 6 6'
}
export const icon = name => `<svg class="icon" aria-hidden="true" viewBox="0 0 24 24"><path d="${paths[name]}"/></svg>`

const koios = 'https://api.koios.rest/api/v1/'
const withdrawals = koios + 'proposal_list?proposal_type=eq.TreasuryWithdrawals&enacted_epoch=not.is.null'
const sundae = 'https://api.treasury.sundae.fi/graphql'
const milestones = 'https://milestones.projectcatalyst.io/'
const catalyst = 'https://projectcatalyst.io/'
const directory = site + '/data/directory.json'
const price = 'https://coins.llama.fi/prices/current/coingecko:cardano'
export const sources = {
  dreps: [site + '/data/dreps.json', ...['drep_list', 'drep_info', 'drep_metadata', 'drep_updates', 'proposal_list', 'vote_list'].map(path => koios + path),
    'https://cips.cardano.org/cip/CIP-0100', 'https://cips.cardano.org/cip/CIP-0119', 'https://cips.cardano.org/cip/CIP-1694'],
  cdh: [site + '/data/cdh-archive.json'],
  snapshot: [koios + 'tip', withdrawals, sundae, milestones, catalyst, github + '/blob/main/scripts/build-data.mjs'],
  ncl: [site + '/data/treasury.json', site + '/config/governance-context.json', withdrawals],
  balance: [koios + 'totals?order=epoch_no.desc&limit=74', price],
  history: [site + '/data/treasury.json', koios + 'totals?order=epoch_no.desc', 'https://coins.llama.fi/chart/coingecko:cardano'],
  health: [site + '/data/treasury.json', withdrawals, price, sundae, koios + 'drep_list', koios + 'drep_info'],
  monthly: [sundae, 'https://treasury.sundae.fi/'],
  votes: [site + '/data/treasury.json', koios + 'proposal_voting_summary'],
  price: [price],
  cip1694: [withdrawals, koios + 'account_info'],
  intersect: [sundae, 'https://treasury.sundae.fi/'],
  catalyst: [milestones, catalyst],
  delivery: [directory, milestones, catalyst],
  poa: [milestones, catalyst, directory],
  entities: [directory, github + '/blob/main/config/entities.json'],
  people: [directory, catalyst, withdrawals],
  proposals: [directory, withdrawals, sundae, milestones]
}

export function languageSelect(full = false) {
  const current = getLangMeta()
  const options = LANGUAGES.map(({code, label}) =>
    `<option value="${code}" lang="${code}"${code === current.code ? ' selected' : ''}>${label}</option>`)
  return `<label class="language ${full ? 'full' : 'compact'}">
    <span>${full ? t('site.language') : current.short}</span>
    <select data-language aria-label="${t('site.language')}">${options.join('')}</select>
  </label>`
}

export function link(raw, label) {
  if (!raw) return ''
  const href = raw.replace(/^ipfs:\/\//i, 'https://ipfs.io/ipfs/')
  if (!/^https:\/\/[^/]/i.test(href) || /[\s\\]/.test(href)) return ''
  try {
    const url = new URL(href)
    if (url.username || url.password) return ''
    return `<a href="${esc(url.href)}" target="_blank" rel="noopener noreferrer">${esc(label)} ↗</a>`
  } catch { return '' }
}

export function proofLinks(p) {
  const primary = {cip1694: 'cardanoscan', intersect: 'sundae',
    catalyst: p.sourceUrl?.includes('milestones.projectcatalyst.io') ? 'milestones' : 'project'}[p.rail]
  // The pipeline can supply a fallback project page or multiple report URLs.
  const extra = (p.reportUrl || '').trim().split(/\s+/).map((url, i) => {
    if (!url || (url === p.sourceUrl && !p.hasCloseoutReport)) return ''
    const label = {cip1694: 'metadata', intersect: 'contract',
      catalyst: !p.hasCloseoutReport ? 'project' : i ? 'video' : 'closeoutReport'}[p.rail]
    return link(url, t('proof.' + label))
  }).join('')
  const missing = p.hasCloseoutReport && !extra
  return `<div class="proof">${link(p.sourceUrl, t('proof.' + primary))}${extra}${missing ? '<small>' + t('proof.reportUnavailable') + '</small>' : ''}</div>`
}

export function info(key) {
  const about = t('action.about', {topic: t('def.' + key + '.title')})
  return `<button class="info" aria-label="${esc(about)}" aria-haspopup="dialog" data-info="${key}">${icon('info')}</button>`
}

export function inspect(type, row, title = row.name || row.title) {
  return `<button class="inspect-name" data-inspect="${esc(recordKey(type, row))}">${esc(title)}</button>`
}

export function figure(label, value, source, display = value) {
  return `<button class="number" data-copy="${esc(label)}" data-value="${esc(value)}" data-source="${esc(source)}"
    aria-label="${esc(t('action.copyValueAria', {label, value}))}" title="${esc(value)} · ${t('action.copyWithSource')}">${esc(display)}</button>`
}

export function amount(label, n, source, currency = 'ADA', short = false) {
  return figure(label, money(n, currency), source, short ? compact(n, currency) : money(n, currency))
}

const statuses = {'In progress': 'InProgress', 'Closed (partial/cancelled)': 'ClosedPartial', 'Declined payment': 'Declined'}
export function statusLabel(raw) {
  const key = 'status.' + (statuses[raw] || raw)
  const label = t(key)
  return label === key ? raw : label
}

export function periodLabel(raw) {
  const [, quarter, year] = /^Q(\d) (\d{4})$/.exec(raw) || []
  if (quarter) return t('overview.quarter', {n: quarter, year})
  return raw.replace(/^Epoch (\d+)$/, (_, epoch) => t('site.epochLabel', {epoch}))
    .replace(/^Fund (\d+)$/, (_, n) => t('col.fund') + ' ' + n)
    .replace(/^Pilot (\d+)$/, (_, year) => t('period.pilot', {year}))
    .replace(/^Intersect Treasury Contracts (\d+)$/, (_, n) => t('period.intersect', {n}))
}

const kinds = {Company: 'company', Organisation: 'org', 'DAO / Collective': 'dao', Protocol: 'protocol', 'CIP-108 Author': 'author'}
export const kindLabel = raw => kinds[raw] ? t('kind.' + kinds[raw]) : raw
export const proposalCount = count => t(count === 1 ? 'drawer.proposalOne' : 'drawer.proposalMany', {count: fmt(count)})
export const stageLabel = rail => t('drawer.' + ({cip1694: 'authorized', intersect: 'contracted', catalyst: 'awarded'})[rail])
export const paidLabel = rail => rail === 'cip1694' ? null : t(rail === 'intersect' ? 'drawer.disbursed' : 'drawer.distributed')
export const nclTitle = period => t('overview.nclTitle', {years: period.label.split(' ')[0]})

export const drepStatusLabel = word => word === 'Active' ? t('dr.active') : statusLabel(word)

export function status({status: word, stalledMonths, stalledTier, idleDays}, label = statusLabel(word)) {
  const [tone, symbol] = ({
    Completed: ['up', '✓'], Cancelled: ['down', '×'], 'Closed (partial/cancelled)': ['warning', '◩'],
    Enacted: ['blue', '✓'], 'In progress': ['blue', '◐'], Active: ['blue', '●'],
    'Declined payment': ['warning', '×'], Closed: ['muted', '◼'], Published: ['muted', '◇'],
    Inactive: ['warning', '◐'], Retired: ['muted', '○'], Expired: ['muted', '○'], Dropped: ['muted', '×']
  })[word] || ['muted', '○']
  const stalled = stalledMonths >= 6 ? `<small class="warning">△ ${t('status.stalledBadge', {months: stalledMonths})}</small>` : ''
  const idle = ['idle90', 'idle180'].includes(stalledTier) && idleDays != null ?
    ' · ' + t('status.idle', {days: fmt(idleDays)}) : ''
  return `<span class="status ${tone}">${symbol} ${esc(label)}</span>${stalled}${idle}`
}

export function delivery(profile, short = false) {
  const m = profile.catalyst || profile
  const counts = t('delivery.counts', {done: m.completedCount, cancelled: m.cancelledCount})
  const display = short ? m.completedCount + ' / ' + m.cancelledCount : counts
  if (m.completionRatePct == null) return '<span class="muted">— · ' + display + '</span>'
  const rate = fmt(m.completionRatePct, 1) + '%'
  return figure(profile.name + ' · ' + t('delivery.title'), rate + ' · ' + counts, 'delivery', rate) +
    `<span class="delivery-counts"> · ${display}</span>`
}

export const poa = p => p.milestonesTotal ? (p.milestonesDone ?? '—') + ' / ' + p.milestonesTotal : '—'
export const drepVote = p => p.votes?.drepYesPct == null ? '—' : fmt(p.votes.drepYesPct, 2) + '%'
export const ccVotes = p => (p.votes?.ccYesCast ?? '—') + ' / ' + (p.votes?.ccNoCast ?? '—')
export const voteNote = p => p.drepPassedThreshold && p.ccRejected ? '<small>' + t('vote.drepThresholdCcNo') + '</small>' : ''

export const pngButton = (kind = '') => `<button class="png" data-png${kind ? ` data-drep-chart="${esc(kind)}"` : ''} title="${t('action.downloadPng')}" aria-label="${t('action.downloadPngAria')}">${icon('download')} PNG</button>`

export function progress(total, paid, cancelled = 0) {
  const scaled = n => total ? Math.min(100, Math.max(0, 100 * n / total)) : 0
  return `<svg class="track" viewBox="0 0 100 6" preserveAspectRatio="none" aria-hidden="true">
    <rect width="100" height="6" fill="var(--grid)"/>
    <rect width="${scaled(paid)}" height="6" fill="var(--blue)"/>
    <rect x="${scaled(paid)}" width="${scaled(cancelled)}" height="6" fill="var(--axis)"/>
  </svg>`
}
