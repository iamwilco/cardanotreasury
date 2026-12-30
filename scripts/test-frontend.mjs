// Run with node --test scripts/test-frontend.mjs against any published snapshot.
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import test from 'node:test'
import {drawer} from '../assets/inspect.js'
import {geometry, series} from '../assets/charts.js'
import {buildLedger, catalystMatches, inspectionKey, itemize, loadChangelog, quarter, roleFor, search} from '../assets/model.mjs'
import {detectLang, getLang, loadLanguage, setMessages, SUPPORTED_LANGS, t} from '../assets/i18n.mjs'
import {pageCard, recordCard} from '../assets/share.js'
import {initialFilters, pages, renderView} from '../assets/views.js'
import {esc, languageSelect, statusLabel} from '../assets/ui.js'

const read = async file => JSON.parse(await readFile(new URL('../data/' + file + '.json', import.meta.url)))
const treasury = await read('treasury')
const directory = await read('directory')
const model = buildLedger(treasury, directory)
const localFile = async url => new Response(await readFile(url))
await loadLanguage('en', localFile)

test('language detection prefers the URL, then storage, then the first supported browser locale', () => {
  const prefs = {stored: 'pt_BR', navigatorLangs: ['nl', 'ja-JP', 'en']}
  assert.equal(detectLang({...prefs, search: '?rail=catalyst&lang=FR-ca'}), 'fr')
  assert.equal(detectLang({...prefs, search: '?lang=en'}), 'en')
  assert.equal(detectLang({...prefs, search: '?lang=unknown'}), 'pt')
  assert.equal(detectLang({...prefs, stored: 'invalid'}), 'ja')
  assert.equal(detectLang({navigatorLangs: ['nl']}), 'en')
})

test('unavailable languages and missing messages fall back to English before interpolation', async () => {
  // Keep the partial test dictionary out of the shared renderer cache.
  const engine = await import('../assets/i18n.mjs?fallback')
  const request = url => url.pathname.endsWith('/en.json') ? localFile(url) : new Response(null, {status: 404})
  assert.equal(await engine.loadLanguage('de', request), 'en')
  assert.equal(await engine.loadLanguage('invalid', request), 'en')
  engine.setMessages('de', {'nav.search': 'Suche'})
  assert.equal(engine.t('nav.search'), 'Suche')
  assert.equal(engine.t('site.epochLabel', {epoch: 123}), 'Epoch 123')
  assert.equal(engine.t('unknown.label'), 'unknown.label')
})

test('every language renders views, raw status filters, records and share cards without missing messages', async () => {
  assert.deepEqual(SUPPORTED_LANGS, ['en', 'ja', 'es', 'fr', 'de', 'pt', 'zh', 'vi', 'sw'])
  const html = await readFile(new URL('../index.html', import.meta.url), 'utf8')
  const changelog = await loadChangelog(path => localFile(new URL('../' + path, import.meta.url)))
  const snapshot = {...model, changelog}
  const view = (name, query = '') => renderView(snapshot, name, initialFilters(name, new URLSearchParams(query)))
  const records = [directory.entities[0], directory.people[0], model.expired[0], model.pending[0],
    ...['cip1694', 'intersect', 'catalyst'].map(rail => directory.proposals.find(p => p.rail === rail))]
  for (const code of SUPPORTED_LANGS) {
    assert.equal(await loadLanguage(code, localFile), code)
    assert.equal(getLang(), code)
    const messages = JSON.parse(await readFile(new URL('../assets/i18n/' + code + '.json', import.meta.url)))
    assert.equal(t('nav.search'), messages['nav.search'])
    assert.equal(t('site.epochLabel', {epoch: 123}), messages['site.epochLabel'].replace('{epoch}', '123'))
    // Catch incorrect dynamic keys even when t() could fall back to the English dictionary.
    setMessages(code, new Proxy(messages, {get(dict, key) {
      assert(Object.hasOwn(dict, key), code + ' missing ' + key)
      return dict[key]
    }}))
    try {
      const output = [languageSelect(), languageSelect(true)]
      for (const [, key] of html.matchAll(/data-(?:i18n|aria)="([^"]+)"/g)) output.push(t(key))
      for (const name of pages) {
        const content = view(name)
        assert(content.includes(t(name === 'overview' ? 'overview.balance' : 'nav.' + name)))
        if (name === 'changelog') {
          for (const entry of changelog) {
            const release = code === 'en' || !entry.translations ? entry : entry.translations[code]
            assert(release?.title && content.includes(esc(release.title)))
            assert(release?.details && content.includes(esc(release.details)))
          }
        }
        output.push(content)
        if (name !== 'changelog') output.push(pageCard(model, name))
      }
      for (const stage of ['enacted', 'active', 'expired']) output.push(view('proposals', 'rail=cip1694&stage=' + stage))
      for (const group of ['all', 'stalled', 'active', 'completed', 'cancelled']) output.push(view('catalyst', 'group=' + group))
      const completed = view('proposals', 'rail=catalyst&completed=1')
      assert(completed.includes('value="Completed" selected>' + esc(t('status.Completed')) + '</option>'))
      assert.equal(statusLabel('In progress'), t('status.InProgress'))
      assert.equal(statusLabel('Closed (partial/cancelled)'), t('status.ClosedPartial'))
      output.push(completed, series(treasury, 'history'), series(treasury, 'monthly'))
      for (const row of records.filter(Boolean)) {
        const type = row.rail ? 'proposal' : row.kind ? 'entity' : 'person'
        const key = type + ':' + row.id
        const details = drawer(model, key, 2)
        const card = recordCard(model, model.index.get(key))
        assert(details.includes(esc(row.name || row.title)))
        assert.equal(card.value, row.name || row.title)
        output.push(details, card)
      }
      const leak = JSON.stringify(output).match(/\{\w+\}/)
      assert.equal(leak?.[0], undefined, code + ' contains an unresolved placeholder')
    } finally {
      setMessages(code, messages)
      await loadLanguage('en', localFile)
    }
  }
})

