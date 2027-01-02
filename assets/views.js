import {getLang, t} from './i18n.mjs'
import {archiveAmount, archiveFlags, archiveProof, archiveStatus, archiveSummary, filteredTotals, programLabel} from './cdh.js'
import {archiveCurrencies, catalystFilters, catalystMatches, contractFilters, contractMatches, matches, normalize, quarter, railNames, recordKey} from './model.mjs'
import {amount, ccVotes, compact, delivery, drepVote, esc, figure, fmt, github, icon, info, inspect, kindLabel, link, money, nclTitle, periodLabel, statusLabel, pct, pngButton, poa, progress, proofLinks, status, voteNote} from './ui.js'
import {treasuryHealth} from './health.js'
import {chart, change} from './charts.js'
import {drepColumns, drepFilters, drepMatches, drepPageSize, drepView} from './dreps.js'

export const pages = ['overview', 'entities', 'people', 'proposals', 'dreps', 'contracts', 'catalyst', 'cdh', 'changelog']
const takeaway = text => `<p class="takeaway">${text}</p>`
const toolbar = (title, controls = '') => `<div class="toolbar">${title}${controls}</div>`
const row = (name, value) => `<div class="row"><span>${name}</span><div>${value}</div></div>`
const label = (name, value) => `<div class="metric"><span>${name}</span>${value}</div>`
const actionLink = (target, text) => `<a class="more" href="${target}">${text} ${icon('arrow')}</a>`
const cipLink = '?rail=cip1694#proposals'

