// Run with node --test scripts/test-frontend.mjs against any published snapshot.
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import test from 'node:test'
import {drawer} from '../assets/inspect.js'
import {localizeArchiveSearch} from '../assets/cdh.js'
import {geometry, series} from '../assets/charts.js'
import {hedgeImpact, treasuryHealth} from '../assets/health.js'
import {accountResult, bindAccount} from '../assets/account.js'
import {drepChart, drepMatches, drepParams, voteRows} from '../assets/dreps.js'
import {buildLedger, drepLoader, indexDreps, catalystMatches, contractMatches, inspectionKey, itemize, loadChangelog, quarter, roleFor, search} from '../assets/model.mjs'
import {detectLang, getLang, loadLanguage, setMessages, sourceText, SUPPORTED_LANGS, t} from '../assets/i18n.mjs'
import {pageCard, recordCard} from '../assets/share.js'
import {initialFilters, pages, renderView, results} from '../assets/views.js'
import {esc, fmt, languageSelect, money, statusLabel} from '../assets/ui.js'

const read = async file => JSON.parse(await readFile(new URL('../data/' + file + '.json', import.meta.url)))
const treasury = await read('treasury')
const directory = await read('directory')
const dreps = await read('dreps')
const withVotes = buildLedger(treasury, directory)
indexDreps(withVotes, dreps)
const leader = dreps.dreps.find(r => r.name && r.profile && r.treasury.entityIds.length)
const drepKey = 'drep:' + leader.id
const rewardStates = ['active_drep', 'inactive_drep', 'retired_drep', 'always_abstain', 'always_no_confidence',
  'no_drep_delegated', 'stake_unregistered', 'enterprise_address']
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
  const snapshot = {...withVotes, changelog}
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
      localizeArchiveSearch(model)
      const archive = view('cdh')
      assert(archive.includes(esc(messages['cdh.note.overview'])))
      assert(archive.includes(t('cdh.hide')))
      assert(archive.includes('href="' + esc(treasury.cdh.sourceUrl) + '"'))
      for (const program of Object.keys(treasury.cdh.summary.byProgram)) {
        const label = sourceText('cdh.program.', program)
        assert(archive.includes(esc(label)))
        const hits = search(model.index, label).cdh.filter(h => h.row.program === program)
        assert.equal(hits.length, treasury.cdh.summary.byProgram[program].count)
      }
      assert.equal(sourceText('cdh.note.', 'New source wording'), 'New source wording')
      // Cover every published exception, including quoted denominations and the declined payment.
      const samples = new Map(treasury.cdh.records.map(r => [r.disclaimer, r]))
      for (const r of samples.values()) {
        const details = drawer(model, r.id, 2)
        const translation = sourceText('cdh.note.', r.disclaimer)
        if (code !== 'en') assert.notEqual(translation, r.disclaimer, code + ' ' + r.id)
        assert(details.includes(esc(translation)) && details.includes(esc(r.disclaimer)))
        assert(details.includes(esc(r.grantee)) && details.includes(esc(r.title)))
        assert(details.includes(esc(statusLabel(r.status))))
        assert(details.includes(t('cdh.boundary')))
        output.push(details, recordCard(model, model.index.get(r.id)))
      }
      output.push(drawer(model, 'person:pc:29242', 1))
      for (const [, key] of html.matchAll(/data-(?:i18n|aria)="([^"]+)"/g)) output.push(t(key))
      for (const name of pages) {
        const content = view(name)
        assert(content.includes(t(name === 'overview' ? 'overview.balance' : 'nav.' + name)))
        if (name === 'overview') {
          assert(content.includes('href="/reports/2026/" hreflang="en"'))
          assert(content.includes(t('overview.annualReport')))
          assert(content.includes(t('overview.reportSummary')))
          assert(t('nav.reports').trim())
        }
        if (name === 'changelog') {
          for (const entry of changelog) {
            const release = code === 'en' || !entry.translations ? entry : entry.translations[code]
            assert(release?.title && content.includes(esc(release.title)))
            assert(release?.details && content.includes(esc(release.details)))
          }
        }
        output.push(content)
        if (name !== 'changelog') output.push(pageCard(snapshot, name))
      }
      output.push(drawer(snapshot, drepKey, 1), recordCard(snapshot, snapshot.index.get(drepKey)),
        drepChart(dreps, 'withdrawalAdjusted', 'power'), drepChart(dreps, 'named', 'coverage'),
        view('dreps', 'status=Retired'), ...rewardStates.map(rewardStatus => accountResult(snapshot, {rewardStatus})))
      for (const stage of ['enacted', 'active', 'expired']) output.push(view('proposals', 'rail=cip1694&stage=' + stage))
      for (const group of ['all', 'stalled', 'active', 'completed', 'cancelled']) output.push(view('catalyst', 'group=' + group))
      const completed = view('proposals', 'rail=catalyst&completed=1')
      assert(completed.includes('value="Completed" selected>' + esc(t('status.Completed')) + '</option>'))
      assert.equal(statusLabel('In progress'), t('status.InProgress'))
      assert.equal(statusLabel('Closed (partial/cancelled)'), t('status.ClosedPartial'))
      output.push(completed, series(treasury, 'history'), series(treasury, 'monthly'))
      const usd = series(treasury, 'history', {range: 'all', unit: 'USD'})
      const recipient = treasury.cip1694.recipients.find(r => r.totalObservedStablesUsd > 0)
      const action = drawer(model, 'proposal:' + recipient.proposalIds[0], 1)
      assert(action.includes(esc(t('health.caveat'))))
      assert(view('overview').includes(esc(t('health.methodology'))))
      assert(usd.peakLabel.includes(t('chart.peak')))
      output.push(action, usd, view('contracts', 'group=idle180'))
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
      localizeArchiveSearch(model)
    }
  }
})