test('NCL windows reconcile to enacted withdrawals and exclude pending requests from usage', () => {
  const {nclPeriods, active} = treasury.cip1694
  const withdrawals = directory.proposals.filter(p => p.rail === 'cip1694')
  const pending = active.filter(a => a.type === 'TreasuryWithdrawals' && a.ada > 0)
  assert(nclPeriods.length >= 2)
  for (const period of nclPeriods) {
    const {id, startEpoch, endEpoch, ceilingAda} = period
    const inWindow = epoch => epoch >= startEpoch && epoch <= endEpoch
    const enacted = withdrawals.filter(p => inWindow(model.actions.get(p.id).enactedEpoch))
    const total = enacted.reduce((sum, p) => sum + p.awarded, 0)
    assert(startEpoch <= endEpoch && ceilingAda > 0)
    assert.equal(period.enactedCount, enacted.length, id)
    assert.equal(period.enactedAda, total, id)
    assert.equal(period.remainingAda, ceilingAda - total, id)
    assert.equal(period.usedPct, Number((100 * total / ceilingAda).toFixed(2)), id)
    const current = inWindow(treasury.macro.epoch)
    assert.equal(period.status === 'Active', current, id)
    assert.equal(period.activePendingCount, current ? pending.length : 0, id)
    assert.equal(period.activePendingAda, current ? pending.reduce((sum, a) => sum + a.ada, 0) : 0, id)
  }
})

test('public lookup.json reconciles with the directory, governance actions and recipient index', async () => {
  const lookup = await read('lookup')
  assert.equal(lookup.generatedAt, directory.generatedAt)
  assert.equal(lookup.source, 'https://treasury.cardanodefi.io/')
  const {entities, byActionId, byStakeAddress, byProposerSlug, byAuthor} = lookup
  const indexes = {entities, actions: byActionId, stakeAddresses: byStakeAddress, proposerSlugs: byProposerSlug, authors: byAuthor}
  for (const [key, index] of Object.entries(indexes)) {
    assert.equal(lookup.counts[key], Object.keys(index).length, key)
    assert(lookup.counts[key] > 0)
  }
  function checkTarget(record, key) {
    const url = new URL(record.treasuryUrl)
    assert.equal(url.origin + '/', lookup.source)
    const match = inspectionKey(model.index, url.hash.slice(1), url.searchParams.get('inspect'))
    assert.equal(match, key)
    assert(model.index.has(match))
  }
  assert.equal(lookup.counts.entities, directory.entities.length)
  for (const entity of directory.entities) {
    const row = entities[entity.id]
    checkTarget(row, 'entity:' + entity.id)
    assert.equal(row.name, entity.name)
    assert.equal(row.proposalCount, entity.proposalCount)
    assert.equal(row.directAdaAwarded, entity.directAdaAwarded)
    for (const rail of ['cip1694', 'intersect', 'catalyst']) {
      for (const [field, value] of Object.entries(row[rail])) assert.equal(value, entity[rail][field], entity.id + ' ' + field)
    }
  }
  for (const id of Object.values(byProposerSlug)) assert(model.entity.has(id))
  for (const author of Object.values(byAuthor)) {
    checkTarget(author, 'person:' + author.id)
    const person = model.person.get(author.id)
    assert.equal(author.name, person.name)
    assert.equal(author.proposalCount, person.proposalCount)
    assert.equal(author.completionRatePct, person.completionRatePct)
  }
  const withdrawals = [...model.actions.values(), ...model.pending.filter(p => p.type === 'TreasuryWithdrawals'), ...model.expired]
  assert.equal(lookup.counts.actions, withdrawals.length)
  for (const p of withdrawals) {
    const row = byActionId[p.id]
    checkTarget(row, 'proposal:' + p.id)
    assert.equal(row.status, p.status || 'Enacted')
    assert.equal(row.ada, p.ada)
    if (model.actions.has(p.id)) assert.deepEqual(row.entityIds, model.proposal.get(p.id).entityIds)
    assert(row.entityIds.every(id => model.entity.has(id)))
  }
  for (const r of treasury.cip1694.recipients) {
    const row = byStakeAddress[r.stakeAddress]
    assert.equal(row.role, 'recipient')
    assert.equal(row.label, r.label)
    assert.equal(row.enactedAda, r.enactedAda)
    assert.equal(row.dreptalkUrl, r.dreptalkUrl)
    if (row.entityIds.length === 1) checkTarget(row, 'entity:' + row.entityIds[0])
    else {
      const url = new URL(row.treasuryUrl)
      assert.equal(url.hash, '#proposals')
      assert.equal(initialFilters('proposals', url.searchParams).query, r.stakeAddress)
    }
  }
})

test('CIP-1694 drawers and search resolve each recipient by its exact stake address', () => {
  for (const r of treasury.cip1694.recipients) {
    const hits = r.label && search(model.index, r.label).cip1694
    for (const id of r.proposalIds) {
      const html = drawer(model, 'proposal:' + id, 1)
      assert(html.includes('data-address="' + r.stakeAddress + '"'))
      assert(html.includes('href="' + r.dreptalkUrl + '"'))
      if (r.label) {
        assert(html.includes(esc(r.label)))
        assert(hits.some(hit => hit.row.id === id))
      }
    }
  }
})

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