function changelog(entries) {
  if (!entries) return `<h1>${t('nav.changelog')}</h1><p>${t('changelog.unavailable')} <a href="./config/changelog.json" target="_blank">${t('changelog.checkSource')} ↗</a></p>`
  return takeaway(t('changelog.takeaway', {version: esc(entries[0].version), date: `<time>${esc(entries[0].date)}</time>`})) +
    toolbar(`<h1>${t('nav.changelog')}</h1>`, link(github + '/blob/main/config/changelog.json', t('changelog.source'))) +
    `<div class="releases">${entries.map(entry => {
      const translation = entry.translations?.[getLang()]
      const {title, details} = translation || entry
      return `<article>
        <div><b>v${esc(entry.version)}</b><time datetime="${esc(entry.date)}">${esc(entry.date)}</time></div>
        <span>${esc(t('changelog.' + entry.category))}</span>
        <div lang="${translation ? getLang() : 'en'}"><h2>${esc(title)}</h2><p>${esc(details)}</p></div>
      </article>`
    }).join('')}</div>`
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
      const caption = `${periodLabel(q.quarter)} · ${money(q.ada)} · ${q.count} ${t(q.count === 1 ? 'overview.actionOne' : 'overview.actionMany')}`
      return `<a href="?rail=cip1694&amp;quarter=${encodeURIComponent(q.quarter)}#proposals" title="${caption}" aria-label="${esc(t('action.inspect', {item: caption}))}">
        <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
          <rect x="22" y="${100 - height}" width="56" height="${height}"/>
        </svg>
        <span class="bar-value" style="bottom:${height}%">${compact(q.ada)}</span>
        <span class="period">${esc(periodLabel(q.quarter))}</span>
      </a>`
    }).join('')}</div>
  </div>`
}

function netChangeLimit(periods = []) {
  const active = periods.find(p => p.status === 'Active')
  if (!active) return ''
  const closed = periods.filter(p => p.status === 'Closed').sort((a, b) => b.endEpoch - a.endEpoch)[0]
  const {sourceUrl, usedPct, activePendingCount, activePendingAda} = active
  const label = nclTitle(active)
  const ada = (key, value) => amount(label + ' · ' + t(key), value, sourceUrl, 'ADA', true)
  const used = figure(label, t('overview.nclUsed', {pct: fmt(usedPct, 2) + '%'}), sourceUrl, fmt(usedPct, 1) + '%')
  const enacted = figure(label, t('overview.nclEnacted', {count: fmt(active.enactedCount)}), sourceUrl)
  const count = fmt(activePendingCount)
  const pending = figure(label + ' · ' + t('overview.pending'), t('overview.nclPending', {count, amount: money(activePendingAda)}),
    sourceUrl, t('overview.nclPending', {count, amount: compact(activePendingAda)}))
  const reference = format => t('overview.nclClosed', {id: closed.id, enacted: format(closed.enactedAda), ceiling: format(closed.ceilingAda)})
  const previous = closed ? figure(nclTitle(closed), reference(money) + ' · ' + t('overview.nclUsed', {pct: fmt(closed.usedPct, 2) + '%'}),
    closed.sourceUrl, reference(compact)) : ''
  return `<section class="ncl" aria-labelledby="ncl-title">
    <div class="ncl-row">
      <h2 id="ncl-title">${esc(label)} ${info('ncl')}</h2>
      <div class="ncl-values">
        <span>${ada('drawer.enacted', active.enactedAda)} / ${ada('overview.ceiling', active.ceilingAda)}</span>
        <span>${t('overview.nclUsed', {pct: used})}</span>
        <span>${t('overview.nclRemaining', {amount: ada('col.remaining', active.remainingAda)})}</span>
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
  const value = (rail, key, n, currency = 'ADA') => {
    const name = currency === 'USD' ? t('overview.funds29') : rail === 'intersect' ? 'Intersect' : t('rail.' + rail)
    return amount(name + ' · ' + t(key), n, rail, currency, true)
  }
  return `<div class="funding">
    <section>
      ${heading(t('rail.cip1694'), 'cip1694', cipLink)}
      <div class="primary">${value('cip1694', 'drawer.enacted', cip.totalEnactedAda)} <span>${t('overview.railEnacted')}</span></div>
      <div class="secondary">${t('overview.railWithdrawals', {count: fmt(cip.enactedCount)})}</div>
      <p>${t('overview.railCipNote')}</p>
    </section>
    <section>
      ${heading('Intersect', 'intersect', '#contracts')}
      <div class="primary">${value('intersect', 'col.disbursed', inter.totalDisbursedAda)} <span>${t('overview.railDisbursed')}</span></div>
      <div class="secondary">${t('overview.railOfContracted', {amount: value('intersect', 'col.contracted', inter.totalContractedAda)})}</div>
      <p>${t('overview.railIntersectNote')}</p>
    </section>
    <section>
      ${heading(t('nav.catalyst'), 'catalyst', '#catalyst')}
      <div class="primary">${value('catalyst', 'col.distributed', cat.totalDistributedAda)} <span>${t('overview.railDistributed')}</span></div>
      <div class="secondary">${t('overview.railOfAwarded', {amount: value('catalyst', 'col.awarded', cat.totalBudgetAda)})}</div>
      <p>${t('overview.railFunds29', {distributed: value('catalyst', 'col.distributed', cat.totalDistributedUsd, 'USD')})}<br>
        ${t('overview.railFunds29Awarded', {awarded: value('catalyst', 'col.awarded', cat.totalBudgetUsd, 'USD')})}</p>
    </section>
  </div>`
}

