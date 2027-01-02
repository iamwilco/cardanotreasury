import {drepDetails, drLoading, topVotes} from './dreps.js'
import {sourceText, t} from './i18n.mjs'
import {itemize, roleFor} from './model.mjs'
import {archiveAmount, archiveFlags, archiveNotice, originLabel, profileArchive, programLabel} from './cdh.js'
import {amount, ccVotes, delivery, drepVote, esc, figure, fmt, icon, info, inspect, kindLabel, languageSelect, link, paidLabel, periodLabel, proposalCount, stageLabel, money, pngButton, poa, progress, proofLinks, status, voteNote} from './ui.js'

const item = (name, value) => `<div class="row"><span>${name}</span><div>${value}</div></div>`
const roleLabel = (person, id) => t(roleFor(person, id) === 'Lead / solo' ? 'role.lead' : 'role.co')

function connections(model, ids, type, proposalId) {
  if (!ids.length) return ''
  const title = type === 'entity' ? t('drawer.linkedEntities') : t('drawer.linkedPeople')
  return `<section><h3>${title} <small>${ids.length}</small></h3>${ids.map(id => {
    const record = model[type].get(id)
    const role = type === 'person' && proposalId ? roleLabel(record, proposalId) : ''
    return `<div class="connection">${inspect(type, record)}<small>${role}</small>${icon('next')}</div>`
  }).join('')}</section>`
}

function overviewTotals(profile, groups, person) {
  const count = person ? `<div class="roles">
    <span><b>${profile.soloOrLeadCount}</b> ${t('role.lead')}</span><span><b>${profile.coProposerCount}</b> ${t('role.co')}</span></div>` : ''
  const lines = groups.map(g => {
    const name = t('drawer.group.' + g.key)
    const prefix = (person ? t('drawer.team') + ' · ' : '') + profile.name + ' · ' + name
    return `<div class="group-total">
      <button data-jump="${g.key}">${name} ${icon('next')}</button>
      <div><small>${stageLabel(g.rail)}</small>${amount(prefix + ' · ' + stageLabel(g.rail), g.awarded, g.rail, g.currency)}</div>
      ${g.disbursed == null ? '' : `<div><small>${paidLabel(g.rail)}</small>${amount(prefix + ' · ' + paidLabel(g.rail), g.disbursed, g.rail, g.currency)}</div>`}
    </div>`
  }).join('')
  return `<section class="totals"><h3>${proposalCount(profile.proposalCount)} ${info(person ? 'people' : 'entities')}</h3>${count}${lines}</section>`
}

function attribution(groups, person) {
  const notes = []
  if (person) notes.push(t('drawer.attrPerson'))
  if (groups.some(g => g.rail === 'cip1694')) notes.push(t('drawer.attrCip'))
  if (groups.some(g => g.key === 'shared')) notes.push(t(person ? 'drawer.attrSharedPerson' : 'drawer.attrSharedEntity'))
  if (groups.some(g => g.rail === 'intersect')) notes.push(t('drawer.attrIntersect'))
  return notes.length ? `<p class="attribution">${notes.join(' ')}</p>` : ''
}

function ledgerGroup(g, person) {
  const cells = (a, b) => `<div class="pair"><span data-label="${stageLabel(g.rail)}">${a}</span>${b == null ? '' : `<span data-label="${paidLabel(g.rail)}">${b}</span>`}</div>`
  const values = p => cells(money(p.awarded, p.currency), p.disbursed == null ? null : money(p.disbursed, p.currency))
  return `<section class="itemized" data-ledger="${g.key}">
    <h3>${t('drawer.ledger.' + g.key)} <small>${g.items.length}</small>${info(g.rail)}</h3>
    <div class="line headings"><span>${t('col.proposal')}</span>${cells(stageLabel(g.rail), paidLabel(g.rail))}</div>
    ${g.items.map(p => {
      const role = person ? roleLabel(person, p.id) : p.entityIds.length > 1 ? t('role.shared') : ''
      const meta = [p.rail === 'intersect' ? p.id.split(':')[1] : periodLabel(p.period), role].filter(Boolean).join(' · ')
      const date = p.date ? ` · <time datetime="${esc(p.date)}">${esc(p.date)}</time>` : ''
      return `<div class="line entry">
        <div>${inspect('proposal', p)}<small>${esc(meta)}${date} · ${status(p)}</small>${proofLinks(p)}</div>
        ${values(p)}
      </div>`
    }).join('')}
    <div class="line subtotal"><strong>${t('drawer.subtotal')}</strong>${values(g)}</div>
  </section>`
}

