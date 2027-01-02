import {t} from './i18n.mjs'
import {search} from './model.mjs'
import {originLabel, programLabel} from './cdh.js'
import {$, drepStatusLabel, esc, fmt, icon, kindLabel, periodLabel, statusLabel} from './ui.js'

function describe({row, group}, model) {
  if (group === 'drep') return [drepStatusLabel(row.status), row.id]
  if (group === 'cdh') return [row.grantee, programLabel(row.program), originLabel(row), statusLabel(row.status)]
  if (group === 'person') return [kindLabel(row.source), row.username && '@' + row.username, row.id]
  if (group === 'entity') return [kindLabel(row.kind), t('search.entityProposals', {count: row.proposalCount})]
  if (group === 'intersect') return [model.contracts.get(row.id).projectCode, statusLabel(row.status)]
  if (group === 'cip1694') return [statusLabel(row.status), periodLabel(row.period), row.id.slice(0, 12) + '…' + row.id.slice(-6)]
  return [statusLabel(row.status), periodLabel(row.period), row.id]
}

export function setupSearch(model, inspect, loadDreps) {
  const palette = $('#palette'), query = $('#query'), results = $('#results')
  const icons = {drep: 'dreps', entity: 'entities', person: 'people', cip1694: 'treasury', intersect: 'contracts', catalyst: 'catalyst', cdh: 'cdh'}
  let selected, options
  query.before(document.createRange().createContextualFragment(icon('search')))
  function highlight(i, scroll = false) {
    if (!options.length) return
    options[selected]?.setAttribute('aria-selected', 'false')
    selected = (i + options.length) % options.length
    const option = options[selected]
    option.setAttribute('aria-selected', 'true')
    query.setAttribute('aria-activedescendant', option.id)
    if (scroll) option.scrollIntoView({block: 'nearest'})
  }
  // Keep broad searches responsive while leaving every group fully accessible.
  const expanded = new Set()
  function update(expand, refresh = false) {
    if (expand) expanded.add(expand.dataset.more)
    else if (!refresh) expanded.clear()
    const groups = search(model.index, query.value)
    const count = Object.values(groups).reduce((sum, group) => sum + group.length, 0)
    let i = 0
    results.innerHTML = Object.entries(groups).map(([group, hits]) => {
      if (!hits.length) return ''
      const label = group === 'drep' ? t('nav.dreps') : group === 'cdh' ? t('nav.cdh') : t('search.group.' + group)
      const preview = count > 40 && !expanded.has(group) ? hits.slice(0, 6) : hits
      return `<div role="group" aria-label="${label}">
        <div class="intent-label">${label} · ${fmt(hits.length)}</div>
        ${group === 'cdh' ? `<small class="archive-help">${t('cdh.boundary')}</small>` : ''}
        ${preview.map(hit => `<div role="option" id="hit-${i}" data-index="${i++}" data-key="${esc(hit.key)}" aria-selected="false">
          ${icon(icons[group])}<div><strong>${esc(hit.title)}</strong>
          <small>${esc(describe(hit, model).filter(Boolean).join(' · '))}</small></div>${icon('next')}
        </div>`).join('')}
        ${preview.length < hits.length ? `<div role="option" id="hit-${i}" data-index="${i++}" data-more="${group}" aria-selected="false">
          ${t('search.showAll', {count: fmt(hits.length), group: label})} ${icon('next')}</div>` : ''}
      </div>`
    }).join('') || '<p>' + t('search.noMatches') + '</p>'
    $('#result-count').textContent = query.value.trim() ? t(count === 1 ? 'search.matchOne' : 'search.matchMany', {count: fmt(count)}) : t('search.suggested')
    if (!model.drepData) {
      const message = t(model.drepError ? 'dr.failed' : 'dr.loading')
      if (!count) results.textContent = message
      else $('#result-count').textContent += ' · ' + message
    }
    options = results.querySelectorAll('[role=option]')
    if (!expand && !refresh) results.scrollTop = 0
    query.removeAttribute('aria-activedescendant')
    highlight(refresh ? selected || 0 : expand ? Number(expand.dataset.index) : 0, !!expand)
  }
  function choose(option) {
    if (!option) return
    if (option.dataset.more) {
      update(option)
      query.focus()
      return
    }
    palette.close()
    inspect(option.dataset.key)
  }
  function open(value = '') {
    loadDreps()
    query.value = value
    update()
    palette.showModal()
    query.focus()
    query.select()
  }
  query.addEventListener('input', () => update())
  query.addEventListener('keydown', event => {
    if (event.isComposing) return
    if (event.key === 'Enter') {
      event.preventDefault()
      choose(options[selected])
    } else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault()
      highlight(selected + (event.key === 'ArrowDown' ? 1 : -1), true)
    }
  })
  results.addEventListener('pointermove', event => {
    const option = event.target.closest('[role=option]')
    if (option && event.pointerType === 'mouse') highlight(+option.dataset.index)
  })
  results.addEventListener('click', event => choose(event.target.closest('[role=option]')))
  document.addEventListener('keydown', event => {
    if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
      event.preventDefault()
      $('#sheet').close()
      open()
    }
  })
  return {open, refresh: () => { if (palette.open) update(null, true) }}
}