function overview({treasury, directory: d}, filters = {}) {
  const {macro: m, cip1694: cip} = treasury
  const latest = cip.quarterly.at(-1)
  const usd = m.adaPriceUsd && m.treasuryBalanceAda * m.adaPriceUsd
  const leaders = [...d.entities].sort((a, b) => b.cip1694.directAda - a.cip1694.directAda).slice(0, 5)
  const quarter = periodLabel(latest.quarter)
  return takeaway(t('overview.takeaway', {quarter: esc(quarter), count: fmt(latest.count),
    amount: amount(quarter + ' · ' + t('drawer.authorized'), latest.ada, 'cip1694', 'ADA', true)})) + `
    <a class="annual-report" href="/reports/2026/" hreflang="en" target="_blank" rel="noopener">
      <strong>${t('overview.annualReport')} ${icon('out')}</strong>
      <span>${t('overview.reportSummary')}</span>
    </a>
    <div class="spread">
      <section class="balance">
        ${toolbar(`<h1>${t('overview.balance')} ${info('balance')}</h1>`, pngButton())}
        <div class="primary">${amount(t('overview.balance'), m.treasuryBalanceAda, 'balance', 'ADA', true)}
          <button class="copy" data-copy-balance title="${t('action.copyWithSource')}" aria-label="${t('action.copyBalance')}">${icon('copy')}</button>
        </div>
        <div class="secondary">${usd ? '≈ ' + amount(t('overview.estimated'), usd, 'balance', 'USD', true) + ' USD' : t('overview.usdUnavailable')}</div>
        <div class="readings">
          ${row(t('overview.change1y'), figure(t('overview.change1y'), change(m.treasuryChange1yAda), 'history'))}
          ${row(t('overview.circulation'), amount(t('overview.circulation'), m.circulationAda, 'balance', 'ADA', true))}
          ${row(t('overview.reserves'), amount(t('overview.reserves'), m.reservesAda, 'balance', 'ADA', true))}
        </div>
      </section>
      ${chart('history', filters)}
    </div>
    ${netChangeLimit(cip.nclPeriods)}
    ${fundingRails(treasury)}
    ${treasuryHealth(treasury, filters.hedge)}
    <div class="spread breakdown">
      <section class="leaders">
        ${toolbar(`<h2>${t('overview.topEntities')} ${info('entities')}</h2>`, actionLink('#entities', t('overview.allEntities')))}
        ${table('entities', [{...entityColumns[0], width: '56%'}, entityColumns[1]], leaders)}
      </section>
      <section class="chart">
        ${toolbar(`<h2>${t('overview.enactedByQuarter')} ${info('cip1694')}</h2>`, actionLink(cipLink, t('overview.allActions')))}
        ${quarterly(cip.quarterly)}
      </section>
    </div>`
}

function contractsSummary(c) {
  const metric = (key, value) => label(t(key), amount('Intersect · ' + t(key), value, 'intersect'))
  return `<div class="summary contract-summary">
    ${metric('col.contracted', c.totalContractedAda)}
    ${metric('col.disbursed', c.totalDisbursedAda)}
    ${metric('col.cancelled', c.totalCancelledAda)}
    ${metric('col.remaining', c.totalRemainingAda)}
  </div>
  ${progress(c.totalContractedAda, c.totalDisbursedAda, c.totalCancelledAda)}
  <div class="legend"><span>${t('col.disbursed')}</span><span>${t('col.cancelled')}</span><span>${t('col.remaining')}</span></div>
  <p class="hint">${t('hint.contractsMilestones', {withdrawn: fmt(c.withdrawnMilestones), total: fmt(c.totalMilestones)})}</p>
  ${chart('monthly')}`
}

function catalystSummary(c) {
  const metric = (key, value, currency) => label(t(key), amount('Catalyst · ' + t(key), value, 'catalyst', currency))
  const signoffs = figure(t('delivery.signoffs'), fmt(c.poaSignoffsIndexed), 'poa')
  const reports = figure(t('delivery.closeoutReports'), fmt(c.closeoutReportCount), 'delivery')
  return `<div class="summary">
    ${metric('col.adaAwarded', c.totalBudgetAda)}
    ${metric('col.adaDistributed', c.totalDistributedAda)}
    ${metric('col.usdAwarded', c.totalBudgetUsd, 'USD')}
    ${metric('col.usdDistributed', c.totalDistributedUsd, 'USD')}
  </div>
  <p class="hint">${t('hint.catalystPoa', {signoffs, reports})} ${info('poa')}</p>`
}

export function initialFilters(view, params = new URLSearchParams()) {
  const sort = {entities: 'direct', people: 'count', proposals: 'date', contracts: 'contracted', catalyst: 'id', cdh: 'grantee'}[view]
  const filters = {sort, desc: view !== 'catalyst', page: 0, query: '', group: 'all', fund: '', status: '', quarter: '', stage: 'enacted'}
  if (view === 'dreps') Object.assign(filters, drepFilters(params))
  if (view === 'overview') Object.assign(filters, {range: '1y', unit: 'ADA', hedge: 50})
  if (view === 'contracts' && Object.hasOwn(contractFilters, params.get('group'))) filters.group = params.get('group')
  if (view === 'cdh') {
    filters.desc = false
    filters.group = params.get('program') || 'all'
    filters.currency = params.get('currency') || ''
    filters.status = params.get('status') || ''
    filters.hideOperational = params.get('hideOperational') === '1'
  }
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
  const display = key === 'status' ? statusLabel : key === 'currency' ?
    unit => unit === 'unpriced' ? t('cdh.unpublished') : unit : periodLabel
  return `<select data-filter="${key}" aria-label="${esc(title)}"><option value="">${title}</option>${choices.map(item =>
    `<option value="${esc(item)}"${value === item ? ' selected' : ''}>${esc(display(item))}</option>`).join('')}</select>`
}

