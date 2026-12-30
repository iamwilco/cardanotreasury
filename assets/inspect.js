import {itemize, railNames, roleFor} from './model.mjs'
import {amount, ccVotes, delivery, drepVote, esc, figure, fmt, icon, info, inspect, link, money, pngButton, poa, progress, proofLinks, status, voteNote} from './ui.js'

const item = (name, value) => `<div class="row"><span>${name}</span><div>${value}</div></div>`
const groupLabels = {
  direct: 'Direct CIP-1694', shared: 'Shared CIP-1694', intersect: 'Intersect contracts',
  ada: 'Catalyst ADA', usd: 'Catalyst USD'
}
const stages = {cip1694: 'Authorized', intersect: 'Contracted', catalyst: 'Awarded'}
const payments = {intersect: 'Disbursed', catalyst: 'Distributed'}

function connections(model, ids, type, proposalId) {
  if (!ids.length) return ''
  const title = type === 'entity' ? 'Linked entities' : 'Linked people'
  return `<section><h3>${title} <small>${ids.length}</small></h3>${ids.map(id => {
    const record = model[type].get(id)
    const role = type === 'person' && proposalId ? roleFor(record, proposalId) : ''
    return `<div class="connection">${inspect(type, record)}<small>${role}</small>${icon('next')}</div>`
  }).join('')}</section>`
}

function overviewTotals(profile, groups, person) {
  const count = person ? `<div class="roles">
    <span><b>${profile.soloOrLeadCount}</b> Lead / solo</span><span><b>${profile.coProposerCount}</b> Co-proposer</span></div>` : ''
  const lines = groups.map(g => {
    const name = groupLabels[g.key]
    const prefix = (person ? 'Team projects · ' : '') + profile.name + ' · ' + name
    return `<div class="group-total">
      <button data-jump="${g.key}">${name} ${icon('next')}</button>
      <div><small>${stages[g.rail]}</small>${amount(prefix + ' · ' + stages[g.rail], g.awarded, g.rail, g.currency)}</div>
      ${g.disbursed == null ? '' : `<div><small>${payments[g.rail]}</small>${amount(prefix + ' · ' + payments[g.rail], g.disbursed, g.rail, g.currency)}</div>`}
    </div>`
  }).join('')
  return `<section class="totals"><h3>${fmt(profile.proposalCount)} ${profile.proposalCount === 1 ? 'proposal' : 'proposals'} ${info(person ? 'people' : 'entities')}</h3>${count}${lines}</section>`
}

function attribution(groups, person) {
  const notes = []
  if (person) notes.push('Amounts cover whole projects. The first listed author is lead or solo. No personal payment or co-proposer share can be inferred.')
  if (groups.some(g => g.rail === 'cip1694')) notes.push('Enactment authorizes a withdrawal. Final spending requires separate evidence.')
  if (groups.some(g => g.key === 'shared')) notes.push('Shared actions show the full authorization for each ' + (person ? 'author.' : 'mapped entity.'))
  if (groups.some(g => g.rail === 'intersect')) notes.push('CIP-1694 withdrawals fund Intersect contracts. Keep these totals separate.')
  return notes.length ? `<p class="attribution">${notes.join(' ')}</p>` : ''
}

function ledgerGroup(g, person) {
  const cells = (a, b) => `<div class="pair"><span>${a}</span>${b == null ? '' : `<span>${b}</span>`}</div>`
  const values = p => cells(money(p.awarded, p.currency), p.disbursed == null ? null : money(p.disbursed, p.currency))
  return `<section class="itemized" data-ledger="${g.key}">
    <h3>${g.title} <small>${g.items.length}</small>${info(g.rail)}</h3>
    <div class="line headings"><span>Proposal</span>${cells(stages[g.rail], payments[g.rail])}</div>
    ${g.items.map(p => {
      const role = person ? roleFor(person, p.id) : p.entityIds.length > 1 ? 'Shared' : ''
      const meta = [p.rail === 'intersect' ? p.id.split(':')[1] : p.period, role].filter(Boolean).join(' · ')
      return `<div class="line entry">
        <div>${inspect('proposal', p)}<small>${esc(meta)} · ${status(p)}</small>${proofLinks(p)}</div>
        ${values(p)}
      </div>`
    }).join('')}
    <div class="line subtotal"><strong>Subtotal</strong>${values(g)}</div>
  </section>`
}

function trackRecord(profile) {
  const m = profile.catalyst || profile
  const count = (name, value) => figure(profile.name + ' · Catalyst ' + name, fmt(value), 'delivery')
  return `<section class="delivery"><h3>Catalyst delivery ${info('delivery')}</h3>
    ${item('Completion rate', delivery(profile))}
    ${item('Active', count('active', m.activeCount))}
    ${item('Of which stalled (≥6m)', count('stalled', m.stalledCount))}
    ${item('Close-out reports', count('close-out reports', m.closeoutReportCount))}
  </section>`
}

function profileDetails(model, profile, person) {
  const groups = itemize(model, profile)
  const markets = !person && profile.cardanodefiSlug ?
    link('https://www.cardanodefi.io/?inspect=' + encodeURIComponent(profile.cardanodefiSlug), 'Inspect live TVL & markets on cardanodefi.io') : ''
  const links = person ? '' : `<div class="links">${link(profile.website, 'Website')}${link(profile.evidenceUrl, 'Mapping evidence')}${markets}</div>`
  return links + attribution(groups, person) + overviewTotals(profile, groups, person) + trackRecord(profile) +
    groups.map(g => ledgerGroup(g, person && profile)).join('') +
    (person ? connections(model, profile.entityIds, 'entity') : connections(model, profile.peopleIds, 'person'))
}

