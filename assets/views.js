import {catalystFilters, catalystMatches, matches, normalize, quarter, railNames} from './model.mjs'
import {amount, ccVotes, compact, delivery, drepVote, esc, figure, fmt, github, icon, info, inspect, link, money, pct, pngButton, poa, progress, proofLinks, status, voteNote} from './ui.js'
import {chart, change} from './charts.js'

export const pages = {
  overview: 'Overview', entities: 'Funded entities', people: 'People',
  proposals: 'Proposals', contracts: 'Intersect contracts', catalyst: 'Project Catalyst', changelog: 'Changelog'
}
const takeaway = text => `<p class="takeaway">${text}</p>`
const toolbar = (title, controls = '') => `<div class="toolbar">${title}${controls}</div>`
const row = (name, value) => `<div class="row"><span>${name}</span><div>${value}</div></div>`
const label = (name, value) => `<div class="metric"><span>${name}</span>${value}</div>`
const actionLink = (target, text) => `<a class="more" href="${target}">${text} ${icon('arrow')}</a>`
const cipLink = '?rail=cip1694#proposals'

function changelog(entries) {
  if (!entries) return '<h1>Changelog</h1><p>Release history is unavailable. <a href="./config/changelog.json" target="_blank">Check the source ↗</a></p>'
  return takeaway(`Version ${esc(entries[0].version)} was released on <time>${esc(entries[0].date)}</time>.`) +
    toolbar('<h1>Changelog</h1>', link(github + '/blob/main/config/changelog.json', 'Source')) +
    `<div class="releases">${entries.map(e => `<article>
      <div><b>v${esc(e.version)}</b><time datetime="${esc(e.date)}">${esc(e.date)}</time></div>
      <span>${esc(e.category)}</span><div><h2>${esc(e.title)}</h2><p>${esc(e.details)}</p></div>
    </article>`).join('')}</div>`
}

function quarterly(items) {
  const peak = Math.max(...items.map(q => q.ada), 1)
  const step = Math.pow(10, Math.floor(Math.log10(peak))) / 2
  const limit = Math.ceil(peak / (step * 3)) * step * 3
  return `<div class="quarterly">
    <div class="chart-grid" aria-hidden="true">${[3, 2, 1, 0].map(i =>
      `<span>${i ? compact(i * limit / 3) : '₳0'}</span>`).join('')}</div>
    <div class="bars">${items.map(q => {
      const height = 100 * q.ada / limit
      const caption = `${q.quarter} · ${money(q.ada)} · ${q.count} ${q.count === 1 ? 'action' : 'actions'}`
      return `<a href="?rail=cip1694&amp;quarter=${encodeURIComponent(q.quarter)}#proposals" title="${caption}" aria-label="Inspect ${caption}">
        <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
          <rect x="22" y="${100 - height}" width="56" height="${height}"/>
        </svg>
        <span class="bar-value" style="bottom:${height}%">${compact(q.ada)}</span>
        <span class="period">${esc(q.quarter)}</span>
      </a>`
    }).join('')}</div>
  </div>`
}

function netChangeLimit(periods = []) {
  const active = periods.find(p => p.status === 'Active')
  if (!active) return ''
  const closed = periods.filter(p => p.status === 'Closed').sort((a, b) => b.endEpoch - a.endEpoch)[0]
  const {label, sourceUrl, usedPct, activePendingCount, activePendingAda} = active
  const ada = (name, value) => amount(label + ' · ' + name, value, sourceUrl, 'ADA', true)
  const used = figure(label + ' · Used', fmt(usedPct, 2) + '%', sourceUrl, fmt(usedPct, 1) + '%')
  const enacted = figure(label + ' · Enacted withdrawals', fmt(active.enactedCount), sourceUrl, fmt(active.enactedCount) + ' enacted')
  const pending = figure(label + ' · Pending withdrawals', fmt(activePendingCount) + ' · ' + money(activePendingAda),
    sourceUrl, `${fmt(activePendingCount)} active pending (${compact(activePendingAda)})`)
  const previous = closed ? figure(closed.label + ' · Closed',
    `${money(closed.enactedAda)} / ${money(closed.ceilingAda)} · ${fmt(closed.usedPct, 2)}% used`, closed.sourceUrl,
    `${closed.id} closed · ${compact(closed.enactedAda)} / ${compact(closed.ceilingAda)}`) : ''
  return `<section class="ncl" aria-labelledby="ncl-title">
    <div class="ncl-row">
      <h2 id="ncl-title">${esc(label)} ${info('ncl')}</h2>
      <div class="ncl-values">
        <span>${ada('Enacted', active.enactedAda)} / ${ada('Ceiling', active.ceilingAda)}</span>
        <span>${used} used</span>
        <span>${ada('Remaining', active.remainingAda)} remaining</span>
      </div>
    </div>
    ${progress(active.ceilingAda, active.enactedAda)}
    <div class="ncl-row ncl-meta">
      <span>${enacted} · ${pending}</span>
      ${previous}
      ${link(sourceUrl, 'dreptalk.com/treasury')}
    </div>
  </section>`
}