function filterBar(model, view, f) {
  const {catalyst: cat, cip1694: cip} = model.treasury
  const segment = (name, options, attr = 'group') => `<div class="group ${attr}-filter" role="group" aria-label="${name}">
    ${Object.entries(options).map(([key, text]) =>
      `<button data-${attr}="${esc(key)}" aria-pressed="${key === f[attr]}">${text}</button>`).join('')}</div>`
  let groups = ''
  if (view === 'cdh') {
    const programs = Object.keys(model.treasury.cdh.summary.byProgram)
    groups = segment(t('cdh.program'), {all: t('filter.all'),
      ...Object.fromEntries(programs.map(name => [name, esc(programLabel(name))]))})
    groups += `<label class="archive-toggle"><input type="checkbox" data-filter="hideOperational"${f.hideOperational ? ' checked' : ''}>
      ${t('cdh.hide')}</label>`
  }
  if (view === 'contracts') {
    const {contractHealth} = model.treasury.intersect
    const options = {all: t('filter.all')}
    for (const [key, count] of Object.entries(contractFilters)) {
      options[key] = t('contract.' + key) + ' <span>' + fmt(contractHealth[count]) + '</span>'
    }
    groups = segment(t('col.status'), options)
  }
  if (view === 'people') groups = segment(t('nav.people'), {
    all: t('filter.all'), catalyst: t('filter.catalyst'), authors: t('filter.authors'), multiple: t('filter.multiple')
  })
  if (view === 'catalyst') {
    const counts = {funds: cat.fundCount, all: cat.proposalCount, completed: cat.completedCount,
      active: cat.activeCount, stalled: cat.stalledCount, cancelled: cat.cancelledCount}
    groups = segment(t('col.status'), Object.fromEntries(Object.keys(counts).map(key => [
      key, t(key === 'all' ? 'filter.allProjects' : 'filter.' + key) + ' <span>' + fmt(counts[key]) + '</span>'
    ])))
    if (f.group === 'funds') return groups
  }
  if (view === 'proposals') {
    groups = segment(t('nav.fundingRails'), {
      all: t('filter.all'), cip1694: t('rail.cip1694'), intersect: t('rail.intersect'), catalyst: t('rail.catalyst')
    })
    if (f.group === 'cip1694') {
      groups += segment(t('search.group.cip1694'), {
        enacted: t('filter.enacted', {count: cip.enactedCount}),
        active: t('filter.activeActions', {count: model.pending.length}),
        expired: t('filter.expiredActions', {count: model.expired.length})
      }, 'stage')
      if (f.stage !== 'enacted') {
        const note = t(f.stage === 'active' ? 'hint.activeVotes' : 'hint.expiredVotes')
        groups += `<p class="hint">${note} ${info('votes')}</p>`
      }
    }
  }
  const placeholder = t('filter.search' + view[0].toUpperCase() + view.slice(1))
  let filters = ''
  if (view === 'cdh') {
    const statuses = [...new Set(model.treasury.cdh.records.map(r => r.status))].sort()
    filters += select('status', t('filter.allStatuses'), statuses, f.status)
    filters += select('currency', t('cdh.currencies'), [...archiveCurrencies, 'unpriced'], f.currency)
  }
  if (view === 'catalyst' || (view === 'proposals' && ['all', 'catalyst'].includes(f.group))) {
    filters += select('fund', t('filter.allFunds'), cat.funds.map(x => x.title), f.fund)
  }
  if (view === 'contracts' || (view === 'proposals' && f.stage === 'enacted')) {
    const rail = view === 'contracts' ? 'intersect' : f.group
    if (rail === 'cip1694') filters += select('quarter', t('filter.allQuarters'), model.treasury.cip1694.quarterly.map(x => x.quarter), f.quarter)
    const rows = model.directory.proposals.filter(p => rail === 'all' || p.rail === rail)
    const statuses = [...new Set(rows.map(p => p.status))].sort()
    if (statuses.length > 1) filters += select('status', t('filter.allStatuses'), statuses, f.status)
  }
  return `${groups}<div class="filters">
    <label>${icon('search')}<input type="search" data-filter="query" placeholder="${placeholder}" aria-label="${placeholder}" value="${esc(f.query)}" autocomplete="off"></label>
    ${filters}<button data-reset>${t('action.reset')}</button></div>`
}

