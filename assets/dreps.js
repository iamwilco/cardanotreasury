import {t} from './i18n.mjs'
import {drepName, shortDrep} from './model.mjs'
import {amount, drepStatusLabel, esc, figure, fmt, info, inspect, link, money, pngButton, site, stamp, status} from './ui.js'
import {stakeForm} from './account.js'

const percent = n => n == null ? '—' : fmt(n, 2) + '%'
const power = r => r.votingPowerAda == null ? t('dr.na') : money(r.votingPowerAda) + ' · ' + percent(r.sharePct)
const participation = r => `${fmt(r.votesCast)} / ${fmt(r.eligibleActions)} · ${percent(r.participationPct)}`
const split = r => [r.yesCount, r.noCount, r.abstainCount].join(' / ')
const labels = () => ['Y', 'N', 'A'].map(k => t('dr.' + k)).join(' / ')
const drepStatus = r => status(r, drepStatusLabel(r.status))
const metric = (label, value) => figure(label, value, 'dreps')
const ada = (label, value) => amount(label, value, 'dreps', 'ADA', true)
const denominator = (s, basis) => basis === 'named' ? s.activeNamedStakeAda : s.withdrawalDenominatorAda
const origin = data => ({source: site + '/data/dreps.json · Koios', generatedAt: data.generatedAt})
const expiring = r => r.active && r.epochsUntilExpiry != null && r.epochsUntilExpiry <= 3
const bands = ['high75Plus', 'mid1To74', 'zero', 'noVotes']
const bandNames = () => ['≥75%', '1–74%', '0%', t('dr.noVotes')]
const band = r => !r.votesCast ? 'noVotes' : r.rationalePct >= 75 ? 'high75Plus' : r.rationalePct > 0 ? 'mid1To74' : 'zero'
const statuses = ['Active', 'all', 'Inactive', 'Retired', 'expiring']
export const drepPageSize = 50

export function drepFilters(p) {
  const page = Number(p.get('page'))
  return {
    basis: p.get('basis') === 'withdrawalAdjusted' ? 'withdrawalAdjusted' : 'named',
    status: statuses.includes(p.get('status')) ? p.get('status') : 'Active',
    rationale: bands.includes(p.get('rationale')) ? p.get('rationale') : '',
    voters: p.get('voters') === '1', query: p.get('q') || '',
    sort: drepColumns.some(c => c.get && c.key === p.get('sort')) ? p.get('sort') : 'power',
    desc: p.get('order') !== 'asc', page: Number.isSafeInteger(page) && page > 0 ? page - 1 : 0
  }
}

export function drepParams(f, p) {
  if (f.basis !== 'named') p.set('basis', f.basis)
  if (f.status !== 'Active') p.set('status', f.status)
  if (f.rationale) p.set('rationale', f.rationale)
  if (f.voters) p.set('voters', '1')
  if (f.query) p.set('q', f.query)
  if (f.sort !== 'power') p.set('sort', f.sort)
  if (!f.desc) p.set('order', 'asc')
  if (f.page) p.set('page', f.page + 1)
}

export function drepMatches(r, f) {
  if (f.status === 'expiring' ? !expiring(r) : f.status !== 'all' && f.status !== r.status) return false
  return (!f.rationale || band(r) === f.rationale) && (!f.voters || r.treasury.votesCast > 0)
}

function voteSplit(r) {
  const pieces = [r.yesCount, r.noCount, r.abstainCount]
  return `<span class="dr-split">${pieces.join(' / ')}</span><span class="dr-mini" aria-hidden="true">${pieces.map(n =>
    `<i style="width:${100 * n / (r.votesCast || 1)}%"></i>`).join('')}</span>`
}

function identity(r, rank) {
  const meta = [r.name && shortDrep(r.id), r.hasScript && t('dr.script'), expiring(r) && t('dr.expiring')]
  return `<span class="dr-rank">${rank}</span> ${inspect('drep', r, drepName(r))}<small>${esc(meta.filter(Boolean).join(' · '))}</small>`
}