test('CDH search and deep links use their own group and never create funded proposals', async () => {
  const {records, summary} = treasury.cdh
  const archive = await read('cdh-archive')
  assert.deepEqual(records.map(({entityIds, peopleIds, ...published}) => published), archive.records)
  assert.equal(summary.totalRecords, records.length)
  assert.equal(summary.unpricedCount, records.filter(r => r.amount == null).length)
  const funded = new Set(directory.proposals.map(p => p.id))
  assert.equal(model.proposal.size, funded.size)
  assert.equal(model.cdh.size, records.length)
  for (const r of records) {
    assert.equal(inspectionKey(model.index, 'cdh', r.id), r.id)
    assert.equal(model.index.get(r.id).group, 'cdh')
    assert.equal(model.index.get(r.id).row, r)
    assert(!funded.has(r.id) && !model.proposal.has(r.id) && !model.actions.has(r.id))
    assert(!model.index.has('proposal:' + r.id))
    const linked = [...r.entityIds.map(id => model.entity.get(id)), ...r.peopleIds.map(id => model.person.get(id))]
    const query = [r.grantee, r.title, r.category, r.program, ...linked.map(p => p.name)].join(' ')
    assert(search(model.index, query).cdh.some(hit => hit.row === r), r.id)
  }
  const ian = search(model.index, 'Ian').person.find(h => h.title === 'Ian McCullough')
  assert.equal(ian.row.proposalCount, 3)
  assert.equal(ian.row.catalystAdaAwarded, 380000)
  assert.equal(ian.row.cdh.count, 3)
  for (const query of ['Ian', 'Ian McCullough', 'Awen']) {
    const ids = search(model.index, query).cdh.map(hit => hit.row.id)
    assert(ian.row.cdh.recordIds.every(id => ids.includes(id)), query)
  }
  const html = drawer(model, ian.key, 1)
  for (const value of ['₳380,000', '$25,000 USD', '$5,000 USD', '₳16,217 ADA', '4 / 4', 'Awen (Ian McCullough)']) {
    assert(html.includes(value), value)
  }
})

