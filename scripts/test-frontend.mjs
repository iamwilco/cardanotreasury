// Run with node --test scripts/test-frontend.mjs against any published snapshot.
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import test from 'node:test'
import {drawer} from '../assets/inspect.js'
import {geometry, series} from '../assets/charts.js'
import {buildLedger, catalystMatches, itemize, loadChangelog, quarter, roleFor, search} from '../assets/model.mjs'

const read = async file => JSON.parse(await readFile(new URL('../data/' + file + '.json', import.meta.url)))
const treasury = await read('treasury')
const directory = await read('directory')
const model = buildLedger(treasury, directory)

test('the public changelog loads the published entries in release order', async () => {
  const entries = await loadChangelog(async path => {
    assert.equal(path, './config/changelog.json')
    return new Response(await readFile(new URL('../' + path, import.meta.url)))
  })
  assert(entries.length > 0)
  for (const [i, entry] of entries.entries()) {
    assert.match(entry.version, /^\d+\.\d+(\.\d+)?$/)
    assert.equal(new Date(entry.date).toISOString().slice(0, 10), entry.date)
    if (i) assert(entries[i - 1].date >= entry.date)
    for (const field of ['title', 'category', 'details']) assert(entry[field].trim())
  }
  await assert.rejects(loadChangelog(async () => Response.json({entries: [{}]})), /Invalid changelog/)
  await assert.rejects(loadChangelog(async () => new Response(null, {status: 404})), /unavailable/)
})

test('expired and dropped withdrawals are searchable and isolated from every funded total', () => {
  const cip = treasury.cip1694
  const funded = [...model.proposal.values()]
  assert.equal(funded.length, directory.counts.proposals)
  const enacted = funded.filter(p => p.rail === 'cip1694')
  assert.equal(enacted.length, cip.enactedCount)
  assert.equal(enacted.reduce((sum, p) => sum + p.awarded, 0), cip.totalEnactedAda)
  assert.equal(model.expired.length, cip.rejectedOrExpired.length)
  const linked = new Set([...directory.entities, ...directory.people].flatMap(p => p.proposalIds))
  for (const p of [...cip.rejectedOrExpired, ...cip.active]) {
    const hit = search(model.index, p.id).cip1694.find(h => h.row.id === p.id)
    assert(hit)
    assert.equal(hit.row.status, p.outcome || 'Active')
    assert.equal(hit.row.awarded, undefined)
    assert.equal(hit.row.ada, p.ada)
    assert(!model.actions.has(p.id) && !model.proposal.has(p.id) && !linked.has(p.id))
    if (p.outcome) {
      assert(['Expired', 'Dropped'].includes(p.outcome))
      assert(search(model.index, p.outcome + ' ' + p.title).cip1694.includes(hit))
    }
  }
  // Keep both outcomes covered even in snapshots with only one of them.
  const dropped = {...cip.rejectedOrExpired[0], id: 'test:drop', title: 'Test request', outcome: 'Dropped'}
  const fixture = buildLedger({...treasury, cip1694: {...cip, rejectedOrExpired: [dropped]}}, directory)
  assert.equal(search(fixture.index, 'Dropped Test request').cip1694[0].row.id, dropped.id)
  assert(!fixture.proposal.has(dropped.id))
})

test('the universal index preserves every record ID, including nested separators', () => {
  for (const [type, rows] of Object.entries({entity: directory.entities, person: directory.people, proposal: directory.proposals})) {
    for (const record of rows) assert.equal(model.index.get(type + ':' + record.id).row, record)
  }
  for (const p of model.pending) assert(!directory.proposals.some(r => r.id === p.id))
})

test('all recipient addresses, vendor addresses and project codes lead to the right records', () => {
  for (const action of treasury.cip1694.enacted) {
    for (const {stakeAddress} of action.recipients) {
      assert(search(model.index, stakeAddress).cip1694.some(h => h.row.id === action.id))
    }
  }
  for (const c of treasury.intersect.contracts) {
    for (const term of [c.projectCode, c.vendorAddress].filter(Boolean)) {
      assert(search(model.index, term).intersect.some(h => h.row.id === c.id))
    }
  }
})