function fundingRails({cip1694: cip, intersect: inter, catalyst: cat}) {
  const heading = (name, key, href) => `<h2><a href="${href}">${name} ${icon('arrow')}</a>${info(key)}</h2>`
  return `<div class="funding">
    <section>
      ${heading('CIP-1694', 'cip1694', cipLink)}
      <div class="primary">${amount('CIP-1694 enacted', cip.totalEnactedAda, 'cip1694', 'ADA', true)} <span>enacted</span></div>
      <div class="secondary">${fmt(cip.enactedCount)} withdrawals</div>
      <p>Enactment authorizes a withdrawal. Final spending needs separate proof.</p>
    </section>
    <section>
      ${heading('Intersect', 'intersect', '#contracts')}
      <div class="primary">${amount('Intersect disbursed', inter.totalDisbursedAda, 'intersect', 'ADA', true)} <span>disbursed</span></div>
      <div class="secondary">of ${amount('Intersect contracted', inter.totalContractedAda, 'intersect', 'ADA', true)} contracted</div>
      <p>CIP-1694 withdrawals fund these contracts. Adding both would double-count funds.</p>
    </section>
    <section>
      ${heading('Project Catalyst', 'catalyst', '#catalyst')}
      <div class="primary">${amount('Catalyst distributed', cat.totalDistributedAda, 'catalyst', 'ADA', true)} <span>distributed</span></div>
      <div class="secondary">of ${amount('Catalyst awarded', cat.totalBudgetAda, 'catalyst', 'ADA', true)} awarded</div>
      <p>Funds 2–9 · ${amount('Funds 2–9 distributed', cat.totalDistributedUsd, 'catalyst', 'USD', true)} distributed<br>of ${amount('Funds 2–9 awarded', cat.totalBudgetUsd, 'catalyst', 'USD', true)} awarded</p>
    </section>
  </div>`
}

function overview({treasury: t, directory: d}) {
  const {macro: m, cip1694: cip} = t
  const latest = cip.quarterly.at(-1)
  const usd = m.adaPriceUsd && m.treasuryBalanceAda * m.adaPriceUsd
  const leaders = [...d.entities].sort((a, b) => b.cip1694.directAda - a.cip1694.directAda).slice(0, 5)
  return takeaway(`In ${esc(latest.quarter)}, the latest quarter with withdrawals, Cardano authorized ${amount(latest.quarter + ' authorized', latest.ada, 'cip1694', 'ADA', true)} across ${fmt(latest.count)} actions.`) + `
    <div class="spread">
      <section class="balance">
        ${toolbar(`<h1>Treasury balance ${info('balance')}</h1>`, pngButton)}
        <div class="primary">${amount('Treasury balance', m.treasuryBalanceAda, 'balance', 'ADA', true)}
          <button class="copy" data-copy-balance title="Copy with source" aria-label="Copy balance with source">${icon('copy')}</button>
        </div>
        <div class="secondary">${usd ? '≈ ' + amount('Estimated treasury value', usd, 'balance', 'USD', true) + ' USD' : 'USD price unavailable'}</div>
        <div class="readings">
          ${row('1-year change', figure('1-year treasury change', change(m.treasuryChange1yAda), 'history'))}
          ${row('In circulation', amount('Circulating ADA', m.circulationAda, 'balance', 'ADA', true))}
          ${row('Reserves', amount('ADA reserves', m.reservesAda, 'balance', 'ADA', true))}
        </div>
      </section>
      ${chart('history')}
    </div>
    ${netChangeLimit(cip.nclPeriods)}
    ${fundingRails(t)}
    <div class="spread breakdown">
      <section class="leaders">
        ${toolbar(`<h2>Top entities ${info('entities')}</h2>`, actionLink('#entities', 'All entities'))}
        ${table('entities', [{...entityColumns[0], width: '56%'}, entityColumns[1]], leaders)}
      </section>
      <section class="chart">
        ${toolbar(`<h2>Enacted by quarter ${info('cip1694')}</h2>`, actionLink(cipLink, 'All actions'))}
        ${quarterly(cip.quarterly)}
      </section>
    </div>`
}