const col = (key, name, get, show, width) => ({key, get name() { return t(name) }, get, show, width})
const numeric = (key, name, get, currency) => col(key, name, get, r => currency ? money(get(r), currency) : fmt(get(r)))
const deliveryColumn = col('delivery', 'col.delivery', p => (p.catalyst || p).completionRatePct, p => delivery(p, true))
const entityColumns = [
  col('name', 'col.entity', e => e.name, e => inspect('entity', e), '20%'),
  numeric('direct', 'col.directCip', e => e.cip1694.directAda, 'ADA'),
  numeric('shared', 'col.sharedCip', e => e.cip1694.sharedAda, 'ADA'),
  numeric('disbursed', 'col.intersectDisbursed', e => e.intersect.disbursedAda, 'ADA'),
  numeric('ada', 'col.catalystAda', e => e.catalyst.awardedAda, 'ADA'),
  numeric('usd', 'col.catalystUsd', e => e.catalyst.awardedUsd, 'USD'),
  numeric('count', 'col.proposals', e => e.proposalCount),
  numeric('people', 'col.people', e => e.peopleIds.length),
  deliveryColumn
]

const peopleColumns = [
  col('name', 'col.person', p => p.name, p => inspect('person', p) + (p.username ? `<small>@${esc(p.username)}</small>` : ''), '33%'),
  col('source', 'col.source', p => p.source, p => esc(kindLabel(p.source))),
  numeric('count', 'col.proposals', p => p.proposalCount),
  numeric('lead', 'col.leadSolo', p => p.soloOrLeadCount),
  numeric('co', 'col.coProposer', p => p.coProposerCount),
  deliveryColumn
]

function proposalMeta(p) {
  if (p.rail === 'intersect') return periodLabel(p.period) + ' · ' + p.id.split(':')[1]
  return t('rail.' + p.rail) + ' · ' + periodLabel(p.period)
}

const proposalColumns = [
  col('title', 'col.proposal', p => p.title, p => `${inspect('proposal', p)}<small>${esc(proposalMeta(p))}</small>`, '36%'),
  col('date', 'col.date', p => p.date, p => esc(p.date || '—')),
  col('awarded', 'col.authorizedAwarded', p => p.awarded, p => money(p.awarded, p.currency)),
  col('disbursed', 'col.paid', p => p.disbursed, p => p.disbursed == null ? '—' : money(p.disbursed, p.currency)),
  col('status', 'col.status', p => p.status, p => status(p)),
  col('proof', 'col.verify', null, proofLinks)
]

const actionColumns = [
  col('title', 'col.govAction', p => p.title, p => inspect('proposal', p) + voteNote(p), '32%'),
  col('date', 'col.dateEpoch', p => p.date || p.proposedEpoch, p => esc(periodLabel(p.period))),
  col('requested', 'col.requested', p => p.ada, p => p.ada == null ? '—' : money(p.ada)),
  col('drep', 'col.drepYes', p => p.votes?.drepYesPct, drepVote),
  col('cc', 'col.ccYesNo', p => p.votes?.ccYesCast, ccVotes),
  col('outcome', 'col.outcome', p => p.status, status),
  col('proof', 'col.verify', null, proofLinks)
]