function address(label, code, value = '', recipient) {
  if (!code) return ''
  return `<div class="address"><div>${label}<b>${value}</b></div>
    ${recipient?.label ? `<strong>${esc(recipient.label)}</strong>` : ''}
    <button data-address="${esc(code)}" title="Find proposals for this address">${esc(code)} ${icon('search')}</button>
    ${link(recipient?.dreptalkUrl, 'View on DRepTalk')}</div>`
}

function sourced(p, label, value) {
  return value === '—' ? value : figure(p.title + ' · ' + label, value, p.sourceUrl)
}

function actionInfo(model, p) {
  const action = model.actions.get(p.id)
  if (p.stage) {
    const final = p.stage === 'expired' ? 'Final ' : ''
    return (p.expirationEpoch ? item('Expires', 'Epoch ' + p.expirationEpoch) : '') +
      item(final + 'DRep Yes', sourced(p, final + 'DRep Yes', drepVote(p)) + voteNote(p)) +
      item(final + 'CC Yes / No', sourced(p, final + 'CC Yes / No', ccVotes(p))) +
      (p.authors.length ? item('Authors', esc(p.authors.join(', '))) : '') +
      address('Requested recipient', p.recipientStake, '', model.recipients.get(p.recipientStake))
  }
  return item('Enacted', esc(action.date)) +
    (p.administeredByIntersect ? item('Administrator', 'Intersect') : '') +
    action.recipients.map(r => address('Recipient stake address', r.stakeAddress, money(r.ada), model.recipients.get(r.stakeAddress))).join('')
}

function contractInfo(c) {
  return item('Project code', esc(c.projectCode)) + item('Cancelled', money(c.cancelledAda)) +
    item('Remaining', money(c.remainingAda)) + progress(c.totalAda, c.disbursedAda, c.cancelledAda) +
    item('Milestones withdrawn', c.milestonesWithdrawn + ' / ' + c.milestonesTotal) +
    item('Cancelled milestones', c.milestonesCancelled) + item('Pending milestones', c.milestonesPending) +
    (c.lastWithdrawnDate ? item('Last withdrawal', esc(c.lastWithdrawnDate)) : '') +
    address('Vendor address', c.vendorAddress)
}

function catalystInfo(p) {
  return item('Challenge', esc(p.challenge)) + item('Project ID', esc(p.id.slice(4))) +
    (p.date ? item('Start date', esc(p.date)) : '') +
    item('PoA milestones ' + info('poa'), sourced(p, 'PoA milestones', poa(p))) +
    item('Last activity', sourced(p, 'Last activity', p.lastActivityDate || '—'))
}

function proposalDetails(model, p) {
  const requested = p.stage != null
  const note = {
    cip1694: requested ? 'This action is excluded from enacted withdrawals and all funding totals.' :
      'Enactment authorizes a withdrawal. The amount does not prove final spending.',
    intersect: 'CIP-1694 withdrawals fund this contract. Counting both stages would count the same money twice.',
    catalyst: 'Figures cover the whole project. The milestone tracker records how much has been distributed to date.'
  }[p.rail]
  const label = requested ? 'Requested' : stages[p.rail]
  const value = requested ? p.ada : p.awarded
  const detail = p.rail === 'cip1694' ? actionInfo(model, p) :
    p.rail === 'intersect' ? contractInfo(model.contracts.get(p.id)) : catalystInfo(p)
  const team = p.peopleIds.length > 1 ? '<p>Roles follow source order. Team amounts do not establish individual payments.</p>' : ''
  return `${proofLinks(p)}<p>${note}</p>
    <section>
      <h3>${esc(p.period)} ${info(requested ? 'votes' : p.rail)}</h3>
      ${item('Status', status(p))}
      ${item(label, value == null ? 'No ADA request' : amount(p.title + ' · ' + label, value, p.sourceUrl, p.currency))}
      ${p.disbursed == null ? '' : item(payments[p.rail], amount(p.title + ' · ' + payments[p.rail], p.disbursed, p.sourceUrl, p.currency))}
      ${detail}
    </section>
    ${connections(model, p.entityIds, 'entity', p.id)}
    ${team}${connections(model, p.peopleIds, 'person', p.id)}`
}

export function drawer(model, key, depth) {
  const hit = model.index.get(key)
  const back = depth > 1 ? `<button data-back aria-label="Back to previous record">${icon('back')}</button>` : ''
  const actions = `<div class="drawer-tools">${back}
    <button data-permalink>${icon('chain')} Copy link</button>${pngButton}
    <button data-dismiss aria-label="Close inspection" autofocus>${icon('close')}</button></div>`
  if (!hit) return actions + '<h2 id="entity-name">Record unavailable</h2><p>This ID is absent from the current snapshot.</p>'
  const {row: r, title, group} = hit
  const person = group === 'person'
  const kind = r.kind || railNames[r.rail] || [r.source, r.username && '@' + r.username].filter(Boolean).join(' · ')
  return `${actions}<div class="entity-body"><small>${esc(kind)}</small>
    <h2 id="entity-name">${esc(title)}</h2>
    ${r.rail ? proposalDetails(model, r) : profileDetails(model, r, person)}
  </div>`
}