function contractsSummary(c) {
  return `<div class="summary contract-summary">
    ${label('Contracted', amount('Intersect contracted', c.totalContractedAda, 'intersect'))}
    ${label('Disbursed', amount('Intersect disbursed', c.totalDisbursedAda, 'intersect'))}
    ${label('Cancelled', amount('Intersect cancelled', c.totalCancelledAda, 'intersect'))}
    ${label('Remaining', amount('Intersect remaining', c.totalRemainingAda, 'intersect'))}
  </div>
  ${progress(c.totalContractedAda, c.totalDisbursedAda, c.totalCancelledAda)}
  <div class="legend"><span>Disbursed</span><span>Cancelled</span><span>Remaining</span></div>
  <p class="hint">CIP-1694 withdrawals fund these contracts. Keep the two totals separate. Vendors have withdrawn funds for ${fmt(c.withdrawnMilestones)} of ${fmt(c.totalMilestones)} milestones.</p>
  ${chart('monthly')}`
}

function catalystSummary(c) {
  return `<div class="summary">
    ${label('ADA awarded', amount('Catalyst awarded', c.totalBudgetAda, 'catalyst'))}
    ${label('ADA distributed', amount('Catalyst distributed', c.totalDistributedAda, 'catalyst'))}
    ${label('USD awarded', amount('Catalyst awarded', c.totalBudgetUsd, 'catalyst', 'USD'))}
    ${label('USD distributed', amount('Catalyst distributed', c.totalDistributedUsd, 'catalyst', 'USD'))}
  </div>
  <p class="hint">${figure('PoA sign-offs indexed', fmt(c.poaSignoffsIndexed), 'poa')} PoA sign-offs indexed ·
    ${figure('Catalyst close-out reports', fmt(c.closeoutReportCount), 'delivery')} close-out reports.
    Active includes projects stalled for at least six months. ${info('poa')}</p>`
}

const personFilters = {all: 'All', catalyst: 'Catalyst', authors: 'CIP-108 Authors', multiple: 'Multiple Proposals'}
const railFilters = {all: 'All', ...railNames}
export function initialFilters(view, params = new URLSearchParams()) {
  const sort = {entities: 'direct', people: 'count', proposals: 'date', contracts: 'contracted', catalyst: 'id'}[view]
  const filters = {sort, desc: view !== 'catalyst', page: 0, query: '', group: 'all', fund: '', status: '', quarter: '', stage: 'enacted'}
  if (view === 'catalyst') {
    const group = params.get('group')
    filters.group = Object.hasOwn(catalystFilters, group) ? group : 'funds'
    if (filters.group !== 'funds') {
      filters.fund = params.get('fund') || ''
      filters.sort = 'activity'
      filters.desc = true
    }
  }
  if (view === 'proposals') {
    filters.query = params.get('q') || ''
    const rail = params.get('rail')
    if (Object.hasOwn(railNames, rail)) filters.group = rail
    if (rail === 'catalyst') {
      filters.fund = params.get('fund') || ''
    }
    if (params.has('completed') && (!rail || rail === 'catalyst')) filters.status = 'Completed'
    if (rail === 'cip1694') {
      const stage = params.get('stage')
      if (['active', 'expired'].includes(stage)) filters.stage = stage
      else filters.quarter = params.get('quarter') || ''
    }
  }
  return filters
}