const projectColumns = [
  col('title', 'col.catalystProject', p => p.title, p => `${inspect('proposal', p)}<small>${esc(periodLabel(p.period))} · ${status(p)}</small>`, '33%'),
  col('awarded', 'col.awarded', p => p.awarded, p => money(p.awarded, p.currency)),
  col('disbursed', 'col.distributed', p => p.disbursed, p => money(p.disbursed, p.currency)),
  col('poa', 'col.poaMilestones', p => p.milestonesDone, poa),
  col('activity', 'col.lastActivity', p => p.lastActivityDate, p => esc(p.lastActivityDate || '—')),
  col('proof', 'col.verify', null, proofLinks)
]

const contractColumns = [
  col('title', 'col.vendorContract', c => c.label, c => `${inspect('proposal', c, c.label)}<small>${esc(c.projectCode)} · ${status(c)}</small>${progress(c.totalAda, c.disbursedAda, c.cancelledAda)}`, '30%'),
  numeric('contracted', 'col.contracted', c => c.totalAda, 'ADA'),
  numeric('disbursed', 'col.disbursed', c => c.disbursedAda, 'ADA'),
  numeric('cancelled', 'col.cancelled', c => c.cancelledAda, 'ADA'),
  numeric('remaining', 'col.remaining', c => c.remainingAda, 'ADA'),
  col('milestones', 'col.withdrawn', c => c.milestonesWithdrawn, c => `${c.milestonesWithdrawn} / ${c.milestonesTotal}<small>${t('col.milestones')}</small>`),
  col('proof', 'col.verify', null, c => link(c.sundaeUrl, t('proof.sundae')))
]

const fundLink = (f, group = 'all') => `?group=${group}&amp;fund=${encodeURIComponent(f.title)}#catalyst`
const currency = f => f.budgetUsd ? 'USD' : 'ADA'
const budget = f => f.budgetUsd || f.budgetAda
const distributed = f => f.budgetUsd ? f.distributedUsd : f.distributedAda
const fundColumns = [
  col('id', 'col.fund', f => f.id, f => `<a href="${fundLink(f)}">${esc(periodLabel(f.title))}</a><small>${currency(f)}</small>`),
  numeric('count', 'col.proposals', f => f.proposalCount),
  col('completion', 'col.completed', f => f.completionPct, f => `<a href="${fundLink(f, 'completed')}">${f.completedCount} / ${f.proposalCount}</a><small>${fmt(f.completionPct, 1)}%</small>`),
  ...['active', 'stalled', 'cancelled'].map(key => col(key, 'filter.' + key, f => f[key + 'Count'],
    f => `<a href="${fundLink(f, key)}">${f[key + 'Count']}</a>`)),
  col('awarded', 'col.awarded', budget, f => money(budget(f), currency(f))),
  col('distributed', 'col.distributed', distributed, f => money(distributed(f), currency(f))),
  col('rate', 'col.paidAwarded', f => distributed(f) / budget(f), f => `${pct(distributed(f), budget(f))}${progress(budget(f), distributed(f))}`, '14%'),
  numeric('reports', 'col.reports', f => f.closeoutReportCount)
]

const archiveColumns = [
  col('grantee', 'cdh.granteeTitle', r => r.grantee, r =>
    `${inspect('cdh', r, r.grantee)}<small>${esc(r.title)}</small>${archiveFlags(r)}`, '32%'),
  col('program', 'cdh.programCategory', r => r.program, r =>
    `${esc(programLabel(r.program))}<small>${esc(r.category)}</small>`, '23%'),
  col('amount', 'cdh.amount', r => r.amount, archiveAmount),
  col('status', 'col.status', r => r.status, archiveStatus),
  col('proof', 'col.verify', null, archiveProof)
]
const columns = {dreps: drepColumns, entities: entityColumns, people: peopleColumns, proposals: proposalColumns,
  contracts: contractColumns, catalyst: fundColumns, cdh: archiveColumns}

