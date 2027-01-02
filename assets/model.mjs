export const catalystFilters = {funds: 'Funds', all: 'All projects', completed: 'Completed',
  active: 'Active', stalled: 'Stalled (≥6m)', cancelled: 'Cancelled'}

export const contractFilters = {
  idle90: 'idle90To179Count', idle180: 'idle180PlusCount', pending0: 'pendingZeroCount', cancelled: 'cancelledContractsCount'
}

export function contractMatches(c, filter) {
  if (filter === 'cancelled') return c.cancelledAda > 0
  return filter === 'all' || c.stalledTier === filter
}

export function catalystMatches(p, filter) {
  if (p.rail !== 'catalyst') return false
  if (filter === 'completed') return p.completed
  if (filter === 'cancelled') return p.cancelled
  if (filter === 'active') return !p.completed && !p.cancelled
  if (filter === 'stalled') return p.stalledMonths >= 6
  return filter === 'all'
}

export async function loadChangelog(request = fetch) {
  const response = await request('./config/changelog.json')
  if (!response.ok) throw Error('Changelog unavailable')
  const {entries} = await response.json()
  if (!Array.isArray(entries) || !entries.length || !entries.every(entry =>
    ['date', 'version', 'category', 'title', 'details'].every(key => typeof entry[key] === 'string' && entry[key].trim())
  )) throw Error('Invalid changelog')
  return entries
}

export const railNames = {cip1694: 'CIP-1694', intersect: 'Intersect Contracts', catalyst: 'Catalyst'}
export const searchGroups = {
  entity: 'Entities', person: 'People', drep: 'DReps', cip1694: 'CIP-1694 Actions',
  intersect: 'Intersect Contracts', catalyst: 'Catalyst Proposals', cdh: 'CDH / Intersect Archive'
}

// Archive IDs already carry their namespace. They never enter the proposal map.
export const recordKey = (type, row) => type === 'cdh' ? row.id : type + ':' + row.id
export const archiveCurrencies = ['ADA', 'USD', 'EUR', 'GBP']

export function normalize(value) {
  return value.normalize('NFKD').replace(/\p{Mark}/gu, '').toLowerCase().trim()
}

export function quarter(date) {
  return 'Q' + Math.ceil(Number(date.slice(5, 7)) / 3) + ' ' + date.slice(0, 4)
}

const byId = rows => new Map(rows.map(row => [row.id, row]))

export function buildLedger(treasury, directory) {
  if (treasury.generatedAt !== directory.generatedAt) throw Error('The snapshot files have different dates.')
  const {entities, people, proposals} = directory
  const entity = byId(entities)
  const person = byId(people)
  const proposal = byId(proposals)
  const cdh = byId(treasury.cdh.records)
  const contracts = byId(treasury.intersect.contracts)
  const actions = byId(treasury.cip1694.enacted)
  const recipients = new Map(treasury.cip1694.recipients.map(r => [r.stakeAddress, r]))

  // Only the search index and governance tabs include actions outside the funded ledger.
  const governance = (rows, stage) => rows.filter(a => !proposal.has(a.id)).map(a => ({
    ...a, stage, rail: 'cip1694', period: a.date || 'Epoch ' + a.proposedEpoch, status: a.outcome || 'Active',
    sourceUrl: a.cardanoscanUrl, reportUrl: a.metaUrl, entityIds: [], peopleIds: []
  }))
  const pending = governance(treasury.cip1694.active, 'active')
  const expired = governance(treasury.cip1694.rejectedOrExpired, 'expired')

  const index = new Map()
  function add(type, row, extra) {
    const key = recordKey(type, row)
    const title = row.name || row.title
    const fields = [row.id, title, ...extra].filter(Boolean)
    index.set(key, {
      key, row, title, group: row.rail || type, text: normalize(fields.join(' ')),
      titleKey: normalize(title), idKey: normalize(row.id)
    })
  }
  for (const e of entities) add('entity', e, [e.kind, e.website])
  for (const p of people) add('person', p, [p.username && '@' + p.username, p.source])
  for (const record of cdh.values()) {
    add('cdh', record, [
      record.grantee, record.program, record.category, record.fundingOrigin, record.status, record.currency,
      ...record.entityIds.map(id => entity.get(id).name),
      ...record.peopleIds.map(id => person.get(id).name)
    ])
  }
  for (const p of [...proposals, ...pending, ...expired]) {
    const action = actions.get(p.id)
    const contract = contracts.get(p.id)
    const stakes = action ? action.recipients.map(r => r.stakeAddress) : [p.recipientStake]
    add('proposal', p, [
      p.period, p.status, railNames[p.rail], p.challenge, p.vendorAddress, action?.rawTitle || p.rawTitle,
      contract?.projectCode, contract?.vendorName, contract?.instanceId,
      ...stakes.flatMap(stake => [stake, recipients.get(stake)?.label]),
      ...(action?.authors ?? p.authors ?? []),
      ...p.entityIds.map(id => entity.get(id).name),
      ...p.peopleIds.flatMap(id => [person.get(id).name, person.get(id).username])
    ])
  }
  const reports = new Map()
  for (const p of proposals) {
    if (p.hasCloseoutReport) reports.set(p.period, (reports.get(p.period) || 0) + 1)
  }
  const funds = treasury.catalyst.funds.map(f => ({
    ...f, closeoutReportCount: f.closeoutReportCount ?? reports.get(f.title) ?? 0
  }))
  return {treasury, directory, entity, person, proposal, cdh, contracts, actions, recipients, index, pending, expired, funds}
}

