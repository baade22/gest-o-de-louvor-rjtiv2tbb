// Serviço de PDF dos relatórios do LouvorFlow (envios automáticos do Financeiro).
//
// POST /render  { url }  (cabeçalho x-api-key)
//   Abre a página de impressão do site (/imprimir/relatorio#código) num Chromium sem tela,
//   espera a folha ficar pronta (window.__LF_REPORT.ready) e devolve o PDF.
//   Cabeçalho X-Report-Info: JSON (encodeURIComponent) com o título e o resumo da folha.
// GET /health
//
// Um relatório por vez. Cada um numa janela anônima nova (nada fica guardado).
const http = require('node:http')
const puppeteer = require('puppeteer-core')

const PORT = Number(process.env.PORT || 8092)
const KEY = String(process.env.RELATORIOS_API_KEY || process.env.WHATSAPP_API_KEY || '').trim()
const CHROMIUM = process.env.CHROMIUM_PATH || '/usr/bin/chromium'
const TIMEOUT = 90_000

let browser = null
async function getBrowser() {
  if (browser && browser.connected) return browser
  browser = await puppeteer.launch({
    executablePath: CHROMIUM,
    headless: true,
    args: [
      '--no-sandbox',
      '--disable-dev-shm-usage',
      '--disable-gpu',
      '--font-render-hinting=none',
    ],
  })
  browser.on('disconnected', () => {
    browser = null
  })
  return browser
}

let chain = Promise.resolve()
function oneAtATime(fn) {
  const run = chain.then(fn, fn)
  chain = run.catch(() => {})
  return run
}

async function render(url) {
  const b = await getBrowser()
  const ctx = await b.createBrowserContext()
  try {
    const page = await ctx.newPage()
    await page.emulateMediaType('print')
    await page.goto(url, { waitUntil: 'domcontentloaded', timeout: TIMEOUT })
    await page.waitForFunction(
      () => window.__LF_REPORT && (window.__LF_REPORT.ready || window.__LF_REPORT.error),
      { timeout: TIMEOUT, polling: 250 },
    )
    const info = await page.evaluate(() => window.__LF_REPORT)
    if (info.error) {
      const err = new Error(String(info.error))
      err.status = 422
      throw err
    }
    // Fontes e logo
    await page.evaluate(() => document.fonts && document.fonts.ready)
    await page.waitForNetworkIdle({ idleTime: 300, timeout: 10_000 }).catch(() => {})
    const pdf = await page.pdf({ preferCSSPageSize: true, printBackground: true, timeout: TIMEOUT })
    return { pdf, info: { title: info.title || '', summary: info.summary || [] } }
  } finally {
    await ctx.close().catch(() => {})
  }
}

function json(res, status, body) {
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8' })
  res.end(JSON.stringify(body))
}

const server = http.createServer((req, res) => {
  if (req.method === 'GET' && req.url === '/health') return json(res, 200, { ok: true })
  if (req.method !== 'POST' || req.url !== '/render') return json(res, 404, { error: 'not found' })
  if (KEY && req.headers['x-api-key'] !== KEY) return json(res, 401, { error: 'chave inválida' })
  let raw = ''
  req.on('data', (c) => {
    raw += c
    if (raw.length > 10_000) req.destroy()
  })
  req.on('end', async () => {
    let url = ''
    try {
      url = String(JSON.parse(raw).url || '')
    } catch (_) {}
    let u = null
    try {
      u = new URL(url)
    } catch (_) {}
    if (!u || !/^https?:$/.test(u.protocol) || u.pathname !== '/imprimir/relatorio' || !u.hash) {
      return json(res, 400, { error: 'endereço inválido' })
    }
    const started = Date.now()
    try {
      const out = await oneAtATime(() => render(url))
      res.writeHead(200, {
        'content-type': 'application/pdf',
        'content-length': out.pdf.length,
        'x-report-info': encodeURIComponent(JSON.stringify(out.info)),
      })
      res.end(Buffer.from(out.pdf))
      console.log(`PDF ${u.host} ${out.pdf.length} bytes em ${Date.now() - started} ms`)
    } catch (err) {
      console.error('Falha no PDF:', err && err.message)
      json(res, err.status || 500, { error: String((err && err.message) || err).slice(0, 300) })
    }
  })
})

server.listen(PORT, () => console.log(`Serviço de PDF ouvindo na porta ${PORT}`))
process.on('SIGTERM', async () => {
  if (browser) await browser.close().catch(() => {})
  process.exit(0)
})