function table(view, cols, rows, f) {
  const head = cols.map(c => {
    const current = f?.sort === c.key
    const sort = current ? `aria-sort="${f.desc ? 'descending' : 'ascending'}"` : ''
    const text = f && c.get ? `<button data-sort="${c.key}">${c.name}<span aria-hidden="true">${current ? f.desc ? '↓' : '↑' : '↕'}</span></button>` : c.name
    return `<th scope="col" ${sort} ${c.width ? `style="width:${c.width}"` : ''}>${text}</th>`
  }).join('')
  const body = rows.map((r, i) => `<tr>${cols.map(c =>
    `<td data-label="${c.name}" class="col-${c.key}">${view === 'dreps' ? c.show(r, f.page * drepPageSize + i + 1) : c.show(r)}</td>`).join('')}</tr>`).join('')
  return `<table class="${view}" aria-label="${t('nav.' + view)}"><thead><tr>${head}</tr></thead><tbody>${body}</tbody></table>`
}

const collator = new Intl.Collator('en', {numeric: true, sensitivity: 'base'})
export function results(model, view, f) {
  const pageSize = view === 'dreps' ? drepPageSize : 30
  const {treasury, directory, index} = model
  let source = directory[view], cols = columns[view]
  if (view === 'dreps') source = model.drepData.dreps
  if (view === 'cdh') source = treasury.cdh.records
  if (view === 'contracts') source = treasury.intersect.contracts.filter(c => contractMatches(c, f.group))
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
  const type = {entities: 'entity', people: 'person', cdh: 'cdh'}[view] || 'proposal'
  const words = normalize(f.query).split(/\s+/)
  const rows = source.filter(item => {
    if (view === 'dreps') return drepMatches(item, f) && (!f.query || matches(index.get('drep:' + item.id).text, words))
    if (view === 'cdh') {
      if (f.group !== 'all' && item.program !== f.group) return false
      if (f.hideOperational && (item.operational || item.internalTransfer)) return false
      if (f.currency && f.currency !== (item.amount == null ? 'unpriced' : item.currency)) return false
    }
    if (f.group === 'multiple' && item.proposalCount <= 1) return false
    if (f.group === 'authors' && item.source !== 'CIP-108 Author') return false
    if (view === 'people' && f.group === 'catalyst' && item.source !== 'Project Catalyst') return false
    if (view === 'proposals' && f.group !== 'all' && f.group !== item.rail) return false
    if (f.fund && f.fund !== item.period) return false
    if (f.quarter && f.quarter !== quarter(item.date)) return false
    if (f.status && f.status !== item.status) return false
    return !f.query || matches(index.get(recordKey(type, item)).text, words)
  })
  const {get} = cols.find(c => c.key === f.sort)
  rows.sort((a, b) => {
    const x = get(a), y = get(b)
    if (view === 'dreps' && f.sort === 'power' && !(x > 0) && !(y > 0)) {
      if (a.delegators !== b.delegators) return (f.desc ? -1 : 1) * (a.delegators - b.delegators)
      if (a.votesCast !== b.votesCast) return (f.desc ? -1 : 1) * (a.votesCast - b.votesCast)
    }
    if (x == null || y == null) return Number(x == null) - Number(y == null)
    if (view === 'cdh' && f.sort === 'amount' && a.currency !== b.currency) {
      return archiveCurrencies.indexOf(a.currency) - archiveCurrencies.indexOf(b.currency)
    }
    if (['awarded', 'disbursed', 'distributed'].includes(f.sort) && ['proposals', 'catalyst'].includes(view)) {
      const unit = r => r.currency || currency(r)
      if (unit(a) !== unit(b)) return unit(a).localeCompare(unit(b))
    }
    return (f.desc ? -1 : 1) * (typeof x === 'number' ? x - y : collator.compare(x, y))
  })
  const pages = Math.ceil(rows.length / pageSize)
  if (view === 'dreps') f.page = Math.max(0, Math.min(f.page, pages - 1))
  const start = f.page * pageSize
  const end = Math.min(start + pageSize, rows.length)
  const count = pages > 1 ? t('filter.rangeCount', {start: fmt(start + 1), end: fmt(end), total: fmt(rows.length)}) :
    t(rows.length === 1 ? 'filter.recordOne' : 'filter.recordMany', {count: fmt(rows.length)})
  const mobileSort = `<div class="mobile-sort">${t('action.sortBy')} <select data-filter="sort" aria-label="${t('action.sortBy')}">
    ${cols.filter(c => c.get).map(c => `<option value="${c.key}"${f.sort === c.key ? ' selected' : ''}>${c.name}</option>`).join('')}
    </select><button data-sort="${f.sort}" aria-label="${t('action.reverseSort')}">${f.desc ? '↓' : '↑'}</button></div>`
  const pager = pages > 1 ? `<div class="pager"><button data-page="-1" ${!start ? 'disabled' : ''}>${t('action.previous')}</button>
    <span>${f.page + 1} / ${pages}</span><button data-page="1" ${end === rows.length ? 'disabled' : ''}>${t('action.next')}</button></div>` : ''
  const totals = view === 'cdh' && rows.length && rows.length < source.length ? filteredTotals(rows) : ''
  return totals + `<div class="results-bar"><span role="status">${count}</span>${mobileSort}${pager}</div>` +
    (rows.length ? table(view, cols, rows.slice(start, end), f) + pager :
      `<p class="empty">${t('filter.empty')} <button data-reset>${t('action.clearFilters')}</button></p>`)
}

