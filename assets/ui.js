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
  changelog:'M3 11a9 9 0 1 1 2 7M3 5v6h6M12 7v5l4 2',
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
    [koios + 'tip', withdrawals, sundae, milestones, catalyst, github + '/blob/main/scripts/build-data.mjs']],
  ncl: ['Net Change Limit (NCL)', 'The limit caps the ADA that governance can authorize for treasury withdrawals in a budget period. Each withdrawal counts in the epoch it was enacted. Remaining capacity equals the ceiling minus enacted withdrawals. Pending requests leave that capacity unchanged.', [site + '/data/treasury.json', site + '/config/governance-context.json', withdrawals]],
  balance: ['Treasury balance', 'ADA held by the Cardano treasury at the latest recorded epoch. The dollar estimate uses the ADA price at the time of the snapshot.', [koios + 'totals?order=epoch_no.desc&limit=74', price]],
  history: ['Treasury balance · 1 year', 'Each point shows the on-chain treasury balance for one epoch. The one-year change compares the first and last balances shown. Use the arrow keys to inspect epochs and Enter to copy the selected figure.', [koios + 'totals?order=epoch_no.desc&limit=74']],
  monthly: ['Monthly disbursements', 'Each bar shows ADA withdrawn from Intersect contracts in that month. The count is the number of milestones paid. Monthly and contract amounts are rounded independently to whole ADA. Use the arrow keys to inspect months and Enter to copy.', [sundae, 'https://treasury.sundae.fi/']],
  votes: ['Governance votes', 'DRep Yes is the share of voting power in support. CC Yes / No counts Constitutional Committee votes cast. The threshold note marks at least 67% DRep support with a committee No vote and insufficient committee approval. Votes are final for expired or dropped actions. A dash means no value is available or no ADA was requested.', [site + '/data/treasury.json', koios + 'proposal_voting_summary']],
  price: ['ADA price', 'The estimated value of one ADA in US dollars at the time of the snapshot.', [price]],
  cip1694: ['CIP-1694 withdrawals', 'An enacted withdrawal authorizes a transfer from the treasury. Final spending requires separate evidence. Each quarter groups actions by enactment date and excludes pending requests.', [withdrawals, koios + 'account_info']],
  intersect: ['Intersect contracts', 'Vendors withdraw funds as they meet contract milestones. Enacted CIP-1694 withdrawals fund these contracts, so counting both would count the same money twice. The remaining amount excludes cancelled commitments.', [sundae, 'https://treasury.sundae.fi/']],
  catalyst: ['Project Catalyst', 'Awards are project budgets. Distributed funds are recorded payments. Completion follows published project status. Funds 2–9 use USD and later funds use ADA. Fund completion shows completed projects as a share of all projects in that fund.', [milestones, catalyst]],
  delivery: ['Catalyst delivery', 'Completion rate = Completed ÷ (Completed + Cancelled). Active projects are excluded, including stalled projects. A dash means there are no resolved grants. Counts cover the whole team’s Catalyst projects. Close-out reports count records flagged by the source, even if a link is unavailable.', [directory, milestones, catalyst]],
  poa: ['Proof of Achievement', 'PoA milestones show signed-off milestones against the planned total. Completed projects count all planned milestones. Last activity uses the latest recorded sign-off, completion or start date. Stalled projects are active with at least six months without recorded activity. Funds 2–8 have archive dates only and no milestone tracking.', [milestones, catalyst, directory]],
  entities: ['Funded entities', 'A direct authorization names one mapped entity. A shared authorization shows the full action for each linked entity. Never sum shared amounts across entities. Public evidence connects names to proposals.', [directory, github + '/blob/main/config/entities.json']],
  people: ['People and roles', 'The first listed author or submitter counts as lead or solo. Others count as co-proposers. Amounts cover whole projects and do not measure personal income. Completed counts refer to Catalyst projects.', [directory, catalyst, withdrawals]],
  proposals: ['Proposal explorer', 'The funded ledger includes enacted withdrawals, vendor contracts and Catalyst awards. Intersect uses money authorized through CIP-1694. Compare these records separately. The CIP-1694 tabs also show active and expired or dropped actions, excluded from all funded totals.', [directory, withdrawals, sundae, milestones]]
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
  const primary = {cip1694: 'Cardanoscan', intersect: 'Sundae',
    catalyst: p.sourceUrl?.includes('milestones.projectcatalyst.io') ? 'Milestones' : 'Project'}[p.rail]
  // The pipeline can supply a fallback project page or multiple report URLs.
  const extra = (p.reportUrl || '').trim().split(/\s+/).map((url, i) => {
    if (!url || (url === p.sourceUrl && !p.hasCloseoutReport)) return ''
    const label = {cip1694: 'Metadata', intersect: 'Contract',
      catalyst: !p.hasCloseoutReport ? 'Project' : i ? 'Video' : 'Close-out report'}[p.rail]
    return link(url, label)
  }).join('')
  const missing = p.hasCloseoutReport && !extra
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

export function status({status: word, stalledMonths}) {
  const [tone, symbol] = ({
    Completed: ['up', '✓'], Cancelled: ['down', '×'], 'Closed (partial/cancelled)': ['warning', '◩'],
    Enacted: ['blue', '✓'], 'In progress': ['blue', '◐'], Active: ['blue', '●'],
    Expired: ['muted', '○'], Dropped: ['muted', '×']
  })[word] || ['muted', '○']
  const stalled = stalledMonths >= 6 ? `<small class="warning">△ Stalled · ${stalledMonths}m</small>` : ''
  return `<span class="status ${tone}">${symbol} ${esc(word)}</span>${stalled}`
}

export function delivery(profile, short = false) {
  const m = profile.catalyst || profile
  const counts = `${m.completedCount} done / ${m.cancelledCount} cancelled`
  const display = short ? m.completedCount + ' / ' + m.cancelledCount : counts
  if (m.completionRatePct == null) return '<span class="muted">— · ' + display + '</span>'
  const rate = fmt(m.completionRatePct, 1) + '%'
  return figure(profile.name + ' · Catalyst delivery', rate + ' · ' + counts, 'delivery', rate) +
    `<span class="delivery-counts"> · ${display}</span>`
}

export const poa = p => p.milestonesTotal ? (p.milestonesDone ?? '—') + ' / ' + p.milestonesTotal : '—'
export const drepVote = p => p.votes?.drepYesPct == null ? '—' : fmt(p.votes.drepYesPct, 2) + '%'
export const ccVotes = p => (p.votes?.ccYesCast ?? '—') + ' / ' + (p.votes?.ccNoCast ?? '—')
export const voteNote = p => p.drepPassedThreshold && p.ccRejected ? '<small>DRep ≥67% · CC No</small>' : ''

export const pngButton = `<button class="png" data-png title="Download share card" aria-label="Download PNG share card">${icon('download')} PNG</button>`

export function progress(total, paid, cancelled = 0) {
  const scaled = n => total ? Math.min(100, Math.max(0, 100 * n / total)) : 0
  return `<svg class="track" viewBox="0 0 100 6" preserveAspectRatio="none" aria-hidden="true">
    <rect width="100" height="6" fill="var(--grid)"/>
    <rect width="${scaled(paid)}" height="6" fill="var(--blue)"/>
    <rect x="${scaled(paid)}" width="${scaled(cancelled)}" height="6" fill="var(--axis)"/>
  </svg>`
}
