import {search, searchGroups} from './model.mjs'
import {$, esc, fmt, icon} from './ui.js'

function describe({row, group}, model) {
  if (group === 'person') return [row.source, row.username && '@' + row.username, row.id]
  if (group === 'entity') return [row.kind, row.proposalCount + ' proposals']
  if (group === 'intersect') return [model.contracts.get(row.id).projectCode, row.status]
  if (group === 'cip1694') return [row.status, row.period, row.id.slice(0, 12) + '…' + row.id.slice(-6)]
  return [row.status, row.period, row.id]
}

export function setupSearch(model, inspect) {
  const palette = $('#palette'), query = $('#query'), results = $('#results')
  const icons = {entity: 'entities', person: 'people', cip1694: 'treasury', intersect: 'contracts', catalyst: 'catalyst'}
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
  function update(expand) {
    if (expand) expanded.add(expand.dataset.more)
    else expanded.clear()
    const groups = search(model.index, query.value)
    const count = Object.values(groups).reduce((sum, group) => sum + group.length, 0)
    let i = 0
    results.innerHTML = Object.entries(groups).map(([group, hits]) => {
      if (!hits.length) return ''
      const preview = count > 40 && !expanded.has(group) ? hits.slice(0, 6) : hits
      return `<div role="group" aria-label="${searchGroups[group]}">
        <div class="intent-label">${searchGroups[group]} · ${fmt(hits.length)}</div>
        ${preview.map(hit => `<div role="option" id="hit-${i}" data-index="${i++}" data-key="${esc(hit.key)}" aria-selected="false">
          ${icon(icons[group])}<div><strong>${esc(hit.title)}</strong>
          <small>${esc(describe(hit, model).filter(Boolean).join(' · '))}</small></div>${icon('next')}
        </div>`).join('')}
        ${preview.length < hits.length ? `<div role="option" id="hit-${i}" data-index="${i++}" data-more="${group}" aria-selected="false">
          Show all ${fmt(hits.length)} · ${searchGroups[group]} ${icon('next')}</div>` : ''}
      </div>`
    }).join('') || '<p>No matches. Try a name, stake address or vendor code.</p>'
    $('#result-count').textContent = query.value.trim() ? fmt(count) + (count === 1 ? ' match' : ' matches') : 'Suggested records'
    options = results.querySelectorAll('[role=option]')
    if (!expand) results.scrollTop = 0
    query.removeAttribute('aria-activedescendant')
    highlight(expand ? Number(expand.dataset.index) : 0, !!expand)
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
  return open
}
