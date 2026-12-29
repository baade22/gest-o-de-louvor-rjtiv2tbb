// Manifest do app (antes era um script dentro do index.html; saiu de lá para a CSP proibir
// scripts embutidos, red team 2026-12-29). No site da igreja (/igreja) o manifest vem do
// backend, já com o endereço certo; no resto é o do LouvorFlow. O Safari do iPhone guarda o
// primeiro manifest que vê e ignora trocas feitas depois, então não pode haver um
// <link rel="manifest"> fixo no HTML.
;(function () {
  var href = '/manifest.webmanifest'
  try {
    var p = location.pathname
    if (p === '/igreja' || p.indexOf('/igreja/') === 0) {
      var meta = document.querySelector('meta[name="lf-backend"]')
      var base = ((meta && meta.getAttribute('content')) || location.origin).replace(/\/$/, '')
      var q = new URLSearchParams()
      var s = (new URLSearchParams(location.search).get('s') || '')
        .toLowerCase()
        .replace(/[^a-z0-9-]/g, '')
      if (s) q.set('slug', s)
      q.set('origin', location.origin)
      href = base + '/backend/v1/public/site/manifest?' + q.toString()
    }
  } catch (e) {}
  var l = document.createElement('link')
  l.rel = 'manifest'
  l.href = href
  document.head.appendChild(l)
})()