export const shortDrep = id => id.slice(0, 10) + '…' + id.slice(-6)
export const drepName = row => row.name || shortDrep(row.id)

// Keep votes separate from funded records, even when they reference the same action.
export function indexDreps(model, data) {
  const drep = byId(data.dreps)
  const voteActions = byId(data.actions)
  const hits = data.dreps.map(row => {
    const key = recordKey('drep', row)
    const title = drepName(row)
    return [key, {key, row, title, group: 'drep', text: normalize(title + ' ' + row.id),
      titleKey: normalize(title), idKey: normalize(row.id)}]
  })
  for (const [key, hit] of hits) model.index.set(key, hit)
  Object.assign(model, {drepData: data, drep, voteActions})
}

export function drepLoader(model, read) {
  let loading
  return () => {
    if (!loading) {
      model.drepError = false
      loading = read('dreps').then(data => indexDreps(model, data)).catch(() => {
        model.drepError = true
        loading = null
      })
    }
    return loading
  }
}

// Public lookup links use the view to identify the record type. Drawer permalinks include it in the key.
export function inspectionKey(index, view, id) {
  if (!id || index.has(id) || id.startsWith('drep:')) return id
  const type = {entities: 'entity', people: 'person', proposals: 'proposal', dreps: 'drep'}[view]
  return type ? type + ':' + id : id
}

export function matches(text, words) {
  return words.every(word => text.includes(word))
}

export function search(index, input) {
  const query = normalize(input)
  const words = query.split(/\s+/)
  const results = Object.fromEntries(Object.keys(searchGroups).map(group => [group, []]))
  for (const hit of index.values()) {
    if (!matches(hit.text, words)) continue
    const group = results[hit.group]
    if (!query && group.length >= 2) continue
    group.push(hit)
  }
  const rank = hit => {
    if (hit.titleKey === query || hit.idKey === query) return 0
    if (hit.titleKey.startsWith(query)) return 1
    return hit.titleKey.includes(query) ? 2 : 3
  }
  if (query) for (const group of Object.values(results)) group.sort((a, b) => rank(a) - rank(b))
  return results
}

export const roleFor = (person, id) => person.soloOrLeadIds.includes(id) ? 'Lead / solo' : 'Co-proposer'

// Match the builder's entity attribution. A sole mapped entity can still have
// multiple authors. On a person record, authorship determines the grouping.
export function itemize(model, profile) {
  const person = !!profile.soloOrLeadIds
  const groups = {
    direct: {title: 'CIP-1694 Direct', rail: 'cip1694'},
    shared: {title: 'CIP-1694 Shared / Co-authored', rail: 'cip1694'},
    intersect: {title: 'Intersect On-Chain Vendor Contracts', rail: 'intersect'},
    ada: {title: 'Project Catalyst ADA', rail: 'catalyst'},
    usd: {title: 'Project Catalyst USD', rail: 'catalyst'}
  }
  for (const group of Object.values(groups)) group.items = []
  for (const id of profile.proposalIds) {
    const p = model.proposal.get(id)
    let key = p.rail
    if (key === 'cip1694') {
      const shared = person ? model.actions.get(id).authors.length > 1 : profile.sharedProposalIds.includes(id)
      key = shared ? 'shared' : 'direct'
    } else if (key === 'catalyst') key = p.currency.toLowerCase()
    groups[key].items.push(p)
  }
  return Object.entries(groups).filter(([, g]) => g.items.length).map(([key, group]) => ({
    ...group, key, currency: group.items[0].currency,
    awarded: group.items.reduce((n, p) => n + p.awarded, 0),
    disbursed: group.rail === 'cip1694' ? null : group.items.reduce((n, p) => n + p.disbursed, 0)
  }))
}