function column(key, label, get, show, width) {
  return {key, get name() { return label() }, get, show, width}
}
export const drepColumns = [
  column('name', () => 'DRep', drepName, identity, '21%'),
  column('status', () => t('col.status'), r => r.status, drepStatus, '10%'),
  column('power', () => t('dr.power'), r => r.votingPowerAda, r => r.votingPowerAda == null ?
    `<span class="muted" title="${esc(t('dr.retiredNote'))}">${t('dr.na')}</span>` :
    ada(t('dr.power'), r.votingPowerAda) + `<small>${percent(r.sharePct)}</small>`, '12%'),
  column('delegators', () => t('dr.delegators'), r => r.delegators, r => fmt(r.delegators), '10%'),
  column('participation', () => t('dr.participation'), r => r.participationPct, r =>
    `${percent(r.participationPct)}<small>${r.votesCast} / ${r.eligibleActions}</small>`, '12%'),
  column('votes', () => t('dr.votes') + ' · ' + labels(), r => r.votesCast, voteSplit, '13%'),
  column('rationale', () => t('dr.rationale'), r => r.rationalePct, r => percent(r.rationalePct), '10%'),
  column('yesAda', () => t('dr.enactedYes'), r => r.treasury.enactedYesAda, r => ada(t('dr.enactedYes'), r.treasury.enactedYesAda), '12%')
]

function select(key, label, list, value, attr = 'filter') {
  return `<label>${label}<select data-${attr}="${key}">${list.map(([k, name]) =>
    `<option value="${k}"${k === value ? ' selected' : ''}>${name}</option>`).join('')}</select></label>`
}

function controls(f) {
  const options = statuses.map(s => [s, s === 'expiring' ? t('dr.expiring') : s === 'all' ? t('filter.all') : drepStatusLabel(s)])
  return `<div class="dr-controls">
    <input type="search" data-filter="query" autocomplete="off" value="${esc(f.query)}" placeholder="${t('dr.search')}" aria-label="${t('dr.search')}">
    ${select('status', t('col.status'), options, f.status)}
    ${select('rationale', t('dr.rationale'), [['', t('filter.all')], ...bands.map((b, i) => [b, bandNames()[i]])], f.rationale)}
    <label class="dr-voters"><input type="checkbox" data-filter="voters"${f.voters ? ' checked' : ''}>${t('dr.voters')}</label>
    <button data-reset>${t('action.reset')}</button></div>`
}

export function drepCard(data, basis = 'named', r) {
  const s = data.summary, q = s[basis]
  if (r) return {...origin(data), title: 'DRep · ' + drepStatusLabel(r.status), value: drepName(r),
    rows: [[t('dr.power'), power(r)], [t('dr.delegators'), fmt(r.delegators)],
      [t('dr.participation'), participation(r)], [labels(), split(r)], [t('dr.rationale'), percent(r.rationalePct)],
      [t('dr.enactedYes'), money(r.treasury.enactedYesAda)]],
    note: r.id, warning: r.votingPowerAda == null ? t('dr.retiredNote') : t('dr.disclosure')}
  return {...origin(data), title: t('nav.dreps') + ' · ' + t('dr.' + basis), value: money(denominator(s, basis)),
    rows: [[t('health.active') + ' / ' + t('health.registered'), fmt(s.activeWithStakeCount) + ' / ' + fmt(s.totalRegistered)],
      [t('dr.confidence'), money(s.alwaysNoConfidenceAda)], [t('dr.abstain'), money(s.alwaysAbstainAda)],
      [t('dr.quorum'), q.nakamoto50Count + ' / ' + q.supermajority67Count],
      [t('dr.rationale'), percent(s.voting.overallRationalePct)], [t('dr.coverage') + ' ≥75%', percent(s.stakeWeightedRationale.high75PlusPct)]],
    note: t('dr.basisNote')}
}

