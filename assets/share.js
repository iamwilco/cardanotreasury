import {itemize, railNames} from './model.mjs'
import {ccVotes, definitions, drepVote, fmt, money, poa, site, stamp} from './ui.js'
import {geometry, series} from './charts.js'

export function citation(data, date, path) {
  const url = definitions[data.source]?.[2][0] || data.source
  return [data.copy + ' · ' + data.value, 'Cardano Treasury · ' + stamp(date), site + path, url].join('\n')
}

function recordCard(model, hit) {
  const {row: r, title, group} = hit
  if (r.rail) {
    const action = r.rail === 'cip1694'
    const stage = r.stage ? 'Requested' : action ? 'Authorized' : r.rail === 'intersect' ? 'Contracted' : 'Awarded'
    const value = r.stage ? r.ada : r.awarded
    const rows = [[stage, value == null ? 'No ADA request' : money(value, r.currency)]]
    if (r.disbursed != null) rows.push([r.rail === 'intersect' ? 'Disbursed' : 'Distributed', money(r.disbursed, r.currency)])
    rows.push(['Status', r.status], ['Period', r.period])
    if (r.stage) rows.push(['DRep Yes', drepVote(r)], ['CC Yes / No', ccVotes(r)])
    if (r.rail === 'catalyst') rows.push(['PoA milestones', poa(r)], ['Last activity', r.lastActivityDate || '—'])
    return {title: railNames[r.rail], value: title, rows, source: new URL(r.sourceUrl).hostname,
      note: r.stage ? 'Excluded from enacted withdrawals and funding totals.' :
        action ? 'Authorization and final spending are separate stages.' : r.rail === 'intersect' ?
        'CIP-1694 withdrawals fund these contracts.' : 'Figures cover the whole project.'}
  }
  const person = group === 'person'
  const rows = itemize(model, r).map(g => [
    g.title, g.disbursed == null ? money(g.awarded) : money(g.disbursed, g.currency) + ' / ' + money(g.awarded, g.currency)
  ])
  const roles = person ? ` · ${r.soloOrLeadCount} lead or solo · ${r.coProposerCount} co-proposer` : ''
  const m = r.catalyst || r
  if (m.completionRatePct != null) rows.push(['Catalyst delivery · resolved grants',
    `${m.completionRatePct}% · ${m.completedCount} done / ${m.cancelledCount} cancelled`])
  return {title: `${r.proposalCount} ${r.proposalCount === 1 ? 'proposal' : 'proposals'}${roles}`, value: title, rows,
    source: 'treasury.cardanodefi.io/data/directory.json',
    note: 'CIP-1694 shows authorizations. Other rows show paid / budget. ' +
      (person ? 'Team totals do not indicate personal payments.' : 'Shared amounts are full actions. Keep rails separate.')}
}