function checkProfile(profile) {
  const groups = itemize(model, profile)
  const items = groups.flatMap(g => g.items)
  assert.deepEqual(items.map(p => p.id).sort(), [...profile.proposalIds].sort(), profile.id)
  for (const group of groups) {
    assert(group.items.every(p => p.rail === group.rail && p.currency === group.currency))
    if (group.rail === 'cip1694') assert.equal(group.disbursed, null)
  }
  const total = (key, field = 'awarded') => groups.find(g => g.key === key)?.[field] ?? 0
  const person = !!profile.soloOrLeadIds
  for (const currency of ['Ada', 'Usd']) {
    const key = currency.toLowerCase()
    assert.equal(total(key), person ? profile['catalyst' + currency + 'Awarded'] : profile.catalyst['awarded' + currency])
    assert.equal(total(key, 'disbursed'), person ? profile['catalyst' + currency + 'Distributed'] : profile.catalyst['distributed' + currency])
  }
  if (person) {
    assert.equal(total('direct') + total('shared'), profile.cip1694Ada)
    assert.equal(items.filter(p => roleFor(profile, p.id) === 'Lead / solo').length, profile.soloOrLeadCount)
    assert.equal(items.filter(p => roleFor(profile, p.id) === 'Co-proposer').length, profile.coProposerCount)
    assert.equal(items.filter(p => p.completed).length, profile.completedCount)
  } else {
    assert.equal(total('direct'), profile.cip1694.directAda)
    assert.equal(total('shared'), profile.cip1694.sharedAda)
    assert.equal(total('intersect'), profile.intersect.contractedAda)
    assert.equal(total('intersect', 'disbursed'), profile.intersect.disbursedAda)
  }
}

test('every entity drawer reconciles by rail, attribution and currency', () => directory.entities.forEach(checkProfile))
test('every person drawer reconciles by author role, completion and currency', () => directory.people.forEach(checkProfile))

test('only audited entities link to the exact Cardano DeFi market', () => {
  const prefix = 'https://www.cardanodefi.io/?inspect='
  for (const e of directory.entities) {
    const html = drawer(model, 'entity:' + e.id, 1)
    assert.equal(html.split(prefix).length - 1, e.cardanodefiSlug ? 1 : 0, e.id)
    if (e.cardanodefiSlug) assert(html.includes('href="' + prefix + encodeURIComponent(e.cardanodefiSlug) + '"'), e.id)
  }
})

function checkDelivery(metrics, projects, id) {
  const done = projects.filter(p => p.status === 'Completed').length
  const cancelled = projects.filter(p => p.status === 'Cancelled').length
  const resolved = done + cancelled
  assert.equal(metrics.completedCount, done, id)
  assert.equal(metrics.cancelledCount, cancelled, id)
  assert.equal(metrics.activeCount, projects.length - resolved, id)
  assert.equal(metrics.stalledCount, projects.filter(p => p.stalledMonths >= 6).length, id)
  assert.equal(metrics.closeoutReportCount, projects.filter(p => p.hasCloseoutReport).length, id)
  if (metrics.completionRatePct !== undefined) {
    assert.equal(metrics.completionRatePct, resolved ? Number((done / resolved * 100).toFixed(1)) : null, id)
  }
}

test('entity and person delivery rates reconcile to resolved Catalyst grants only', () => {
  for (const profile of [...directory.entities, ...directory.people]) {
    const metrics = profile.catalyst || profile
    assert(Object.hasOwn(metrics, 'completionRatePct'))
    const projects = profile.proposalIds.map(id => model.proposal.get(id)).filter(p => p.rail === 'catalyst')
    checkDelivery(metrics, projects, profile.id)
  }
})

test('Catalyst filters reconcile by fund and include stalled projects within active', () => {
  const all = directory.proposals.filter(p => catalystMatches(p, 'all'))
  for (const f of [treasury.catalyst, ...model.funds]) {
    const projects = f.title ? all.filter(p => p.period === f.title) : all
    checkDelivery(f, projects, f.title)
    for (const key of ['completed', 'active', 'cancelled', 'stalled']) {
      assert.equal(projects.filter(p => catalystMatches(p, key)).length, f[key + 'Count'])
    }
  }
  assert(all.filter(p => catalystMatches(p, 'stalled')).every(p => catalystMatches(p, 'active')))
  assert(catalystMatches({rail: 'catalyst', stalledMonths: 6}, 'stalled'))
  assert(!catalystMatches({rail: 'catalyst', stalledMonths: 5}, 'stalled'))
})