function select(key, title, choices, value) {
  return `<select data-filter="${key}" aria-label="${title}"><option value="">${title}</option>${choices.map(item =>
    `<option${value === item ? ' selected' : ''}>${esc(item)}</option>`).join('')}</select>`
}

function filterBar(model, view, f) {
  const {catalyst: cat, cip1694: cip} = model.treasury
  const segment = (name, options, attr = 'group') => `<div class="group ${attr}-filter" role="group" aria-label="${name}">
    ${Object.entries(options).map(([key, text]) =>
      `<button data-${attr}="${key}" aria-pressed="${key === f[attr]}">${text}</button>`).join('')}</div>`
  let groups = ''
  if (view === 'people') groups = segment('People filter', personFilters)
  if (view === 'catalyst') {
    const counts = {funds: cat.fundCount, all: cat.proposalCount, completed: cat.completedCount,
      active: cat.activeCount, stalled: cat.stalledCount, cancelled: cat.cancelledCount}
    groups = segment('Catalyst status', Object.fromEntries(Object.entries(catalystFilters)
      .map(([key, text]) => [key, text + ' <span>' + fmt(counts[key]) + '</span>'])))
    if (f.group === 'funds') return groups
  }
  if (view === 'proposals') {
    groups = segment('Rail filter', railFilters)
    if (f.group === 'cip1694') {
      groups += segment('CIP-1694 actions', {
        enacted: `Enacted (${cip.enactedCount})`, active: `Active (${model.pending.length})`,
        expired: `Expired / Dropped (${model.expired.length})`
      }, 'stage')
      if (f.stage !== 'enacted') {
        const note = f.stage === 'active' ? 'Votes are in progress. A dash means no ADA request or unavailable data.' :
          'Final votes on withdrawals that expired or were dropped.'
        groups += `<p class="hint">${note} These actions are excluded from all funded totals. ${info('votes')}</p>`
      }
    }
  }
  const placeholder = {people: 'Search people or usernames', entities: 'Search entities',
    proposals: 'Search proposals, people or addresses', contracts: 'Search vendors or codes', catalyst: 'Search projects or people'}[view]
  let filters = ''
  if (view === 'catalyst' || (view === 'proposals' && ['all', 'catalyst'].includes(f.group))) {
    filters += select('fund', 'All funds', cat.funds.map(x => x.title), f.fund)
  }
  if (view === 'contracts' || (view === 'proposals' && f.stage === 'enacted')) {
    const rail = view === 'contracts' ? 'intersect' : f.group
    if (rail === 'cip1694') filters += select('quarter', 'All quarters', model.treasury.cip1694.quarterly.map(x => x.quarter), f.quarter)
    const rows = model.directory.proposals.filter(p => rail === 'all' || p.rail === rail)
    const statuses = [...new Set(rows.map(p => p.status))].sort()
    if (statuses.length > 1) filters += select('status', 'All statuses', statuses, f.status)
  }
  return `${groups}<div class="filters">
    <label>${icon('search')}<input type="search" data-filter="query" placeholder="${placeholder}" aria-label="${placeholder}" value="${esc(f.query)}" autocomplete="off"></label>
    ${filters}<button data-reset>Reset</button></div>`
}

const col = (key, name, get, show, width) => ({key, name, get, show, width})
const numeric = (key, name, get, currency) => col(key, name, get, r => currency ? money(get(r), currency) : fmt(get(r)))
const deliveryColumn = col('delivery', 'Delivery', p => (p.catalyst || p).completionRatePct, p => delivery(p, true))
const entityColumns = [
  col('name', 'Entity', e => e.name, e => inspect('entity', e), '20%'),
  numeric('direct', 'Direct CIP-1694', e => e.cip1694.directAda, 'ADA'),
  numeric('shared', 'Shared CIP-1694', e => e.cip1694.sharedAda, 'ADA'),
  numeric('disbursed', 'Intersect disbursed', e => e.intersect.disbursedAda, 'ADA'),
  numeric('ada', 'Catalyst ADA', e => e.catalyst.awardedAda, 'ADA'),
  numeric('usd', 'Catalyst USD', e => e.catalyst.awardedUsd, 'USD'),
  numeric('count', 'Proposals', e => e.proposalCount),
  numeric('people', 'People', e => e.peopleIds.length),
  deliveryColumn
]

