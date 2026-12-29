export const $ = selector => document.querySelector(selector)
export const esc = value => String(value).replaceAll('&', '&amp;').replaceAll('<', '&lt;')
  .replaceAll('>', '&gt;').replaceAll('"', '&quot;')
export const fmt = (n, digits = 0) => n.toLocaleString('en-US', {maximumFractionDigits: digits})
export const money = (n, currency = 'ADA') => (currency === 'USD' ? '$' : '₳') + fmt(n)
export const compact = (n, currency = 'ADA') =>
  (currency === 'USD' ? '$' : '₳') + n.toLocaleString('en-US', {notation: 'compact', maximumFractionDigits: 2})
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
  overview:'M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z',
  rails:'m2 7 10-5 10 5-10 5z M2 12l10 5 10-5M2 17l10 5 10-5',
  contracts:'M5 21V3l3 2 4-2 4 2 3-2v18l-3-2-4 2-4-2z M9 10h6M9 14h4',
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
export const definitions = {
  snapshot: ['Data sources', 'This snapshot joins public records by proposal, author and vendor IDs. The pipeline checks the itemized amounts before publishing. Each provider may update on a different schedule.',
    [site + '/data/treasury.json', directory, koios + 'tip', withdrawals, sundae, milestones, catalyst, github + '/blob/main/scripts/build-data.mjs']],
  balance: ['Treasury balance', 'ADA held by the Cardano treasury at the latest recorded epoch. The dollar estimate uses the ADA price at the time of the snapshot.', [koios + 'totals?order=epoch_no.desc&limit=2', price]],
  price: ['ADA price', 'The estimated value of one ADA in US dollars at the time of the snapshot.', [price]],
  cip1694: ['CIP-1694 withdrawals', 'An enacted withdrawal authorizes a transfer from the treasury. Final spending requires separate evidence. Each quarter groups actions by enactment date and excludes pending requests.', [withdrawals, koios + 'account_info']],
  intersect: ['Intersect contracts', 'Vendors withdraw funds as they meet contract milestones. Enacted CIP-1694 withdrawals fund these contracts, so counting both would count the same money twice. The remaining amount excludes cancelled commitments.', [sundae, 'https://treasury.sundae.fi/']],
  catalyst: ['Project Catalyst', 'Awards are project budgets. Distributed funds are payments recorded in the milestone module. The ledger counts a project as complete if the milestone tracker or project page records completion, or the full budget has been distributed. The published project status may differ. Fund 9 uses USD and later funds use ADA.', [milestones, catalyst]],
  entities: ['Funded entities', 'A direct authorization names one mapped entity. A shared authorization shows the full action for each linked entity. Never sum shared amounts across entities. Public evidence connects names to proposals.', [directory, github + '/blob/main/config/entities.json']],
  people: ['People and roles', 'The first listed author or submitter counts as lead or solo. Others count as co-proposers. Amounts cover whole projects and do not measure personal income. Completed counts refer to Catalyst projects.', [directory, catalyst, withdrawals]],
  proposals: ['Proposal explorer', 'Each row is an enacted withdrawal, a vendor contract or a Catalyst award. Intersect uses money authorized through CIP-1694. Compare these records separately. A dash means a payment figure does not apply or is unavailable. For Catalyst, “Counted complete” includes full distributions and recorded milestone completions even if the project page lists a different status.', [directory, withdrawals, sundae, milestones]]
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
  const primary = {cip1694: 'Cardanoscan', intersect: 'Sundae', catalyst: 'Milestones'}[p.rail]
  // The pipeline can supply a fallback project page or multiple report URLs.
  const extra = (p.reportUrl || '').trim().split(/\s+/).map(url => {
    if (!url || url === p.sourceUrl) return ''
    let label = {cip1694: 'Metadata', intersect: 'Contract', catalyst: 'Close-out report'}[p.rail]
    if (p.rail === 'catalyst') {
      if (/^https:\/\/((app\.)?projectcatalyst\.io|cardano\.ideascale\.com)\//i.test(url)) label = 'Project'
      if (url.startsWith('https://www.youtube.com/')) label = 'Video'
    }
    return link(url, label)
  }).join('')
  const missing = p.rail === 'catalyst' && p.completed && !extra && p.reportUrl !== p.sourceUrl
  return `<div class="proof">${link(p.sourceUrl, primary)}${extra}${missing ? '<small>Report unavailable</small>' : ''}</div>`
}

export function info(key) {
  return `<button class="info" aria-label="About ${definitions[key][0]}" aria-haspopup="dialog" data-info="${key}">${icon('info')}</button>`
}

export function inspect(type, row, title = row.name || row.title) {
  return `<button class="inspect-name" data-inspect="${esc(type + ':' + row.id)}">${esc(title)}</button>`
}

export function figure(label, value, source, display = value) {
  return `<button class="number" data-copy="${esc(label)}" data-value="${esc(value)}" data-source="${esc(source)}"
    aria-label="${esc(label)} ${esc(value)}, copy with source" title="${esc(value)} · Copy with source">${esc(display)}</button>`
}

export function amount(label, n, source, currency = 'ADA', short = false) {
  return figure(label, money(n, currency), source, short ? compact(n, currency) : money(n, currency))
}

export function status({status: word, completed}) {
  const [tone, symbol] = ({
    Completed: ['up', '✓'], Cancelled: ['down', '×'], 'Closed (partial/cancelled)': ['warning', '◩'],
    Enacted: ['blue', '✓'], 'In progress': ['blue', '◐'], Active: ['blue', '●']
  })[word] || ['muted', '○']
  const counted = completed && word !== 'Completed' ? '<small class="up">✓ Counted complete</small>' : ''
  return `<span class="status ${tone}">${symbol} ${esc(word)}</span>${counted}`
}

export const pngButton = `<button class="png" data-png title="Download share card" aria-label="Download PNG share card">${icon('download')} PNG</button>`

export function progress(total, paid, cancelled = 0) {
  const scaled = n => total ? Math.min(100, Math.max(0, 100 * n / total)) : 0
  return `<svg class="track" viewBox="0 0 100 6" preserveAspectRatio="none" aria-hidden="true">
    <rect width="100" height="6" fill="var(--grid)"/>
    <rect width="${scaled(paid)}" height="6" fill="var(--blue)"/>
    <rect x="${scaled(paid)}" width="${scaled(cancelled)}" height="6" fill="var(--axis)"/>
  </svg>`
}