// Both renderers use unrounded shares. A change of denominator never changes the ranked stakes.
export function drepChart(data, basis, kind) {
  const s = data.summary
  if (kind === 'coverage') {
    const segments = bands.map((key, i) => ({
      value: s.stakeWeightedRationale[key + 'Ada'], color: ['blue', 'ink', 'axis', 'rule'][i]
    }))
    return {...origin(data), title: t('dr.coverage'), value: '≥75% · ' + percent(s.stakeWeightedRationale.high75PlusPct),
      total: s.activeNamedStakeAda, segments, markers: [], note: t('dr.coverageNote'),
      rows: segments.map(({value}, i) => [bandNames()[i], money(value) + ' · ' + percent(100 * value / s.activeNamedStakeAda)])}
  }
  const q = s[basis], total = denominator(s, basis)
  const top = data.dreps.filter(r => r.active && r.votingPowerAda > 0).sort((a,b) => b.votingPowerAda - a.votingPowerAda).slice(0, 10)
  return {...origin(data), title: t('health.governance'), value: percent(q.top10SharePct) + ' · ' + t('health.top'),
    total, segments: top.map(r => ({value: r.votingPowerAda, name: drepName(r), color: 'blue'})), markers: [50, 67],
    note: t('dr.basisNote'), rows: [[t('dr.' + basis), money(total)], [t('health.top'), percent(q.top10SharePct)],
      [t('health.half'), q.nakamoto50Count + ' · ' + percent(q.nakamoto50SharePct)],
      [t('health.threshold'), q.supermajority67Count + ' · ' + percent(q.supermajority67SharePct)]]}
}

function visual(data, basis, kind) {
  const c = drepChart(data, basis, kind)
  const png = pngButton(kind)
  return `<section><div class="toolbar"><h2>${c.title}</h2>${png}</div>
    <div class="dr-track" aria-hidden="true">${c.segments.map(({color, value, name}, i) =>
      `<i title="${esc(name || c.rows[i][0])} · ${money(value)}" style="width:${100 * value / c.total}%;background:var(--${color})"></i>`).join('')}
      ${c.markers.map(n => `<b style="left:${n}%"><span>${n}%</span></b>`).join('')}</div>
    ${c.rows.map(([label, value], i) => `<div class="row"><span>${kind === 'coverage' ?
      `<i class="dr-key" style="background:var(--${c.segments[i].color})"></i>` : ''}${label}</span>${metric(label, value)}</div>`).join('')}
    <p>${c.note}</p></section>`
}

function drStrip(data, basis) {
  const s = data.summary, q = s[basis]
  return `<div><span>${t('health.active')} / ${t('health.registered')}</span>${metric(t('health.active') + ' / ' + t('health.registered'), fmt(s.activeWithStakeCount) + ' / ' + fmt(s.totalRegistered))}
    <small>${t('dr.expiring')} · ${metric(t('dr.expiring'), fmt(s.expiringSoonCount))}</small></div>
    <div><span>${t('dr.named')}</span>${ada(t('dr.named'), s.activeNamedStakeAda)}
    <small>${t('dr.confidence')} ${ada(t('dr.confidence'), s.alwaysNoConfidenceAda)}<br>${t('dr.abstain')} ${ada(t('dr.abstain'), s.alwaysAbstainAda)}</small></div>
    <div><span>${t('dr.quorum')}</span>${metric(t('dr.quorum') + ' · ' + t('dr.' + basis), q.nakamoto50Count + ' / ' + q.supermajority67Count)}
    <div class="dr-basis">${['named','withdrawalAdjusted'].map(b => `<button data-basis="${b}" aria-pressed="${b === basis}">${t('dr.' + b)}</button>`).join('')}</div></div>
    <div><span>${t('dr.rationale')}</span>${metric(t('dr.rationale'), percent(s.voting.overallRationalePct))}
    <small>${t('dr.coverage')} ≥75% · ${metric(t('dr.coverage'), percent(s.stakeWeightedRationale.high75PlusPct))}</small></div>`
}