export function renderView(model, view, f) {
  if (view === 'dreps') return drepView(model, f, model.drepData && results(model, view, f))
  if (view === 'overview') return overview(model, f)
  if (view === 'changelog') return changelog(model.changelog)
  if (view === 'cdh') {
    const {cdh} = model.treasury
    const {totalRecords, unpricedCount} = cdh.summary
    return takeaway(t('cdh.takeaway', {count: fmt(totalRecords), unpriced: fmt(unpricedCount)})) +
      toolbar(`<h1>${t('nav.cdh')}</h1>`, pngButton()) + archiveSummary(cdh) +
      `<div class="archive-controls">${filterBar(model, view, f)}</div>
       <div id="ledger-results">${results(model, view, f)}</div>`
  }
  const {intersect: inter, cip1694: cip, catalyst: cat} = model.treasury
  const {counts: n, people} = model.directory
  const multiple = people.filter(p => p.proposalCount > 1).length
  const summary = {
    entities: t('summary.entities', {entities: fmt(n.entities), mapped: fmt(n.proposals - n.unmappedProposals), unmapped: fmt(n.unmappedProposals)}),
    people: t('summary.people', {people: fmt(n.people), multiple: fmt(multiple)}),
    proposals: t('summary.proposals', {total: fmt(n.proposals), enacted: fmt(cip.enactedCount), contracts: fmt(inter.projectCount), catalyst: fmt(cat.proposalCount)}),
    contracts: t('summary.contracts', {pct: pct(inter.totalDisbursedAda, inter.totalContractedAda), contracts: fmt(inter.projectCount)}),
    catalyst: t('summary.catalyst', {funds: cat.fundCount, completed: fmt(cat.completedCount), cancelled: fmt(cat.cancelledCount), active: fmt(cat.activeCount), stalled: fmt(cat.stalledCount)})
  }
  const intro = {
    entities: `<p class="hint">${t('hint.entities', {link: link(github + '/blob/main/config/entities.json', 'config/entities.json')})}</p>`,
    people: `<p class="hint">${t('hint.people')}</p>`,
    proposals: `<p class="hint">${t('hint.proposals')}
      ${f.group === 'all' ? `<a href="?rail=cip1694&amp;stage=expired#proposals">${t('hint.expiredLink')}</a>` : ''}</p>`,
    contracts: contractsSummary(inter), catalyst: catalystSummary(cat)
  }
  const deliveryHint = ['entities', 'people'].includes(view) ?
    `<p class="hint">${t('hint.delivery')} ${info('delivery')}</p>` : ''
  return takeaway(summary[view]) +
    toolbar(`<h1>${t('nav.' + view)} ${info(view === 'contracts' ? 'intersect' : view)}</h1>`, pngButton()) +
    intro[view] + deliveryHint + filterBar(model, view, f) +
    `<div id="ledger-results">${results(model, view, f)}</div>`
}