function trackRecord(profile) {
  const m = profile.catalyst || profile
  const count = (key, value) => item(t(key), figure(profile.name + ' · Catalyst · ' + t(key), fmt(value), 'delivery'))
  return `<section class="delivery"><h3>${t('delivery.title')} ${info('delivery')}</h3>
    ${item(t('delivery.completionRate'), delivery(profile))}
    ${count('delivery.active', m.activeCount)}
    ${count('delivery.stalledOfWhich', m.stalledCount)}
    ${count('delivery.closeoutReports', m.closeoutReportCount)}
  </section>`
}

function profileDetails(model, profile, person) {
  const groups = itemize(model, profile)
  const markets = !person && profile.cardanodefiSlug ?
    link('https://www.cardanodefi.io/?inspect=' + encodeURIComponent(profile.cardanodefiSlug), t('proof.inspectDeFi')) : ''
  const links = person ? '' : `<div class="links">${link(profile.website, t('proof.website'))}${link(profile.evidenceUrl, t('proof.mappingEvidence'))}${markets}</div>`
  const jump = profile.cdh?.count ? `<button class="archive-jump" aria-controls="profile-archive">
    ${t('cdh.section')} · ${profile.cdh.count} ↓</button>` : ''
  return links + jump + attribution(groups, person) + overviewTotals(profile, groups, person) + trackRecord(profile) +
    groups.map(g => ledgerGroup(g, person && profile)).join('') +
    profileArchive(model, profile) +
    (person ? connections(model, profile.entityIds, 'entity') : connections(model, profile.peopleIds, 'person'))
}

function balances(recipient, caveat) {
  if (!(recipient?.totalObservedStablesUsd > 0)) return ''
  const tokens = Object.keys(recipient.stableBalances).sort().map(symbol =>
    `<b>${fmt(recipient.stableBalances[symbol], 2)} ${esc(symbol)}</b>`)
  return `<div class="stables">
    <strong>${t('health.stables')}</strong>
    ${tokens.join(' · ')}
    <p>${esc(sourceText('health.', caveat))}</p>
  </div>`
}

function address(label, code, value = '', recipient, caveat) {
  if (!code) return ''
  return `<div class="address"><div>${label}<b>${value}</b></div>
    ${recipient?.label ? `<strong>${esc(recipient.label)}</strong>` : ''}
    <button data-address="${esc(code)}" title="${t('action.findAddress')}">${esc(code)} ${icon('search')}</button>
    ${link(recipient?.dreptalkUrl, t('proof.viewDrepTalk'))}
    ${balances(recipient, caveat)}</div>`
}

function sourced(p, label, value) {
  return value === '—' ? value : figure(p.title + ' · ' + label, value, p.sourceUrl)
}

function actionInfo(model, p) {
  const action = model.actions.get(p.id)
  const {stablesCaveat} = model.treasury.cip1694.recipientSummary
  if (p.stage) {
    const drep = t(p.stage === 'expired' ? 'drawer.finalDrepYes' : 'col.drepYes')
    const cc = t(p.stage === 'expired' ? 'drawer.finalCcYesNo' : 'col.ccYesNo')
    return (p.expirationEpoch ? item(t('drawer.expires'), t('site.epochLabel', {epoch: p.expirationEpoch})) : '') +
      item(drep, sourced(p, drep, drepVote(p)) + voteNote(p)) +
      item(cc, sourced(p, cc, ccVotes(p))) +
      (p.authors.length ? item(t('drawer.authors'), esc(p.authors.join(', '))) : '') +
      address(t('drawer.requestedRecipient'), p.recipientStake, '', model.recipients.get(p.recipientStake), stablesCaveat)
  }
  return item(t('drawer.enacted'), esc(action.date)) +
    (p.administeredByIntersect ? item(t('drawer.administrator'), 'Intersect') : '') +
    action.recipients.map(r => address(t('drawer.recipientStake'), r.stakeAddress, money(r.ada), model.recipients.get(r.stakeAddress), stablesCaveat)).join('')
}

function contractInfo(c) {
  return item(t('drawer.projectCode'), esc(c.projectCode)) + item(t('col.cancelled'), money(c.cancelledAda)) +
    item(t('col.remaining'), money(c.remainingAda)) + progress(c.totalAda, c.disbursedAda, c.cancelledAda) +
    item(t('drawer.milestonesWithdrawn'), c.milestonesWithdrawn + ' / ' + c.milestonesTotal) +
    item(t('drawer.cancelledMilestones'), c.milestonesCancelled) + item(t('drawer.pendingMilestones'), c.milestonesPending) +
    (c.lastWithdrawnDate ? item(t('drawer.lastWithdrawal'), esc(c.lastWithdrawnDate)) : '') +
    address(t('drawer.vendorAddress'), c.vendorAddress)
}

