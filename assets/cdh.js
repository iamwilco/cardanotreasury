import {sourceText, t} from './i18n.mjs'
import {archiveCurrencies, normalize} from './model.mjs'
import {amount, esc, figure, inspect, link, money, poa, status, statusLabel} from './ui.js'

export const programLabel = program => sourceText('cdh.program.', program)
export const originLabel = record => sourceText('cdh.origin.', record.fundingOrigin)

// Search matches the displayed program and status as well as the verbatim source fields.
export function localizeArchiveSearch(model) {
  for (const r of model.cdh.values()) {
    const hit = model.index.get(r.id)
    hit.originalText ??= hit.text
    hit.text = hit.originalText + ' ' + normalize([programLabel(r.program), originLabel(r), statusLabel(r.status)].join(' '))
  }
}

// Always retain the published wording, even alongside a translated explanation.
export function archiveNotice(original) {
  const text = sourceText('cdh.note.', original)
  const quote = text === original ? '' :
    `<details><summary>${t('cdh.original')}</summary><p lang="en">${esc(original)}</p></details>`
  return `<div class="archive-notice">${esc(text)}${quote}</div>`
}

export function archiveFlags(record) {
  const flags = []
  if (record.operational) flags.push(t('cdh.operational'))
  if (record.internalTransfer) flags.push(t('cdh.internal'))
  return flags.length ? `<small class="warning">△ ${flags.join(' · ')}</small>` : ''
}

export function archiveAmount(record) {
  const {amount: value, currency, grantee, sourceUrl} = record
  if (value == null) return `<span class="muted">${t('cdh.unpublished')}</span>`
  const label = [t('cdh.section'), grantee, programLabel(record.program)].join(' · ')
  return figure(label, money(value, currency) + ' ' + currency, sourceUrl)
}

export function archiveStatus(record) {
  const progress = record.milestonesTotal == null ? '' :
    `<small>${poa(record)} ${t('col.milestones')}</small>`
  return status(record) + progress
}

export function archiveProof(record) {
  return link(record.sourceUrl, new URL(record.sourceUrl).hostname)
}

export function archiveSummary(archive) {
  const {totalsByCurrency} = archive.summary
  const metrics = archiveCurrencies.map(unit => `<div class="metric"><span>${unit}</span>
    ${amount(t('cdh.section') + ' · ' + unit, totalsByCurrency[unit], 'cdh', unit)}</div>`).join('')
  return `${archiveNotice(archive.disclaimer)}
    <p class="archive-source">${t('cdh.gross')} ${link(archive.sourceUrl, t('col.source'))}</p>
    <div class="summary archive-summary">${metrics}</div>`
}

// Separate the totals for the matching set from the fixed, full-archive summary.
export function filteredTotals(rows) {
  const sums = new Map()
  let unpriced = 0
  for (const {currency, amount} of rows) {
    if (amount == null) unpriced++
    else sums.set(currency, (sums.get(currency) || 0) + amount)
  }
  const values = archiveCurrencies.filter(c => sums.has(c)).map(c => c + ' ' + money(sums.get(c), c))
  if (unpriced) values.push(t('cdh.unpriced', {count: unpriced}))
  return `<div class="archive-sums">${t('cdh.filtered')}${values.map(v => `<span>${v}</span>`).join('')}</div>`
}

export function profileArchive(model, profile) {
  const {cdh} = profile
  if (!cdh?.count) return ''
  const sums = archiveCurrencies.filter(c => cdh[c.toLowerCase()] > 0).map(c => {
    const label = [profile.name, t('cdh.section'), c].join(' · ')
    return `<span>${c} ${amount(label, cdh[c.toLowerCase()], 'cdh', c)}</span>`
  })
  if (cdh.unpricedCount) sums.push(`<span>${t('cdh.unpriced', {count: cdh.unpricedCount})}</span>`)
  const linked = cdh.recordIds.map(id => model.cdh.get(id))
  const records = linked.map(r => `<div class="archive-entry">
      <div>${inspect('cdh', r, r.grantee)}<small>${esc(r.title)}</small>${archiveFlags(r)}</div>
      <div>${archiveAmount(r)}</div>
      <small>${esc(programLabel(r.program))} · ${archiveStatus(r)}</small>
      <div class="proof">${archiveProof(r)}</div>
    </div>`)
  return `<section id="profile-archive" class="profile-archive" tabindex="-1">
    <h3>${t('cdh.section')} <small>${cdh.count}</small></h3>
    <p>${t('cdh.boundary')} ${t('cdh.attribution')}</p>
    ${linked.some(r => r.internalTransfer) ? `<p>${t('cdh.gross')}</p>` : ''}
    <div class="archive-sums">${sums.join('')}</div>${records.join('')}
  </section>`
}