test('one year of consecutive epochs reconciles to the current balance and net change', () => {
  const {treasuryHistory: points, treasuryBalanceAda, treasuryChange1yAda, epoch} = treasury.macro
  assert(points.length >= 73)
  for (const [i, p] of points.entries()) {
    assert(Number.isSafeInteger(p.treasuryAda) && p.treasuryAda >= 0)
    assert(Number.isSafeInteger(p.reservesAda) && p.reservesAda >= 0)
    assert(Number.isSafeInteger(p.netChangeAda))
    if (!i) continue
    const previous = points[i - 1]
    assert.equal(p.epoch, previous.epoch + 1)
    assert.equal(Date.parse(p.date) - Date.parse(previous.date), 5 * 86400000)
    assert.equal(p.netChangeAda, p.treasuryAda - previous.treasuryAda)
  }
  assert.equal(points.at(-1).epoch, epoch)
  assert.equal(points.at(-1).treasuryAda, treasuryBalanceAda)
  assert.equal(treasuryChange1yAda, treasuryBalanceAda - points[0].treasuryAda)
})

test('monthly cashflows reconcile to withdrawn milestones and independently rounded contract amounts', () => {
  const {monthlyDisbursed: rows, totalDisbursedAda, withdrawnMilestones, projectCount} = treasury.intersect
  assert(rows.length > 0)
  for (const [i, p] of rows.entries()) {
    assert.match(p.month, /^\d{4}-(0[1-9]|1[0-2])$/)
    if (i) assert(rows[i - 1].month < p.month)
    assert(Number.isSafeInteger(p.ada) && p.ada >= 0)
    assert(Number.isSafeInteger(p.milestonesWithdrawn) && p.milestonesWithdrawn >= 0)
  }
  assert.equal(rows.reduce((s, p) => s + p.milestonesWithdrawn, 0), withdrawnMilestones)
  const diff = rows.reduce((s, p) => s + p.ada, 0) - totalDisbursedAda
  // Rounding to whole ADA can move each month and each contract by up to half an ADA.
  assert(Math.abs(diff) <= (rows.length + projectCount) / 2)
})

test('chart and export geometry preserve every historical balance and monthly withdrawal', () => {
  for (const key of ['history', 'monthly']) {
    const chart = series(treasury, key)
    const expected = key === 'monthly' ? treasury.intersect.monthlyDisbursed : treasury.macro.treasuryHistory
    assert.deepEqual(chart.points.map(p => p.value), expected.map(p => p.ada ?? p.treasuryAda))
    assert.deepEqual(chart.points.map(p => p.date), expected.map(p => p.month ?? p.date))
    for (const [w, h, font] of [[358, 150, 12], [565, 172, 12], [1092, 235, 18]]) {
      const {coords, path} = geometry(chart, w, h, font)
      assert.equal(coords.length, expected.length)
      assert(!/NaN|Infinity/.test(path))
      coords.forEach(({x, y}, i) => {
        assert(x >= 0 && x <= w && y >= 0 && y <= h)
        if (i) assert(x > coords[i - 1].x)
      })
    }
  }
})

test('overview quarters and Catalyst fund links reconcile to the underlying explorer rows', () => {
  for (const q of treasury.cip1694.quarterly) {
    const matches = directory.proposals.filter(p => p.rail === 'cip1694' && quarter(p.date) === q.quarter)
    assert.equal(matches.length, q.count)
    assert.equal(matches.reduce((n, p) => n + p.awarded, 0), q.ada)
  }
  for (const f of treasury.catalyst.funds) {
    const matches = directory.proposals.filter(p => p.rail === 'catalyst' && p.period === f.title)
    assert.equal(matches.length, f.proposalCount)
    assert.equal(matches.filter(p => p.completed).length, f.completedCount)
    for (const currency of ['Ada', 'Usd']) {
      const items = matches.filter(p => p.currency === currency.toUpperCase())
      assert.equal(items.reduce((n, p) => n + p.awarded, 0), f['budget' + currency])
      assert.equal(items.reduce((n, p) => n + p.disbursed, 0), f['distributed' + currency])
    }
  }
})