function catalystInfo(p) {
  return item(t('drawer.challenge'), esc(p.challenge)) + item(t('drawer.projectId'), esc(p.id.slice(4))) +
    (p.date ? item(t('drawer.startDate'), esc(p.date)) : '') +
    item(t('col.poaMilestones') + ' ' + info('poa'), sourced(p, t('col.poaMilestones'), poa(p))) +
    item(t('col.lastActivity'), sourced(p, t('col.lastActivity'), p.lastActivityDate || '—'))
}

function proposalDetails(model, p) {
  const requested = p.stage != null
  const note = t(requested ? 'drawer.noteRequested' : {
    cip1694: 'drawer.noteCip', intersect: 'drawer.noteIntersect', catalyst: 'drawer.noteCatalyst'
  }[p.rail])
  const label = requested ? t('col.requested') : stageLabel(p.rail)
  const value = requested ? p.ada : p.awarded
  const detail = p.rail === 'cip1694' ? actionInfo(model, p) :
    p.rail === 'intersect' ? contractInfo(model.contracts.get(p.id)) : catalystInfo(p)
  const team = p.peopleIds.length > 1 ? `<p>${t('drawer.noteTeam')}</p>` : ''
  return `${proofLinks(p)}<p>${note}</p>
    <section>
      <h3>${esc(periodLabel(p.period))} ${info(requested ? 'votes' : p.rail)}</h3>
      ${item(t('col.status'), status(model.contracts.get(p.id) || p))}
      ${item(label, value == null ? t('drawer.noAdaRequest') : amount(p.title + ' · ' + label, value, p.sourceUrl, p.currency))}
      ${p.disbursed == null ? '' : item(paidLabel(p.rail), amount(p.title + ' · ' + paidLabel(p.rail), p.disbursed, p.sourceUrl, p.currency))}
      ${detail}
    </section>
    ${p.rail === 'cip1694' ? topVotes(model, p.id) : ''}
    ${connections(model, p.entityIds, 'entity', p.id)}
    ${team}${connections(model, p.peopleIds, 'person', p.id)}`
}

function archiveDetails(model, r) {
  return `<div class="proof">${link(r.sourceUrl, t('col.source'))}
      ${r.archivePageUrl !== r.sourceUrl ? link(r.archivePageUrl, t('nav.cdh')) : ''}</div>
    <p>${t('cdh.boundary')}</p>
    ${archiveNotice(r.disclaimer)}
    <section>
      ${item(t('cdh.grantee'), esc(r.grantee))}
      ${item(t('cdh.program'), esc(programLabel(r.program)))}
      ${item(t('cdh.origin'), esc(originLabel(r)) + archiveFlags(r))}
      ${item(t('cdh.category'), esc(r.category))}
      ${item(t('cdh.amount'), r.amount == null ? t('cdh.amountUnknown') : archiveAmount(r))}
      ${item(t('col.status'), status(r))}
      ${r.milestonesTotal == null ? '' : item(t('proof.milestones'), poa(r))}
      ${item(t('col.date'), esc(r.date))}
    </section>
    ${connections(model, r.entityIds, 'entity')}
    ${connections(model, r.peopleIds, 'person')}`
}

export function drawer(model, key, depth, filters) {
  const hit = model.index.get(key)
  const back = depth > 1 || key.startsWith('drep:') ? `<button data-back aria-label="${t('action.backPrevious')}">${icon('back')}</button>` : ''
  const actions = `<div class="drawer-tools">${back}${languageSelect()}
    <button data-permalink>${icon('chain')} ${t('action.copyLink')}</button>${hit ? pngButton() : ''}
    <button data-dismiss aria-label="${t('action.closeInspection')}" autofocus>${icon('close')}</button></div>`
  if (!model.drepData && key.startsWith('drep:')) return actions + `<h2 id="entity-name">${t('nav.dreps')}</h2>${drLoading(model)}`
  if (!hit) return actions + `<h2 id="entity-name">${t('drawer.unavailableTitle')}</h2><p>${t('drawer.unavailableBody')}</p>`
  const {row: r, title, group} = hit
  if (group === 'drep') return actions + drepDetails(model, r, filters)
  if (group === 'cdh') return `${actions}<div class="entity-body">
    <small>${t('cdh.section')}</small><h2 id="entity-name">${esc(title)}</h2>
    ${archiveDetails(model, r)}</div>`
  const person = group === 'person'
  const kind = r.rail ? t('rail.' + r.rail) : kindLabel(r.kind) || [kindLabel(r.source), r.username && '@' + r.username].filter(Boolean).join(' · ')
  return `${actions}<div class="entity-body"><small>${esc(kind)}</small>
    <h2 id="entity-name">${esc(title)}</h2>
    ${r.rail ? proposalDetails(model, r) : profileDetails(model, r, person)}
  </div>`
}