test('archive drawers reconcile every linked record and currency independently of itemize()', () => {
  for (const [type, field] of [['entity', 'entityIds'], ['person', 'peopleIds']]) {
    for (const profile of model[type].values()) {
      const linked = treasury.cdh.records.filter(r => r[field].includes(profile.id))
      const ids = linked.map(r => r.id)
      assert.deepEqual(profile.cdh.recordIds, ids)
      assert.equal(profile.cdh.count, ids.length)
      const groups = itemize(model, profile)
      assert.deepEqual(groups, itemize(model, {...profile, cdh: undefined}))
      assert(groups.every(g => g.items.every(p => !model.cdh.has(p.id))))
      if (type === 'entity') {
        const direct = groups.filter(g => ['direct', 'ada'].includes(g.key)).reduce((sum, g) => sum + g.awarded, 0)
        assert.equal(profile.directAdaAwarded, direct, profile.id)
      }
      if (!ids.length) continue
      const key = type + ':' + profile.id
      const content = drawer(model, key, 1)
      const section = content.split('class="profile-archive"')[1]
      assert(section?.includes(t('cdh.boundary')), key)
      assert.deepEqual([...section.matchAll(/data-inspect="(cdh:[^"]+)"/g)].map(m => m[1]), ids, key)
      assert.equal(profile.cdh.unpricedCount, linked.filter(r => r.amount == null).length)
      for (const c of ['ADA', 'USD', 'EUR', 'GBP']) {
        const sum = linked.filter(r => r.currency === c).reduce((n, r) => n + r.amount, 0)
        assert.equal(sum, profile.cdh[c.toLowerCase()], key + ' ' + c)
        if (sum) assert(section.includes('data-value="' + money(sum, c) + '"'), key)
      }
      for (const r of linked) {
        const detail = drawer(model, r.id, 2)
        assert(detail.includes('data-inspect="' + key + '"'))
        assert(detail.includes('href="' + esc(r.sourceUrl) + '"'))
      }
    }
  }
})

test('archive filters preserve currencies, distinguish unpublished from zero and exclude either spending flag', () => {
  const {records, summary} = treasury.cdh
  const tableIds = filters => {
    const selected = []
    for (let page = 0; page < records.length; page++) {
      const html = results(model, 'cdh', {...initialFilters('cdh'), ...filters, page})
      selected.push(...[...html.matchAll(/data-inspect="(cdh:[^"]+)"/g)].map(m => m[1]))
      if (!/data-page="1"\s*>/.test(html)) break
    }
    return selected.sort()
  }
  const matching = predicate => records.filter(predicate).map(r => r.id).sort()
  assert.deepEqual(tableIds({}), records.map(r => r.id).sort())
  for (const [currency, total] of Object.entries(summary.totalsByCurrency)) {
    const rows = records.filter(r => r.currency === currency)
    assert.equal(total, rows.reduce((n, r) => n + r.amount, 0))
    assert.deepEqual(tableIds({currency}), matching(r => r.currency === currency))
  }
  for (const group of Object.keys(summary.byProgram)) {
    assert.deepEqual(tableIds({group}), matching(r => r.program === group))
  }
  assert.deepEqual(tableIds({hideOperational: true}), matching(r => !(r.operational || r.internalTransfer)))
  assert.deepEqual(tableIds({currency: 'unpriced'}), matching(r => r.amount == null))
  const declined = records.find(r => r.status === 'Declined payment')
  assert.equal(declined.amount, 0)
  assert(drawer(model, declined.id, 1).includes('$0 USD'))
  assert.deepEqual(tableIds({status: declined.status}), matching(r => r.status === declined.status))
  const internal = records.find(r => r.internalTransfer)
  const fixture = {...model, treasury: {...treasury, cdh: {records: [{...internal, operational: false}]}}}
  const hidden = results(fixture, 'cdh', {...initialFilters('cdh'), hideOperational: true})
  assert(!hidden.includes(internal.id))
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

test('balance ranges and denominated peaks reconcile to each epoch in SVG and PNG geometry', () => {
  const {treasuryHistoryAll: all, treasuryHistory: year, epoch} = treasury.macro
  // 468 epochs at v1.6. Keep checking continuity as new epochs arrive.
  assert(all.length >= 468)
  assert.equal(all.length, epoch - 209 + 1)
  assert.equal(all[0].date, '2020-08-03')
  assert.equal(year.length, 73)
  assert.deepEqual(all.slice(-73), year)
  for (const [i, p] of all.entries()) {
    assert.equal(p.epoch, 209 + i)
    assert.equal(p.treasuryUsd, p.adaPriceUsd == null ? null : Math.round(p.treasuryAda * p.adaPriceUsd))
  }
  for (const unit of ['ADA', 'USD']) {
    const field = unit === 'ADA' ? 'treasuryAda' : 'treasuryUsd'
    const peak = all.filter(p => p[field] != null).reduce((a, b) => b[field] > a[field] ? b : a)
    for (const range of ['1y', 'all']) {
      const data = series(treasury, 'history', {range, unit})
      const rows = range === 'all' ? all : year
      assert.deepEqual(data.points.map(p => p.value), rows.map(p => p[field]))
      assert.equal(data.peak.epoch, peak.epoch)
      assert.equal(data.peak.date, peak.date)
      assert.equal(data.peakValue, money(peak[field], unit))
      for (const [w, h, font] of [[358, 150, 12], [565, 172, 12], [1092, 235, 18]]) {
        const {coords, path, grid} = geometry(data, w, h, font)
        assert.equal(coords.length, rows.length)
        assert(!/NaN|Infinity|null/.test(path))
        assert(grid.every(g => g.label.startsWith(unit === 'USD' ? '$' : '₳')))
        coords.forEach(({x, y}, i) => {
          assert(x >= 0 && x <= w && (!i || x > coords[i - 1].x))
          if (rows[i][field] == null) assert.equal(y, null)
          else assert(Number.isFinite(y) && y >= 0 && y <= h)
        })
      }
    }
  }
})

test('missing USD prices break the line without a zero balance or a false peak', () => {
  const rows = treasury.macro.treasuryHistory.slice(0, 5)
  const missing = p => ({...p, adaPriceUsd: null, treasuryUsd: null})
  const chart = points => series({macro: {treasuryHistory: points, treasuryPeakUsd: null}}, 'history', {unit: 'USD'})
  const data = chart(rows.map((p, i) => i === 2 ? missing(p) : p))
  const {coords, path} = geometry(data, 358, 150, 12)
  assert.equal(coords[2].y, null)
  assert.equal(path.match(/M/g).length, 2)
  assert.equal(data.peakValue, '')
  assert.equal(geometry(chart(rows.map(missing)), 358, 150, 12).path, '')
})

test('hedging uses the two independent exposures and converts only the contract result back at spot', () => {
  const p = treasury.health.purchasingPower
  const overview = renderView(model, 'overview', initialFilters('overview'))
  assert.match(overview, /type="range" min="0" max="100" step="5" value="50"/)
  assert(overview.includes(esc(p.methodology)))
  for (const percent of [0, 50, 100]) {
    const expected = Math.round(percent / 100 * (p.contractsUnspentAtAuthAvgUsd - p.contractsUnspentAtSpotUsd))
    const enacted = Math.round(percent / 100 * (p.enactedUsdAtAuth - p.enactedUsdAtSpot))
    const preservedAda = Math.round(expected / p.adaPriceUsd)
    assert.deepEqual(hedgeImpact(p, percent), {preservedUsd: expected, preservedAda, preservedEnactedUsd: enacted})
    const html = treasuryHealth(treasury, percent)
    assert(html.includes(t('health.scenario', {pct: percent + '%'})))
    for (const value of [money(expected, 'USD'), money(enacted, 'USD'), money(preservedAda)]) {
      assert(html.includes('data-value="' + value + '"'), value)
    }
  }
  const missing = {...p, adaPriceUsd: null, contractsUnspentAtSpotUsd: null, enactedUsdAtSpot: null}
  assert.deepEqual(hedgeImpact(missing, 50), {preservedUsd: null, preservedAda: null, preservedEnactedUsd: null})
  assert.equal(hedgeImpact({...p, enactedUsdAtSpot: p.enactedUsdAtAuth + 100}, 50).preservedEnactedUsd, -50)
})

test('contract health links and ledger filters match both record IDs and remaining or reclaimed ADA', () => {
  const {contracts, contractHealth: h} = treasury.intersect
  const overview = treasuryHealth(treasury)
  for (const [key, count, total] of [
    ['idle90', h.idle90To179Count, h.idle90To179RemainingAda],
    ['idle180', h.idle180PlusCount, h.idle180PlusRemainingAda],
    ['pending0', h.pendingZeroCount, h.pendingZeroAda],
    ['cancelled', h.cancelledContractsCount, h.cancelledAda]
  ]) {
    const f = initialFilters('contracts', new URLSearchParams({group: key}))
    assert.equal(f.group, key)
    assert(overview.includes('href="?group=' + key + '#contracts"'))
    const rows = contracts.filter(c => contractMatches(c, f.group))
    assert.equal(rows.length, count)
    assert.equal(rows.reduce((n, c) => n + (key === 'cancelled' ? c.cancelledAda : c.remainingAda), 0), total)
    const expected = contracts.filter(c => key === 'cancelled' ? c.cancelledAda > 0 : c.stalledTier === key)
    assert.deepEqual(rows, expected)
    const ids = []
    for (let html = results(model, 'contracts', f); ; html = results(model, 'contracts', f)) {
      ids.push(...Array.from(html.matchAll(/data-inspect="proposal:([^"]+)"/g), m => m[1]))
      if (!/data-page="1"\s*>/.test(html)) break
      f.page++
    }
    assert.deepEqual(ids.sort(), expected.map(c => esc(c.id)).sort())
    if (key.startsWith('idle')) {
      for (const c of rows) {
        assert(c.idleDays >= 90 && (key === 'idle180') === (c.idleDays >= 180))
        assert(drawer(model, 'proposal:' + c.id, 1).includes(t('status.idle', {days: fmt(c.idleDays)})))
      }
    }
  }
  for (const key of ['stalled', 'cancelled']) assert(overview.includes('href="?group=' + key + '#catalyst"'))
})

test('governance thresholds show ranked counts, stake concentration and stale snapshots', () => {
  const g = treasury.health.governance
  const render = patch => treasuryHealth({...treasury, health: {...treasury.health, governance: {...g, ...patch}}})
  const html = render({stale: false})
  assert(g.nakamoto50Count > 0 && g.nakamoto50Count <= g.supermajority67Count)
  assert(g.supermajority67Count <= g.activeDrepsWithStake && g.activeDrepsWithStake <= g.registeredDreps)
  for (const [key, value] of [['half', g.nakamoto50Count], ['threshold', g.supermajority67Count],
    ['top', fmt(g.top10SharePct, 1) + '%'], ['registered', fmt(g.registeredDreps)], ['active', fmt(g.activeDrepsWithStake)]]) {
    const label = t('health.' + key) + ' · ' + t('site.epochLabel', {epoch: g.epoch})
    assert(html.includes('data-copy="' + label + '" data-value="' + value + '"'))
  }
  assert(html.includes('href="' + g.dreptalkUrl + '"'))
  assert(!html.includes(t('health.stale')))
  const stale = render({stale: true, nakamoto50Count: null, supermajority67Count: null})
  assert(stale.includes(t('health.stale')))
  assert(!/null|undefined|NaN/.test(stale))
})

test('each entity and person ledger shows the date of its own proposal when published', () => {
  const byAttribute = new Map(directory.proposals.map(p => [esc(p.id), p]))
  for (const [type, profiles] of [['entity', directory.entities], ['person', directory.people]]) {
    for (const profile of profiles) {
      const html = drawer(model, type + ':' + profile.id, 1)
      const entries = html.split('class="line entry"').slice(1)
      assert.equal(entries.length, profile.proposalIds.length)
      for (const line of entries) {
        const id = line.match(/data-inspect="proposal:([^"]+)"/)[1]
        const {date} = byAttribute.get(id)
        const meta = line.match(/<small>(.*?)<\/small>/s)[1]
        if (date) assert(meta.includes(`<time datetime="${date}">${date}</time>`), id)
        else assert(!meta.includes('<time'), id)
      }
    }
  }
})

test('observed stablecoins and the caveat stay with the correct receiving stake address', () => {
  const {recipients, recipientSummary} = treasury.cip1694
  assert(recipients.some(r => r.totalObservedStablesUsd > 0))
  for (const r of recipients) {
    for (const id of r.proposalIds) {
      const html = drawer(model, 'proposal:' + id, 1)
      const address = html.split('class="address"').find(s => s.includes('data-address="' + r.stakeAddress + '"'))
      assert.equal(address.includes(esc(recipientSummary.stablesCaveat)), r.totalObservedStablesUsd > 0)
      if (r.totalObservedStablesUsd > 0) {
        for (const [token, balance] of Object.entries(r.stableBalances)) {
          assert(address.includes(fmt(balance, 2) + ' ' + token + '</b>'))
        }
      } else assert(!address.includes('class="stables"'))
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

test('the revised annual report keeps its own calendar boundaries, downloads and social preview', async () => {
  const file = name => readFile(new URL('../reports/2026/' + name, import.meta.url))
  const html = (await file('index.html')).toString()
  const data = JSON.parse(await file('report-data.json'))
  const canonical = 'https://treasury.cardanodefi.io/reports/2026/'
  assert(html.includes('<link rel="canonical" href="' + canonical + '">'))
  for (const tag of ['og:image', 'twitter:image']) {
    assert(html.includes('"' + tag + '" content="' + canonical + 'preview.png"'))
  }
  const image = await file('preview.png')
  assert.deepEqual([image.readUInt32BE(16), image.readUInt32BE(20)], [2400, 1350])
  const pdf = 'Cardano-Treasury-Report-2026.pdf'
  assert.equal((await file(pdf)).subarray(0, 5).toString(), '%PDF-')
  for (const name of [pdf, 'report-data.json']) {
    assert(html.split('<a ').some(a => {
      const attrs = a.split('>')[0]
      return attrs.includes('href="/reports/2026/' + name + '"') && attrs.includes('download')
    }))
  }
  assert.equal(data.year, 2026)
  assert.equal(data.opening.date, '2026-01-01')
  assert.equal(data.closing.date, '2027-01-01')
  assert.equal(data.closing.treasuryUsd, Math.round(data.closing.treasuryAda * data.closing.adaPriceUsd))
  assert.equal((html.match(/<article /g) || []).length, 12)
  const script = (await file('report.js')).toString()
  assert(!script.includes('/data/treasury.json'))
  for (const row of [...data.withdrawals, ...data.expired].filter(r => r.date.startsWith('2026-'))) {
    assert(html.includes('href="' + row.source + '"'), row.id)
    assert(html.includes('href="' + (row.record || row.voteRecord) + '"'), row.id)
  }
})

test('DRep loading is deferred, coalesced and retryable, and search accepts names and IDs', async () => {
  const m = buildLedger(treasury, directory)
  let requests = 0
  const load = drepLoader(m, async file => {
    assert.equal(file, 'dreps')
    if (++requests === 1) throw Error('offline')
    return dreps
  })
  renderView(m, 'overview', initialFilters('overview'))
  assert.equal(requests, 0)
  assert.equal(inspectionKey(m.index, 'dreps', drepKey), drepKey)
  assert.equal(inspectionKey(m.index, 'dreps', leader.id), drepKey)
  assert.equal(search(m.index, leader.id).drep.length, 0)
  await Promise.all([load(), load()])
  assert(m.drepError)
  assert.match(drawer(m, drepKey, 1), /data-dr-retry/)
  await Promise.all([load(), load()])
  await load()
  assert.equal(requests, 2)
  assert.equal(m.drep.size, dreps.dreps.length)
  assert.equal(search(m.index, leader.id).drep[0].key, drepKey)
  assert(search(m.index, leader.name).drep.some(h => h.key === drepKey))
  assert.equal(m.proposal.size, model.proposal.size)
})

test('DRep directory round-trips query, pagination, filters and fair participation', () => {
  const query = 'basis=withdrawalAdjusted&status=all&rationale=high75Plus&voters=1&q=abc&sort=participation&order=asc&page=2'
  const f = initialFilters('dreps', new URLSearchParams(query))
  const url = new URLSearchParams()
  drepParams(f, url)
  assert.equal(url.toString(), query)
  const active = initialFilters('dreps')
  const count = options => dreps.dreps.filter(r => drepMatches(r, {...active, ...options})).length
  assert.equal(count({}), dreps.summary.activeCount)
  assert.equal(count({status:'expiring'}), dreps.summary.expiringSoonCount)
  assert.equal(count({status:'all', voters:true}), dreps.dreps.filter(r => r.treasury.votesCast > 0).length)
  assert.equal(count({rationale:'zero'}), dreps.dreps.filter(r => r.active && r.rationalePct === 0).length)
  assert.equal(count({rationale:'noVotes'}), dreps.dreps.filter(r => r.active && !r.votesCast).length)
  assert.equal(results(withVotes, 'dreps', active).match(/data-inspect="drep:/g).length, 50)
  const newer = dreps.dreps.find(r => r.active && r.votesCast && r.eligibleActions < dreps.actions.length)
  const eligible = dreps.actions.filter(a => a.windowEndEpoch >= newer.firstRegisteredEpoch &&
    a.proposedEpoch <= dreps.epoch).length
  const html = results(withVotes, 'dreps', {...active, query:newer.id})
  assert(html.includes(newer.votesCast + ' / ' + eligible))
  assert(html.includes(fmt(newer.votesCast / eligible * 100, 1) + '%'))
  const retired = dreps.dreps.find(r => r.votingPowerAda === null)
  const retiredKey = 'drep:' + retired.id
  const retiredPage = results(withVotes, 'dreps', {...active, status:'Retired'})
  const retiredOrder = [...retiredPage.matchAll(/data-inspect="drep:([^"]+)"/g)].map(m => m[1])
  const topRetired = dreps.dreps.filter(r => r.status === 'Retired').sort((a, b) => b.delegators - a.delegators)[0]
  assert.equal(retiredOrder[0], topRetired.id, 'Retired DReps sorted by power must surface top-delegator retired DReps above 0-delegator rows')
  const list = results(withVotes, 'dreps', {...active, status:'Retired', query:retired.id})
  const power = list.split('class="col-power">')[1].split('</td>')[0]
  assert(power.includes(t('dr.na')) && !power.includes('₳0'))
  assert(drawer(withVotes, retiredKey, 1).includes(t('dr.retiredNote')))
  assert.equal(recordCard(withVotes, withVotes.index.get(retiredKey)).rows[0][1], t('dr.na'))
})

test('DRep PNG data reconciles both stake denominators and all four coverage bands', () => {
  const s = dreps.summary
  for (const [basis, total] of [['named',s.activeNamedStakeAda], ['withdrawalAdjusted',s.withdrawalDenominatorAda]]) {
    const chart = drepChart(dreps, basis, 'power')
    assert.equal(chart.total, total)
    assert.equal(chart.segments.length, 10)
    assert.equal(chart.segments.reduce((sum, v) => sum + v.value, 0), s[basis].top10Ada)
    assert.deepEqual(chart.markers, [50, 67])
    const page = pageCard(withVotes, 'dreps', basis)
    assert.equal(page.value, money(total))
    assert(page.rows.some(([,v]) => v === s[basis].nakamoto50Count + ' / ' + s[basis].supermajority67Count))
  }
  const coverage = drepChart(dreps, 'named', 'coverage')
  assert.equal(coverage.segments.length, 4)
  assert.equal(coverage.segments.reduce((sum, v) => sum + v.value, 0), s.activeNamedStakeAda)
  const card = recordCard(withVotes, withVotes.index.get(drepKey))
  assert.equal(card.value, leader.name)
  assert.equal(card.generatedAt, dreps.generatedAt)
  assert(card.source.includes('data/dreps.json'))
  assert(card.title.includes(statusLabel(leader.status)))
  assert(card.rows[0][1].includes(money(leader.votingPowerAda)))
  assert(card.rows[2][1].includes(leader.votesCast + ' / ' + leader.eligibleActions))
  assert.equal(card.rows[3][1], [leader.yesCount, leader.noCount, leader.abstainCount].join(' / '))
  assert.equal(card.rows[5][1], money(leader.treasury.enactedYesAda))
})

test('DRep profiles link entities, retain verbatim text safely and filter both vote tuple shapes', () => {
  const html = drawer(withVotes, drepKey, 1)
  assert(html.includes('data-png') && html.includes('data-back') && html.includes('data-permalink'))
  for (const id of leader.treasury.entityIds) assert(html.includes('data-inspect="entity:' + id + '"'))
  const profile = {objectives:'<a onclick="bad()">原文', references:[
    {uri:'javascript:alert(1)', label:'unsafe-link'}, {uri:'ipfs://safe', label:'safe-link'}]}
  const index = new Map([[drepKey, {group:'drep', row:{...leader, profile}}]])
  const safe = drawer({...withVotes, index}, drepKey, 1)
  assert(safe.includes(esc(profile.objectives)) && !safe.includes('unsafe-link'))
  assert(safe.includes('https://ipfs.io/ipfs/safe'))
  const r = dreps.dreps.find(r => r.votesWithRationale && r.votesWithRationale < r.votesCast)
  const count = options => (voteRows(withVotes, r, options).match(/class="dr-vote"/g) || []).length
  assert.equal(count({}), r.votes.length)
  assert.equal(count({anchor:'with'}), r.votesWithRationale)
  assert.equal(count({anchor:'without'}), r.votesCast - r.votesWithRationale)
  assert.equal(count({type:'treasury', stance:'Y'}), r.treasury.yesCount)
  assert.equal(count({type:'governance'}), r.votesCast - r.treasury.votesCast)
  const filteredDrawer = drawer(withVotes, 'drep:' + r.id, 1, {type:'treasury', stance:'Y'})
  assert(filteredDrawer.includes(`${t('dr.ledger')} · ${fmt(r.treasury.yesCount)} / ${fmt(r.votesCast)}`))
  const ledger = voteRows(withVotes, leader)
  for (const [idx,,time, url] of leader.votes) {
    const a = dreps.actions[idx]
    assert(ledger.includes(new Date(time * 1000).toISOString().slice(0,10)))
    if (url) assert(ledger.includes(esc(new URL(url.replace('ipfs://','https://ipfs.io/ipfs/')).href)))
    assert(ledger.includes(withVotes.index.has('proposal:' + a.id) ? 'data-inspect="proposal:' + a.id : esc(a.cardanoscanUrl)))
  }
})

test('Treasury proposal drawers link back to the largest DRep voters for every available stage', () => {
  for (const a of dreps.actions.filter(a => a.type === 'TreasuryWithdrawals')) {
    if (!withVotes.index.has('proposal:' + a.id)) continue
    const html = drawer(withVotes, 'proposal:' + a.id, 2)
    assert.equal((html.match(/data-inspect="drep:/g) || []).length, Math.min(12, a.topVotes.length))
    for (const vote of a.topVotes.slice(0,12)) {
      assert(html.includes('data-inspect="drep:' + vote.drepId))
      assert(html.includes(t('dr.' + vote.vote)))
    }
  }
})

test('stake checker handles all Conway states, validation, upstream errors and reset during a lookup', async context => {
  const input = {value:'bad', setAttribute(){}, removeAttribute(){}, focus(){}}
  const output = {textContent:'', innerHTML:''}
  const form = {querySelector: selector => selector === 'input' ? input : output}
  bindAccount({querySelector: () => form}, withVotes)
  const submit = () => form.onsubmit({preventDefault(){}})
  const address = 'stake1' + 'a'.repeat(53)
  let response
  const fetch = context.mock.method(globalThis, 'fetch', async () => response)
  await submit()
  assert.equal(fetch.mock.callCount(), 0)
  assert.equal(output.textContent, t('dr.invalid'))
  input.value = address
  for (const rewardStatus of rewardStates) {
    const active = rewardStatus === 'active_drep'
    const rewardsBlocked = ['retired_drep', 'no_drep_delegated'].includes(rewardStatus)
    response = Response.json({ok:true, rewardStatus, rewardsBlocked, rewardsAvailableAda:1.125, delegatedDrep:active ? leader.id : null})
    await submit()
    assert(output.innerHTML.includes(t('dr.' + rewardStatus)))
    assert(output.innerHTML.includes('₳1.125') && !output.innerHTML.includes(address))
    if (active) assert(output.innerHTML.includes('?inspect=' + drepKey + '#dreps'))
    if (rewardsBlocked) assert(output.innerHTML.includes('class="down"'))
  }
  assert.match(t('dr.no_drep_delegated'), /unassigned or the previous DRep retired.*active DRep, Always Abstain or Always No Confidence/)
  const [url, options] = fetch.mock.calls[0].arguments
  assert.equal(url, '/api/account?address=' + address)
  assert.equal(options.cache, 'no-store')
  assert.equal(options.credentials, 'omit')
  input.value = 'addr1' + 'a'.repeat(80)
  for (const status of [400,502]) {
    response = Response.json({ok:false, error:'upstream'}, {status})
    await submit()
    assert.equal(output.textContent,t('dr.error'))
  }
  output.innerHTML = ''
  response = Response.json({ok:true, rewardStatus:'always_abstain'})
  const pending = submit()
  form.onreset()
  await pending
  assert.equal(output.innerHTML, '')
  assert(fetch.mock.calls.at(-1).arguments[1].signal.aborted)
})