export function drLoading(model) {
  return `<p role="status">${model.drepError ? `${t('dr.failed')} <button data-dr-retry>${t('action.tryAgain')}</button>` : t('dr.loading')}</p>`
}

export function drepView(model, f, table) {
  const d = model.drepData
  if (!d) return `<h1>${t('nav.dreps')}</h1>${drLoading(model)}`
  return `<p class="takeaway">${t('dr.summary', {votes:fmt(d.summary.voting.totalDrepVotesCast), actions:fmt(d.summary.actions.total), epoch:d.epoch})}</p>
    <div class="toolbar"><h1>${t('nav.dreps')} ${info('dreps')}</h1>${pngButton()}</div>
    <div id="dr-strip">${drStrip(d, f.basis)}</div>${stakeForm()}
    <div class="dr-visuals"><div id="dr-power">${visual(d, f.basis, 'power')}</div>${visual(d, f.basis, 'coverage')}</div>
    <details class="dr-method"><summary>${t('def.dreps.title')}</summary><p>${t('def.dreps.body')} ${t('dr.disclosure')}</p>
      <p>${t('status.Retired')} · ${t('dr.delegators')} ${metric(t('status.Retired') + ' · ' + t('dr.delegators'), fmt(d.summary.retiredDelegatorCount))}
      · ${t('dr.power')} ${d.summary.retiredDelegatedAda == null ? t('dr.na') : ada(t('dr.power'), d.summary.retiredDelegatedAda)}. ${t('dr.retiredNote')}</p></details>
    ${controls(f)}<div id="ledger-results">${table}</div>`
}

export function switchBasis(data, basis) {
  document.querySelector('#dr-strip').innerHTML = drStrip(data, basis)
  document.querySelector('#dr-power').innerHTML = visual(data, basis, 'power')
  document.querySelector('[data-basis="' + basis + '"]').focus({preventScroll:true})
}

const detail = (label, value) => `<div class="row"><span>${label}</span>${metric(label, value)}</div>`
const anchor = url => typeof url === 'string' ? link(url, 'CIP-100') : ''
const stance = vote => `<b class="dr-stance">${t('dr.' + vote)}</b>`

function profile(r) {
  const p = r.profile
  const fields = ['objectives','motivations','qualifications'].map(k =>
    p?.[k] ? `<h4>${t('dr.' + k)}</h4><p dir="auto">${esc(p[k])}</p>` : '').join('')
  const refs = (p?.references || []).map(ref =>
    typeof ref?.uri === 'string' ? link(ref.uri, ref.label || ref.uri) : '').join('')
  return `<section class="dr-profile"><h3>CIP-119</h3>
    ${fields || `<p>${t('dr.noProfile')}</p>`}
    <div class="dr-links">${refs}${link(r.metaUrl, t('proof.metadata'))}</div></section>`
}

function footprint(model, r) {
  const tr = r.treasury
  const linked = tr.entityIds.map(id => model.entity.get(id)).filter(Boolean)
  const amounts = ['enactedYes','enactedNo','expiredYes','expiredNo'].map(k =>
    detail(t('dr.' + k), fmt(tr[k + 'Count']) + ' · ' + money(tr[k + 'Ada']))).join('')
  return `<section><h3>${t('dr.footprint')}</h3>${amounts}
    ${detail(t('dr.open'), fmt(tr.openVotedCount))}<p>${t('dr.disclosure')}</p>
    ${linked.length ? `<h4>${t('drawer.linkedEntities')}</h4><div class="dr-links">${linked.map(row => inspect('entity', row)).join('')}</div>` : ''}
    </section>`
}