const peopleColumns = [
  col('name', 'Person', p => p.name, p => inspect('person', p) + (p.username ? `<small>@${esc(p.username)}</small>` : ''), '33%'),
  col('source', 'Source', p => p.source, p => esc(p.source)),
  numeric('count', 'Proposals', p => p.proposalCount),
  numeric('lead', 'Lead / solo', p => p.soloOrLeadCount),
  numeric('co', 'Co-proposer', p => p.coProposerCount),
  deliveryColumn
]

function proposalMeta(p) {
  if (p.rail === 'intersect') return p.period + ' · ' + p.id.split(':')[1]
  return railNames[p.rail] + ' · ' + p.period
}

const proposalColumns = [
  col('title', 'Proposal', p => p.title, p => `${inspect('proposal', p)}<small>${esc(proposalMeta(p))}</small>`, '36%'),
  col('date', 'Date', p => p.date, p => esc(p.date || '—')),
  col('awarded', 'Authorized / awarded', p => p.awarded, p => money(p.awarded, p.currency)),
  col('disbursed', 'Paid', p => p.disbursed, p => p.disbursed == null ? '—' : money(p.disbursed, p.currency)),
  col('status', 'Status', p => p.status, p => status(p)),
  col('proof', 'Verify', null, proofLinks)
]

const actionColumns = [
  col('title', 'Governance action', p => p.title, p => inspect('proposal', p) + voteNote(p), '32%'),
  col('date', 'Date / epoch', p => p.date || p.proposedEpoch, p => esc(p.period)),
  col('requested', 'Requested', p => p.ada, p => p.ada == null ? '—' : money(p.ada)),
  col('drep', 'DRep Yes', p => p.votes?.drepYesPct, drepVote),
  col('cc', 'CC Yes / No', p => p.votes?.ccYesCast, ccVotes),
  col('outcome', 'Outcome', p => p.status, status),
  col('proof', 'Verify', null, proofLinks)
]

const projectColumns = [
  col('title', 'Catalyst project', p => p.title, p => `${inspect('proposal', p)}<small>${esc(p.period)} · ${status(p)}</small>`, '33%'),
  col('awarded', 'Awarded', p => p.awarded, p => money(p.awarded, p.currency)),
  col('disbursed', 'Distributed', p => p.disbursed, p => money(p.disbursed, p.currency)),
  col('poa', 'PoA milestones', p => p.milestonesDone, poa),
  col('activity', 'Last activity', p => p.lastActivityDate, p => esc(p.lastActivityDate || '—')),
  col('proof', 'Verify', null, proofLinks)
]

const contractColumns = [
  col('title', 'Vendor contract', c => c.label, c => `${inspect('proposal', c, c.label)}<small>${esc(c.projectCode)} · ${status(c)}</small>${progress(c.totalAda, c.disbursedAda, c.cancelledAda)}`, '30%'),
  numeric('contracted', 'Contracted', c => c.totalAda, 'ADA'),
  numeric('disbursed', 'Disbursed', c => c.disbursedAda, 'ADA'),
  numeric('cancelled', 'Cancelled', c => c.cancelledAda, 'ADA'),
  numeric('remaining', 'Remaining', c => c.remainingAda, 'ADA'),
  col('milestones', 'Withdrawn', c => c.milestonesWithdrawn, c => `${c.milestonesWithdrawn} / ${c.milestonesTotal}<small>milestones</small>`),
  col('proof', 'Verify', null, c => link(c.sundaeUrl, 'Sundae'))
]

