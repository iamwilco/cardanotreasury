import {getLang, t} from './i18n.mjs'
import {archiveCurrencies, itemize} from './model.mjs'
import {originLabel, programLabel} from './cdh.js'
import {ccVotes, sources, paidLabel, periodLabel, proposalCount, stageLabel, statusLabel, drepVote, fmt, money, poa, site, stamp} from './ui.js'
import {drepCard, drepChart} from './dreps.js'
import {geometry, series} from './charts.js'

export function citation(data, date, path) {
  const url = sources[data.source]?.[0] || data.source
  return [data.copy + ' · ' + data.value, t('site.title') + ' · ' + stamp(date), site + path, url].join('\n')
}

export function recordCard(model, hit) {
  const {row: r, title, group} = hit
  if (group === 'drep') return drepCard(model.drepData, 'named', r)
  if (group === 'cdh') {
    const value = r.amount == null ? t('cdh.amountUnknown') : money(r.amount, r.currency) + ' ' + r.currency
    const rows = [[t('cdh.grantee'), r.grantee], [t('cdh.amount'), value], [t('col.status'), statusLabel(r.status)],
      [t('cdh.origin'), originLabel(r)]]
    if (r.milestonesTotal != null) rows.push([t('proof.milestones'), poa(r)])
    return {title: programLabel(r.program), value: title, rows, source: new URL(r.sourceUrl).hostname,
      note: t('cdh.boundary'), warning: r.internalTransfer ? t('cdh.gross') : r.operational ? t('cdh.operational') : ''}
  }
  if (r.rail) {
    const action = r.rail === 'cip1694'
    const stage = r.stage ? t('col.requested') : stageLabel(r.rail)
    const value = r.stage ? r.ada : r.awarded
    const rows = [[stage, value == null ? t('drawer.noAdaRequest') : money(value, r.currency)]]
    if (r.disbursed != null) rows.push([paidLabel(r.rail), money(r.disbursed, r.currency)])
    rows.push([t('col.status'), statusLabel(r.status)], [t('card.period'), periodLabel(r.period)])
    if (r.stage) rows.push([t('col.drepYes'), drepVote(r)], [t('col.ccYesNo'), ccVotes(r)])
    if (r.rail === 'catalyst') rows.push([t('col.poaMilestones'), poa(r)], [t('col.lastActivity'), r.lastActivityDate || '—'])
    return {title: t('rail.' + r.rail), value: title, rows, source: new URL(r.sourceUrl).hostname,
      note: r.stage ? t('card.noteExcluded') :
        action ? t('card.noteAuthSeparate') : r.rail === 'intersect' ?
        t('card.noteIntersect') : t('card.noteWholeProject')}
  }
  const person = group === 'person'
  const rows = itemize(model, r).map(g => [
    t('drawer.ledger.' + g.key), g.disbursed == null ? money(g.awarded) : money(g.disbursed, g.currency) + ' / ' + money(g.awarded, g.currency)
  ])
  const roles = person ? ` · ${r.soloOrLeadCount} ${t('role.lead')} · ${r.coProposerCount} ${t('role.co')}` : ''
  const m = r.catalyst || r
  if (m.completionRatePct != null) rows.push([t('card.deliveryResolved'),
    `${m.completionRatePct}% · ${t('delivery.counts', {done: m.completedCount, cancelled: m.cancelledCount})}`])
  return {title: `${proposalCount(r.proposalCount)}${roles}`, value: title, rows,
    source: 'treasury.cardanodefi.io/data/directory.json',
    note: t(person ? 'card.noteProfilePerson' : 'card.noteProfileEntity')}
}

