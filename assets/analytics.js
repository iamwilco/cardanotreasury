// Load independently so an analytics blocker cannot interrupt the ledger.
if (location.origin === 'https://treasury.cardanodefi.io') {
  window.va = window.va || function () {
    (window.vaq = window.vaq || []).push(arguments)
  }
  window.va('beforeSend', event => {
    const url = new URL(event.url, location.origin)
    return {...event, url: url.origin + url.pathname}
  })

  // The ledger reports hash views itself. History also contains drawer IDs.
  const script = document.createElement('script')
  script.src = '/_vercel/insights/script.js'
  script.dataset.disableAutoTrack = '1'
  document.head.append(script)
}