const fundLink = (f, group = 'all') => `?group=${group}&amp;fund=${encodeURIComponent(f.title)}#catalyst`
const currency = f => f.budgetUsd ? 'USD' : 'ADA'
const budget = f => f.budgetUsd || f.budgetAda
const distributed = f => f.budgetUsd ? f.distributedUsd : f.distributedAda
const fundColumns = [
  col('id', 'Fund', f => f.id, f => `<a href="${fundLink(f)}">${esc(f.title)}</a><small>${currency(f)}</small>`),
  numeric('count', 'Proposals', f => f.proposalCount),
  col('completion', 'Completed', f => f.completionPct, f => `<a href="${fundLink(f, 'completed')}">${f.completedCount} / ${f.proposalCount}</a><small>${fmt(f.completionPct, 1)}%</small>`),
  ...['active', 'stalled', 'cancelled'].map(key => col(key, catalystFilters[key], f => f[key + 'Count'],
    f => `<a href="${fundLink(f, key)}">${f[key + 'Count']}</a>`)),
  col('awarded', 'Awarded', budget, f => money(budget(f), currency(f))),
  col('distributed', 'Distributed', distributed, f => money(distributed(f), currency(f))),
  col('rate', 'Paid / awarded', f => distributed(f) / budget(f), f => `${pct(distributed(f), budget(f))}${progress(budget(f), distributed(f))}`, '14%'),
  numeric('reports', 'Reports', f => f.closeoutReportCount)
]

const columns = {entities: entityColumns, people: peopleColumns, proposals: proposalColumns, contracts: contractColumns, catalyst: fundColumns}

function table(view, cols, rows, f) {
  const head = cols.map(c => {
    const current = f?.sort === c.key
    const sort = current ? `aria-sort="${f.desc ? 'descending' : 'ascending'}"` : ''
    const text = f && c.get ? `<button data-sort="${c.key}">${c.name}<span aria-hidden="true">${current ? f.desc ? '↓' : '↑' : '↕'}</span></button>` : c.name
    return `<th scope="col" ${sort} ${c.width ? `style="width:${c.width}"` : ''}>${text}</th>`
  }).join('')
  const body = rows.map(r => `<tr>${cols.map(c =>
    `<td data-label="${c.name}" class="col-${c.key}">${c.show(r)}</td>`).join('')}</tr>`).join('')
  return `<table class="${view}" aria-label="${pages[view]}"><thead><tr>${head}</tr></thead><tbody>${body}</tbody></table>`
}

const collator = new Intl.Collator('en', {numeric: true, sensitivity: 'base'})
const pageSize = 30
export function results(model, view, f) {
  const {treasury, directory, index} = model
  let source = directory[view], cols = columns[view]
  if (view === 'contracts') source = treasury.intersect.contracts
  if (view === 'catalyst') {
    if (f.group === 'funds') source = model.funds
    else {
      source = directory.proposals.filter(p => catalystMatches(p, f.group))
      cols = projectColumns
    }
  }
  if (view === 'proposals' && f.group === 'cip1694' && f.stage !== 'enacted') {
    source = f.stage === 'active' ? model.pending : model.expired
    cols = actionColumns
  }
  const type = {entities: 'entity', people: 'person'}[view] || 'proposal'
  const words = normalize(f.query).split(/\s+/)
  const rows = source.filter(item => {
    if (f.group === 'multiple' && item.proposalCount <= 1) return false
    if (f.group === 'authors' && item.source !== 'CIP-108 Author') return false
    if (view === 'people' && f.group === 'catalyst' && item.source !== 'Project Catalyst') return false
    if (view === 'proposals' && f.group !== 'all' && f.group !== item.rail) return false
    if (f.fund && f.fund !== item.period) return false
    if (f.quarter && f.quarter !== quarter(item.date)) return false
    if (f.status && f.status !== item.status) return false
    return !f.query || matches(index.get(type + ':' + item.id).text, words)
  })
  const {get} = cols.find(c => c.key === f.sort)
  rows.sort((a, b) => {
    const x = get(a), y = get(b)
    if (x == null || y == null) return Number(x == null) - Number(y == null)
    if (['awarded', 'disbursed', 'distributed'].includes(f.sort) && ['proposals', 'catalyst'].includes(view)) {
      const unit = r => r.currency || currency(r)
      if (unit(a) !== unit(b)) return unit(a).localeCompare(unit(b))
    }
    return (f.desc ? -1 : 1) * (typeof x === 'number' ? x - y : collator.compare(x, y))
  })
  const pages = Math.ceil(rows.length / pageSize)
  const start = f.page * pageSize
  const end = Math.min(start + pageSize, rows.length)
  const count = pages > 1 ? `${fmt(start + 1)}–${fmt(end)} of ${fmt(rows.length)}` : `${fmt(rows.length)} ${rows.length === 1 ? 'record' : 'records'}`
  const mobileSort = `<div class="mobile-sort">Sort by <select data-filter="sort" aria-label="Sort by">
    ${cols.filter(c => c.get).map(c => `<option value="${c.key}"${f.sort === c.key ? ' selected' : ''}>${c.name}</option>`).join('')}
    </select><button data-sort="${f.sort}" aria-label="Reverse sort order">${f.desc ? '↓' : '↑'}</button></div>`
  const pager = pages > 1 ? `<div class="pager"><button data-page="-1" ${!start ? 'disabled' : ''}>← Previous</button>
    <span>${f.page + 1} / ${pages}</span><button data-page="1" ${end === rows.length ? 'disabled' : ''}>Next →</button></div>` : ''
  return `<div class="results-bar"><span role="status">${count}</span>${mobileSort}${pager}</div>` +
    (rows.length ? table(view, cols, rows.slice(start, end), f) + pager :
      '<p class="empty">No matching records. <button data-reset>Clear filters</button></p>')
}

