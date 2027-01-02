import {sourceText, t} from './i18n.mjs'
import {contractFilters} from './model.mjs'
import {esc, figure, fmt, icon, link, money} from './ui.js'

// These are overlapping scenarios. The contract estimate uses the weighted
// enactment price as a proxy, not the terms of any individual contract.
export function hedgeImpact(p, percent) {
  const difference = (auth, spot) => auth == null || spot == null ? null : Math.round(percent / 100 * (auth - spot))
  const preservedUsd = difference(p.contractsUnspentAtAuthAvgUsd, p.contractsUnspentAtSpotUsd)
  return {
    preservedUsd,
    preservedAda: preservedUsd != null && p.adaPriceUsd > 0 ? Math.round(preservedUsd / p.adaPriceUsd) : null,
    preservedEnactedUsd: difference(p.enactedUsdAtAuth, p.enactedUsdAtSpot)
  }
}

const row = (label, value) => `<div class="row"><span>${label}</span><div>${value}</div></div>`
const usd = n => (n < 0 ? '−' : '') + money(Math.abs(n), 'USD')
const metric = (label, n, format = usd) => n == null ? '—' : figure(label, format(n), 'health')

function exposure(scope, ada, auth, spot, delta, pct) {
  const title = t('health.' + scope)
  const line = (key, n, extra = '') => row(t(key), metric(title + ' · ' + t(key), n) + extra)
  return `<div>
    <h3>${title} ${metric(title, ada, money)}</h3>
    ${line('health.auth', auth)}
    ${line('health.spot', spot)}
    ${line('health.delta', delta, pct == null ? '' : ' · ' + metric(title + ' · Δ', pct, n => fmt(n, 1) + '%'))}
  </div>`
}

const scenario = percent => t('health.scenario', {pct: percent + '%'})

function impact(p, percent) {
  const {preservedUsd, preservedAda, preservedEnactedUsd} = hedgeImpact(p, percent)
  const result = (key, n, format) => metric(scenario(percent) + ' · ' + t(key), n, format)
  return `<div>${t('health.contractSaved')}
      <div>${result('health.contractSaved', preservedUsd)}</div>
      <small>${t('health.return', {amount: result('health.equivalent', preservedAda, money)})}</small>
    </div>
    <div>${t('health.enactedSaved')}
      <div>${result('health.enactedSaved', preservedEnactedUsd)}</div>
    </div>`
}

export function updateHedge(input, p) {
  const percent = input.valueAsNumber
  const root = input.closest('.hedge')
  input.setAttribute('aria-valuetext', percent + '%')
  root.querySelector('label').textContent = scenario(percent)
  root.querySelector('.impact').innerHTML = impact(p, percent)
}

function purchasingPower(p, percent) {
  const price = (key, value) => value == null ? '—' :
    figure('ADA · ' + t(key), '$' + value, 'health', '$' + fmt(value, 4))
  return `<p class="rates"><span>ADA · ${t('health.average')} ${price('health.average', p.weightedAvgAuthPriceUsd)}</span>
    <span>${t('health.spot')} ${price('health.spot', p.adaPriceUsd)}</span></p>
    <div class="health-columns exposure">
      ${exposure('contracts', p.contractsUnspentAndCancelledAda, p.contractsUnspentAtAuthAvgUsd,
        p.contractsUnspentAtSpotUsd, p.contractsUnspentDeltaUsd)}
      ${exposure('enacted', p.enactedAda, p.enactedUsdAtAuth, p.enactedUsdAtSpot, p.enactedDeltaUsd, p.enactedDeltaPct)}
    </div>
    <div class="hedge">
      <label for="hedge">${scenario(percent)}</label>
      <div class="scale"><span>0%</span>
        <input id="hedge" type="range" min="0" max="100" step="5" value="${percent}"
          aria-label="${esc(t('health.hedge'))}" aria-valuetext="${percent}%" aria-describedby="hedge-method">
        <span>100%</span>
      </div>
      <div class="health-columns impact" aria-live="polite" aria-atomic="true">${impact(p, percent)}</div>
      <p id="hedge-method">${t('health.assumption')} ${esc(sourceText('health.', p.methodology))}</p>
    </div>`
}

function activity(c, cat) {
  const amounts = {idle90: c.idle90To179RemainingAda, idle180: c.idle180PlusRemainingAda,
    pending0: c.pendingZeroAda, cancelled: c.cancelledAda}
  function filter(view, group, label, count, ada) {
    const value = ada == null ? '' : metric(label, ada, money)
    return `<div class="row"><a href="?group=${group}#${view}">${label} <b>${fmt(count)}</b> ${icon('arrow')}</a>${value}</div>`
  }
  return `<div class="activity">
    <h3>${t('health.activity')}</h3>
    <p>${t('health.idleNote')}</p>
    ${Object.entries(contractFilters).map(([key, field]) =>
      filter('contracts', key, t('contract.' + key), c[field], amounts[key])).join('')}
    ${filter('catalyst', 'stalled', 'Catalyst · ' + t('filter.stalled'), cat.stalledCount)}
    ${filter('catalyst', 'cancelled', 'Catalyst · ' + t('filter.cancelled'), cat.cancelledCount)}
  </div>`
}

function governance(g) {
  const epoch = t('site.epochLabel', {epoch: g.epoch})
  const stat = (key, n, suffix = '') => row(t(key), metric(t(key) + ' · ' + epoch, n, v => fmt(v, 1) + suffix))
  return `<div>
    <div class="toolbar"><h3>${t('health.governance')}</h3><a class="more" href="#dreps">${t('nav.dreps')} ${icon('arrow')}</a></div>
    <p>${t('health.ranked')}</p>
    ${stat('health.registered', g.registeredDreps)}
    ${stat('health.active', g.activeDrepsWithStake)}
    ${stat('health.half', g.nakamoto50Count)}
    ${stat('health.threshold', g.supermajority67Count)}
    ${stat('health.top', g.top10SharePct, '%')}
    <div class="row"><span>${epoch}${g.stale ? ' · ' + t('health.stale') : ''}</span>
      <div>${link(g.dreptalkUrl, 'DRepTalk')}</div></div>
  </div>`
}

export function treasuryHealth({health, intersect, catalyst}, percent = 50) {
  return `<section class="health" aria-labelledby="health-title">
    <h2 id="health-title">${t('health.title')}</h2>
    ${purchasingPower(health.purchasingPower, percent)}
    <div class="health-columns accountability">
      ${activity(intersect.contractHealth, catalyst)}
      ${governance(health.governance)}
    </div>
  </section>`
}
