// Run with node --test scripts/test-frontend.mjs against any published snapshot.
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import test from 'node:test'
import {buildLedger, itemize, quarter, roleFor, search} from '../assets/model.mjs'

const read = async file => JSON.parse(await readFile(new URL('../data/' + file + '.json', import.meta.url)))
const treasury = await read('treasury')
const directory = await read('directory')
const model = buildLedger(treasury, directory)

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