export function renderView(model, view, f) {
  if (view === 'overview') return overview(model)
  if (view === 'changelog') return changelog(model.changelog)
  const {intersect: inter, cip1694: cip, catalyst: cat} = model.treasury
  const {counts: n, people} = model.directory
  const multiple = people.filter(p => p.proposalCount > 1).length
  const summary = {
    entities: `${fmt(n.entities)} entities are linked to ${fmt(n.proposals - n.unmappedProposals)} proposals, leaving ${fmt(n.unmappedProposals)} without an entity match.`,
    people: `Of ${fmt(n.people)} indexed people, ${fmt(multiple)} are listed on more than one proposal.`,
    proposals: `The ledger covers ${fmt(n.proposals)} records across ${fmt(cip.enactedCount)} authorizations, ${fmt(inter.projectCount)} contracts and ${fmt(cat.proposalCount)} Catalyst projects.`,
    contracts: `Vendors have withdrawn ${pct(inter.totalDisbursedAda, inter.totalContractedAda)} of the ADA committed across ${fmt(inter.projectCount)} Intersect contracts.`,
    catalyst: `Across ${cat.fundCount} funds, ${fmt(cat.completedCount)} projects are complete, ${fmt(cat.cancelledCount)} are cancelled and ${fmt(cat.activeCount)} remain active, including ${fmt(cat.stalledCount)} stalled projects.`
  }
  const intro = {
    entities: `<p class="hint">Shared amounts cover the full authorization. Intersect payments draw on CIP-1694 funds. Catalyst columns show awards. <br>To add or correct a mapping, submit a pull request for ${link(github + '/blob/main/config/entities.json', 'config/entities.json')}.</p>`,
    people: '<p class="hint">Roles follow author order. Each project amount covers the whole team. A co-proposer’s personal share is unknown.</p>',
    proposals: `<p class="hint">Enacted CIP-1694 authorizes withdrawals. Intersect pays vendors from those funds. Count each stage separately.
      ${f.group === 'all' ? '<a href="?rail=cip1694&amp;stage=expired#proposals">Expired / Dropped actions →</a>' : ''}</p>`,
    contracts: contractsSummary(inter), catalyst: catalystSummary(cat)
  }
  const deliveryHint = ['entities', 'people'].includes(view) ?
    `<p class="hint">Catalyst delivery shows the completion rate for resolved grants, followed by done / cancelled. ${info('delivery')}</p>` : ''
  return takeaway(summary[view]) +
    toolbar(`<h1>${pages[view]} ${info(view === 'contracts' ? 'intersect' : view)}</h1>`, pngButton) +
    intro[view] + deliveryHint + filterBar(model, view, f) +
    `<div id="ledger-results">${results(model, view, f)}</div>`
}
