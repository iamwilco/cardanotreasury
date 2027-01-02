import {getLang, t} from './i18n.mjs'
import {drepName} from './model.mjs'
import {compact, esc, fmt, link, stamp} from './ui.js'

export function stakeForm() {
  return `<form id="stake-check" autocomplete="off">
    <label for="stake-input">${t('dr.check')}</label>
    <input id="stake-input" placeholder="stake1… / addr1…" maxlength="120" spellcheck="false" autocapitalize="none" aria-describedby="stake-output">
    <button type="submit">${t('dr.checkButton')}</button><button type="reset">${t('action.reset')}</button>
    <div id="stake-output" role="status" aria-live="polite"></div>
  </form>`
}

export function accountResult(model, data) {
  const {rewardStatus: key, rewardsBlocked, delegatedDrep, rewardsAvailableAda, observedAt} = data
  const drep = model.drep.get(delegatedDrep)
  const [tone, symbol] = rewardsBlocked ? ['down', '×'] :
    ['active_drep', 'always_abstain', 'always_no_confidence'].includes(key) ? ['up', '✓'] : ['warning', '△']
  const lang = getLang() === 'en' ? '' : 'lang=' + getLang() + '&amp;'
  const profile = drep ? `<p><a data-inspect="drep:${esc(drep.id)}" href="?${lang}inspect=drep:${esc(drep.id)}#dreps">${esc(drepName(drep))} →</a>
    · ${t('dr.power')} ${drep.votingPowerAda == null ? t('dr.na') : compact(drep.votingPowerAda)}
    · ${t('dr.delegators')} ${fmt(drep.delegators)}</p>` : ''
  return `<p class="${tone}">${symbol} ${t('dr.' + key)}</p>
    ${rewardsAvailableAda == null ? '' : `<b>${t('dr.rewards')} · ₳${fmt(rewardsAvailableAda, 6)}</b>`}
    ${profile}<div class="dr-links">${link('https://gov.tools/drep_directory', 'GovTool')} ${link('https://tempo.vote/', 'Tempo')}
    ${observedAt ? `<small>Koios · ${esc(stamp(observedAt))}</small>` : ''}</div>`
}

// Keep addresses in the current form only, out of ledger filters, history and citations.
export function bindAccount(root, model) {
  const form = root.querySelector('#stake-check')
  if (!form) return
  const input = form.querySelector('input'), output = form.querySelector('#stake-output')
  let pending
  function clear() {
    pending?.abort()
    input.removeAttribute('aria-invalid')
    output.textContent = ''
  }
  form.oninput = clear
  form.onreset = () => { clear(); input.focus() }
  form.onsubmit = async event => {
    event.preventDefault()
    clear()
    const value = input.value.trim()
    if (!/^(?:stake1[a-z0-9]{50,62}|addr1[a-z0-9]{50,118})$/.test(value)) {
      input.setAttribute('aria-invalid', 'true')
      output.textContent = t('dr.invalid')
      return input.focus()
    }
    pending = new AbortController()
    const {signal} = pending
    output.textContent = t('dr.checking')
    try {
      const response = await fetch('/api/account?address=' + encodeURIComponent(value),
        {signal, cache: 'no-store', credentials: 'omit', referrerPolicy: 'no-referrer'})
      const data = await response.json()
      if (!response.ok || !data.ok) throw Error()
      if (!signal.aborted) output.innerHTML = accountResult(model, data)
    } catch {
      if (!signal.aborted) output.textContent = t('dr.error')
    }
  }
}