export function pageCard(model, view, basis) {
  if (view === 'dreps') return drepCard(model.drepData, basis)
  if (view === 'cdh') {
    const {totalRecords, unpricedCount, totalsByCurrency} = model.treasury.cdh.summary
    return {title: t('cdh.section'), value: t('filter.recordMany', {count: fmt(totalRecords)}),
      rows: [...archiveCurrencies.map(c => [c, money(totalsByCurrency[c], c)]), [t('cdh.unpublished'), fmt(unpricedCount)]],
      source: 'treasury.cardanodefi.io/data/cdh-archive.json', note: t('cdh.boundary'), warning: t('cdh.gross')}
  }
  const {macro, cip1694: cip, intersect: inter, catalyst: cat} = model.treasury
  const {counts, people} = model.directory
  const catalystRows = [
    [t('col.adaAwarded'), money(cat.totalBudgetAda)], [t('col.adaDistributed'), money(cat.totalDistributedAda)],
    [t('col.usdAwarded'), money(cat.totalBudgetUsd, 'USD')], [t('col.usdDistributed'), money(cat.totalDistributedUsd, 'USD')]
  ]
  const coverage = [[t('card.enactedActions'), fmt(cip.enactedCount)], [t('nav.contracts'), fmt(inter.projectCount)],
    [t('card.catalystProjects'), fmt(cat.proposalCount)], [t('card.withEntityMatch'), fmt(counts.proposals - counts.unmappedProposals)]]
  const source = 'treasury.cardanodefi.io/data/directory.json'
  const note = t('card.noteCipDoubleCount')
  return {
    overview: {title: t('overview.balance'), value: money(macro.treasuryBalanceAda), rows: [
      ['CIP-1694 · ' + t('status.Enacted'), money(cip.totalEnactedAda)], [t('col.intersectDisbursed'), money(inter.totalDisbursedAda)],
      ['Catalyst · ' + t('col.adaDistributed'), catalystRows[1][1]], ['Catalyst · ' + t('col.usdDistributed'), catalystRows[3][1]]], note, source: 'Koios · Sundae Treasury · Project Catalyst'},
    proposals: {title: t('card.proposalCoverage'), value: t('filter.recordMany', {count: fmt(counts.proposals)}), rows: coverage, source, note},
    people: {title: t('card.peopleDirectory'), value: t('card.peopleCount', {count: fmt(counts.people)}), rows: [
      [t('card.catalystSubmitters'), fmt(people.filter(p => p.source === 'Project Catalyst').length)],
      [t('card.cip108Authors'), fmt(people.filter(p => p.source === 'CIP-108 Author').length)],
      [t('filter.multiple'), fmt(people.filter(p => p.proposalCount > 1).length)]],
      source, note: t('card.noteRoles')},
    entities: {title: t('card.entityCoverage'), value: t('card.fundedEntities', {count: fmt(counts.entities)}),
      rows: [[t('card.allProposals'), fmt(counts.proposals)], coverage[3], [t('card.unmapped'), fmt(counts.unmappedProposals)]],
      source, note: t('card.noteSharedEntities')},
    catalyst: {title: t('nav.catalyst'), value: t('card.completedOfTotal', {completed: fmt(cat.completedCount), total: fmt(cat.proposalCount)}),
      rows: catalystRows, source: 'milestones.projectcatalyst.io', note: t('card.noteCatalystCurrency')},
    contracts: {title: t('nav.contracts'), value: t('card.contractedValue', {amount: money(inter.totalContractedAda)}),
      rows: [[t('col.disbursed'), money(inter.totalDisbursedAda)], [t('col.cancelled'), money(inter.totalCancelledAda)],
        [t('col.remaining'), money(inter.totalRemainingAda)], [t('drawer.milestonesWithdrawn'), inter.withdrawnMilestones + ' / ' + inter.totalMilestones]],
      source: 'treasury.sundae.fi', note}
  }[view]
}

function drawSeries(ctx, card, text, color) {
  const {monthly, selected} = card
  const h = 235
  const {left, right, grid, dates, path, coords} = geometry(card, 1092, h, 18)
  const point = card.points[selected], {x, y} = coords[selected]
  text(point.date + ' · ' + point.detail, 211, 21, {mono: true, ink: 'muted', right: true, max: 535})
  ctx.save()
  ctx.translate(54, 260)
  for (const {label, y} of grid) {
    text(label, y + 6, 18, {mono: true, ink: 'muted', x: 0})
    ctx.fillStyle = color('rule')
    ctx.fillRect(left, y, right - left, 1)
  }
  for (const {label, x} of dates) text(label, h + 32, 18, {mono: true, ink: 'muted', x})
  ctx.strokeStyle = color('axis')
  ctx.setLineDash([4, 5])
  ctx.stroke(new Path2D(`M${x} 0V${h}`))
  ctx.setLineDash([])
  ctx.lineWidth = 3
  ctx.lineJoin = 'round'
  ctx.strokeStyle = ctx.fillStyle = color('blue')
  if (monthly) ctx.fill(new Path2D(path))
  else ctx.stroke(new Path2D(path))
  if (y != null) {
    ctx.beginPath()
    ctx.arc(x, y, 6, 0, Math.PI * 2)
    ctx.fill()
  }
  ctx.restore()
}

function drawDrepBar(ctx, card, text, color) {
  ctx.fillStyle = color('grid')
  ctx.fillRect(54, 267, 1092, 32)
  let start = 54
  for (const segment of card.segments) {
    const width = segment.value / card.total * 1092
    ctx.fillStyle = color(segment.color)
    ctx.fillRect(start, 267, Math.max(0, width - (segment.name ? 1 : 0)), 32)
    start += width
  }
  for (const n of card.markers) {
    const x = 54 + n / 100 * 1092
    ctx.fillStyle = color('ink')
    ctx.fillRect(x, 260, 2, 45)
    text(n + '%', 254, 17, {mono: true, x: x - 14})
  }
}