function voteControls(f) {
  const all = ['', t('filter.all')]
  const menu = (k, label, list) => select(k, label, [all, ...list], f[k] || '', 'vote')
  return `<div class="dr-controls">
    ${menu('type', t('dr.type'), [['treasury', t('dr.withdrawals')], ['governance', t('dr.governance')]])}
    ${menu('stance', t('dr.stance'), ['Y','N','A'].map(k => [k,t('dr.' + k)]))}
    ${menu('anchor', 'CIP-100', [['with', t('dr.with')], ['without', t('dr.without')]])}
    </div>`
}

function matchingVotes(model, r, f = {}) {
  const out = []
  for (const vote of r.votes) {
    const [idx, stanceCode, , url] = vote
    const a = model.drepData.actions[idx]
    if (f.type && (a.type === 'TreasuryWithdrawals') !== (f.type === 'treasury')) continue
    if (f.stance && f.stance !== stanceCode) continue
    if (f.anchor && (f.anchor === 'with') !== !!url) continue
    out.push([a, vote])
  }
  return out
}

export function voteHeading(model, r, f = {}) {
  const filtered = Boolean(f.type || f.stance || f.anchor)
  if (!filtered) return `${t('dr.ledger')} · ${fmt(r.votesCast)}`
  return `${t('dr.ledger')} · ${fmt(matchingVotes(model, r, f).length)} / ${fmt(r.votesCast)}`
}

export function voteRows(model, r, f = {}) {
  const rows = matchingVotes(model, r, f).map(([a, [, vote, time, url]]) => {
    const hit = model.index.get('proposal:' + a.id)
    const title = a.title || a.id
    const action = hit ? inspect('proposal', hit.row, title) : link(a.cardanoscanUrl, title)
    return `<div class="dr-vote"><div>${action}<small>${new Date(time * 1000).toISOString().slice(0, 10)}</small></div>
      <div>${stance(vote)}${anchor(url)}</div></div>`
  })
  return rows.join('') || `<p>${t('filter.empty')}</p>`
}

export function drepDetails(model, r, f = {}) {
  return `<div class="entity-body dr-record">
    ${drepStatus(r)} · ${stamp(model.drepData.generatedAt)}
    <h2 id="entity-name" dir="auto">${esc(drepName(r))}</h2><small>${esc(r.id)}</small>
    <section><h3>${t('nav.dreps')} ${info('dreps')}</h3>
    ${detail(t('dr.power'), power(r))}
    ${r.votingPowerAda == null ? `<p>${t('dr.retiredNote')}</p>` : ''}
    ${detail(t('dr.delegators'), fmt(r.delegators))}
    ${detail(t('dr.participation'), participation(r))}
    ${detail(labels(), split(r))}
    ${detail(t('dr.rationale'), fmt(r.votesWithRationale) + ' / ' + fmt(r.votesCast) + ' · ' + percent(r.rationalePct))}</section>
    ${profile(r)}${footprint(model, r)}
    <section><h3 id="drep-votes-heading">${voteHeading(model, r, f)}</h3>${voteControls(f)}
    <div id="drep-votes">${voteRows(model, r, f)}</div></section></div>`
}

export function topVotes(model, id) {
  if (!model.drepData) return drLoading(model)
  const top = model.voteActions.get(id)?.topVotes.slice(0, 12)
  if (!top?.length) return ''
  return `<section class="dr-top"><h3>${t('dr.topVotes')} ${info('dreps')}</h3>${top.map(v => {
    const r = model.drep.get(v.drepId)
    const stake = r ? r.votingPowerAda : v.votingPowerAda
    return `<div class="dr-vote"><div>${r ? inspect('drep', r, drepName(r)) : esc(v.name || shortDrep(v.drepId))}
      <small>${stake == null ? t('dr.na') : ada(t('dr.power'), stake)}</small></div><div>${stance(v.vote)}${anchor(v.metaUrl)}</div></div>`
  }).join('')}</section>`
}