function pageCard(model, view) {
  const {macro, cip1694: cip, intersect: inter, catalyst: cat} = model.treasury
  const {counts, people} = model.directory
  const catalystRows = [
    ['ADA awarded', money(cat.totalBudgetAda)], ['ADA distributed', money(cat.totalDistributedAda)],
    ['USD awarded', money(cat.totalBudgetUsd, 'USD')], ['USD distributed', money(cat.totalDistributedUsd, 'USD')]
  ]
  const coverage = [['Enacted actions', fmt(cip.enactedCount)], ['Intersect contracts', fmt(inter.projectCount)],
    ['Catalyst projects', fmt(cat.proposalCount)], ['With an entity match', fmt(counts.proposals - counts.unmappedProposals)]]
  const source = 'treasury.cardanodefi.io/data/directory.json'
  const note = 'CIP-1694 authorizes withdrawals. These funds also finance Intersect contracts. Keep totals separate.'
  return {
    overview: {title: 'Treasury balance', value: money(macro.treasuryBalanceAda), rows: [
      ['CIP-1694 enacted', money(cip.totalEnactedAda)], ['Intersect disbursed', money(inter.totalDisbursedAda)],
      ['Catalyst ADA distributed', catalystRows[1][1]], ['Catalyst USD distributed', catalystRows[3][1]]], note, source: 'Koios · Sundae Treasury · Project Catalyst'},
    proposals: {title: 'Proposal coverage', value: fmt(counts.proposals) + ' records', rows: coverage, source, note},
    people: {title: 'People directory', value: fmt(counts.people) + ' people', rows: [
      ['Catalyst submitters', fmt(people.filter(p => p.source === 'Project Catalyst').length)],
      ['CIP-108 authors', fmt(people.filter(p => p.source === 'CIP-108 Author').length)],
      ['Multiple proposals', fmt(people.filter(p => p.proposalCount > 1).length)]],
      source, note: 'Roles follow the order of authors in public records.'},
    entities: {title: 'Entity coverage', value: fmt(counts.entities) + ' funded entities',
      rows: [['All proposals', fmt(counts.proposals)], coverage[3], ['Unmapped', fmt(counts.unmappedProposals)]],
      source, note: 'A shared action can appear under multiple entities.'},
    catalyst: {title: 'Project Catalyst', value: fmt(cat.completedCount) + ' of ' + fmt(cat.proposalCount) + ' completed',
      rows: catalystRows, source: 'milestones.projectcatalyst.io', note: 'Funds 2–9 use USD. Later funds use ADA.'},
    contracts: {title: 'Intersect vendor contracts', value: money(inter.totalContractedAda) + ' contracted',
      rows: [['Disbursed', money(inter.totalDisbursedAda)], ['Cancelled', money(inter.totalCancelledAda)],
        ['Remaining', money(inter.totalRemainingAda)], ['Milestones withdrawn', inter.withdrawnMilestones + ' / ' + inter.totalMilestones]],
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
  ctx.beginPath()
  ctx.arc(x, y, 6, 0, Math.PI * 2)
  ctx.fill()
  ctx.restore()
}

export async function exportCard(model, view, key, chart) {
  const hit = model.index.get(key)
  const card = chart ? series(model.treasury, chart.chart) : hit ? recordCard(model, hit) : pageCard(model, view)
  if (chart) {
    card.selected = Number(chart.selected)
    card.value = money(card.points[card.selected].value)
  }
  const style = getComputedStyle(document.documentElement)
  const color = key => style.getPropertyValue('--' + key).trim()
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
  function text(value, y, size, {x = 54, right = false, mono = false, ink = 'ink', max = 1092} = {}) {
    ctx.font = mono ? '500 ' + size + 'px Geist' : '540 ' + size + 'px Inter'
    ctx.fillStyle = color(ink)
    ctx.textAlign = right ? 'right' : 'left'
    const width = ctx.measureText(value).width
    if (width > max) {
      if (width > max * 1.45) {
        while (ctx.measureText(value + '…').width > max * 1.45) value = value.slice(0, -1)
        value += '…'
      }
      const scaled = size * max / ctx.measureText(value).width
      ctx.font = ctx.font.replace(/[\d.]+px/, scaled + 'px')
    }
    ctx.fillText(value, right ? 1146 : x, y, max)
  }
  ctx.drawImage(logo, 54, 21, 49, 45)
  text('Cardano Treasury', 53, 28, {x: 119})
  text(stamp(model.treasury.generatedAt), 51, 20, {right: true, mono: true, ink: 'muted'})
  rule(88)
  text(card.title, 144, 29)
  text(card.value, 221, hit ? 45 : 60, {mono: !hit, ink: 'blue', max: chart ? 530 : 1092})
  if (chart) drawSeries(ctx, card, text, color)
  card.rows?.forEach(([label, value], i) => {
    const step = 272 / card.rows.length
    const y = 265 + i * step
    rule(y)
    text(label, y + step / 2 + 9, 25, {max: 585})
    text(value, y + step / 2 + 9, 26, {mono: true, right: true, max: 490})
  })
  text(card.note, 576, 19, {ink: 'muted'})
  rule(605)
  text(card.source, 646, 19, {ink: 'muted', max: 780})
  text('treasury.cardanodefi.io', 646, 21, {right: true})
  const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/png'))
  const url = URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.download = 'cardano-treasury-' + (chart?.chart || (hit ? hit.group : view)) + '.png'
  anchor.href = url
  anchor.click()
  setTimeout(() => URL.revokeObjectURL(url), 30000)
}