export async function exportCard(model, view, key, chart, basis, drChart) {
  const hit = model.index.get(key)
  const card = drChart ? drepChart(model.drepData, basis, drChart) : chart ? series(model.treasury, chart.chart, chart) :
    hit ? recordCard(model, hit) : pageCard(model, view, basis)
  if (chart) {
    card.selected = Number(chart.selected)
    const {value} = card.points[card.selected]
    card.value = value == null ? t('overview.usdUnavailable') : money(value, card.unit)
  }
  const style = getComputedStyle(document.documentElement)
  const color = key => style.getPropertyValue('--' + key).trim()
  const brand = t('site.title')
  const cjk = getLang() === 'ja' ? ', "Hiragino Sans", "Yu Gothic", "Noto Sans JP"' :
    getLang() === 'zh' ? ', "PingFang SC", "Microsoft YaHei", "Noto Sans SC"' : ''
  const logo = new Image()
  const dark = document.documentElement.dataset.theme === 'dark'
  logo.src = 'assets/cardano-starburst-' + (dark ? 'white' : 'blue') + '.svg'
  await Promise.all([logo.decode(), document.fonts.load('500 24px Geist'), document.fonts.load('600 32px Inter')])
  const canvas = document.createElement('canvas')
  canvas.width = 2400
  canvas.height = 1350
  const ctx = canvas.getContext('2d')
  ctx.scale(2, 2)
  ctx.fillStyle = color('bg')
  ctx.fillRect(0, 0, 1200, 675)
  const rule = y => {
    ctx.fillStyle = color('rule')
    ctx.fillRect(54, y, 1092, 1)
  }
  const font = (size, mono = false) => (mono ? '500 ' + size + 'px Geist' : '540 ' + size + 'px Inter') + cjk + ', sans-serif'
  function text(value, y, size, {x = 54, right = false, mono = false, ink = 'ink', max = 1092} = {}) {
    ctx.font = font(size, mono)
    ctx.fillStyle = color(ink)
    ctx.textAlign = right ? 'right' : 'left'
    const width = ctx.measureText(value).width
    if (width > max) ctx.font = font(size * max / width, mono)
    ctx.fillText(value, right ? 1146 : x, y, max)
  }
  // Keep long proposal titles intact in the space above the first ledger rule.
  function recordTitle(value) {
    ctx.font = font(45)
    if (ctx.measureText(value).width <= 1300) return text(value, 221, 45, {ink: 'blue'})
    const words = Intl.Segmenter
      ? Array.from(new Intl.Segmenter(getLang(), {granularity: 'word'}).segment(value), s => s.segment)
      : value.split(/(\s+)/)
    for (const size of [34, 24, 18]) {
      ctx.font = font(size)
      const lines = ['']
      for (const word of words) {
        const line = lines.at(-1)
        if (line && ctx.measureText(line + word).width > 1092) lines.push(word.trimStart())
        else lines[lines.length - 1] += word
      }
      if (size > 18 && lines.length * size > 72) continue
      const fit = Math.min(size, 72 / lines.length)
      const top = 205 + fit * .35 - (lines.length - 1) * fit * .6
      lines.forEach((line, i) => text(line, top + i * fit * 1.2, fit, {ink: 'blue'}))
      return
    }
  }
  ctx.drawImage(logo, 54, 21, 49, 45)
  text(brand, 53, 28, {x: 119, max: 682})
  text(stamp(card.generatedAt || model.treasury.generatedAt), 51, 20, {right: true, mono: true, ink: 'muted'})
  rule(88)
  text(card.title, 144, 29)
  if (hit) recordTitle(card.value)
  else text(card.value, 221, 60, {mono: true, ink: 'blue', max: chart ? 530 : 1092})
  if (chart) drawSeries(ctx, card, text, color)
  if (card.segments) drawDrepBar(ctx, card, text, color)
  card.rows?.forEach(([label, value], i) => {
    const start = card.segments ? 325 : 265
    const step = (537 - start) / card.rows.length
    const y = start + i * step
    rule(y)
    text(label, y + step / 2 + 9, 25, {max: 585})
    text(value, y + step / 2 + 9, 26, {mono: true, right: true, max: 490})
  })
  text(card.note, card.warning ? 561 : 576, 19, {ink: 'muted'})
  if (card.warning) text(card.warning, 589, 18, {ink: 'muted'})
  rule(605)
  text(card.source, 646, 19, {ink: 'muted', max: 780})
  text('treasury.cardanodefi.io', 646, 21, {right: true})
  const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/png'))
  const url = URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.download = 'cardano-treasury-' + (drChart || chart?.chart || (hit ? hit.group : view)) + '.png'
  anchor.href = url
  anchor.click()
  setTimeout(() => URL.revokeObjectURL(url), 30000)
}
