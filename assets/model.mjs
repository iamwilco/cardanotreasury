export const completionFilter = 'Counted complete'
export const railNames = {cip1694: 'CIP-1694', intersect: 'Intersect Contracts', catalyst: 'Catalyst'}
export const searchGroups = {
  entity: 'Entities', person: 'People', cip1694: 'CIP-1694 Actions',
  intersect: 'Intersect Contracts', catalyst: 'Catalyst Proposals'
}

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
  const contracts = byId(treasury.intersect.contracts)
  const actions = byId(treasury.cip1694.enacted)

  // Search also covers pending withdrawals. Keep them out of every funded count and sum.
  const pending = treasury.cip1694.active
    .filter(a => a.type === 'TreasuryWithdrawals' && !proposal.has(a.id))
    .map(a => ({
      ...a, rail: 'cip1694', period: 'Epoch ' + a.proposedEpoch, status: 'Proposed',
      sourceUrl: a.cardanoscanUrl, reportUrl: a.metaUrl, entityIds: [], peopleIds: []
    }))
  for (const row of pending) proposal.set(row.id, row)

  const index = new Map()
  function add(type, row, extra) {
    const key = type + ':' + row.id
    const title = row.name || row.title
    const fields = [row.id, title, ...extra].filter(Boolean)
    index.set(key, {
      key, row, title, group: row.rail || type, text: normalize(fields.join(' ')),
      titleKey: normalize(title), idKey: normalize(row.id)
    })
  }
  for (const e of entities) add('entity', e, [e.kind, e.website])
  for (const p of people) add('person', p, [p.username && '@' + p.username, p.source])
  for (const p of [...proposals, ...pending]) {
    const action = actions.get(p.id)
    const contract = contracts.get(p.id)
    add('proposal', p, [
      p.period, railNames[p.rail], p.challenge, p.recipientStake, p.vendorAddress, action?.rawTitle,
      contract?.projectCode, contract?.vendorName, contract?.instanceId,
      ...(action?.recipients.map(r => r.stakeAddress) ?? []),
      ...(action?.authors ?? p.authors ?? []),
      ...p.entityIds.map(id => entity.get(id).name),
      ...p.peopleIds.flatMap(id => [person.get(id).name, person.get(id).username])
    ])
  }
  return {treasury, directory, entity, person, proposal, contracts, actions, index, pending}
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
