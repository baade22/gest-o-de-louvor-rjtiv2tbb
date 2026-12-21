#!/usr/bin/env node
// Conector bancário do LouvorFlow: busca saldo e extrato na Cora e no Bradesco e entrega ao
// servidor (hook finance_bank_sync.js). Roda no GitHub Actions (.github/workflows/bank-sync.yml)
// ou em qualquer computador com Node 20+: `node bank-sync/sync.mjs`.
// Sem dependências: as chamadas aos bancos usam certificado do cliente (mTLS) via node:https.
//
// Variáveis de ambiente (veja bank-sync/README.md):
//   LOUVORFLOW_URL, BANK_SYNC_TOKEN (a chave do conector gerada em Configurações > Integrações)
// As credenciais dos bancos cadastradas no LouvorFlow chegam junto com cada conta. Para quem
// prefere deixá-las só aqui, continuam valendo as variáveis:
//   CORA_CLIENT_ID, CORA_CERT, CORA_KEY
//   BRADESCO_CLIENT_ID, BRADESCO_CLIENT_SECRET, BRADESCO_CERT, BRADESCO_KEY
//   (opcional) BRADESCO_PIX_CLIENT_ID, BRADESCO_PIX_CLIENT_SECRET: app da API Pix, para
//   completar as entradas por Pix com o CPF/CNPJ de quem mandou
//   (CERT e KEY com o conteúdo PEM, ou *_CERT_FILE / *_KEY_FILE com o caminho do arquivo).
//   Com "Credencial" preenchida na conexão (ex.: DIAMANTE), os nomes ganham o sufixo:
//   CORA_DIAMANTE_CLIENT_ID, CORA_DIAMANTE_CERT...

import https from 'node:https'
import { readFileSync } from 'node:fs'
import {
  addPixPayers,
  backfill,
  bradescoBalance,
  bradescoPixList,
  bradescoError,
  bradescoLines,
  CORA_AUTH_OUTAGE_MSG,
  coraAuthOutage,
  coraLines,
  ddmmyyyy,
  splitPeriod,
  withRetry,
} from './banks.mjs'

const HOSTS = {
  CORA: {
    PRODUCAO: 'https://matls-clients.api.cora.com.br',
    TESTE: 'https://matls-clients.api.stage.cora.com.br',
  },
  BRADESCO: {
    PRODUCAO: 'https://openapi.bradesco.com.br',
    TESTE: 'https://openapisandbox.prebanco.com.br',
  },
}
// API Pix do Bradesco (Pix recebidos): outro host e outro app (client ID/secret próprios)
const BRADESCO_PIX_HOSTS = {
  PRODUCAO: 'https://qrpix.bradesco.com.br',
  TESTE: 'https://openapisandbox.prebanco.com.br',
}
const BRADESCO_TOKEN_PATH = {
  PRODUCAO: '/auth/server-mtls/v1/token',
  TESTE: '/auth/server-mtls/v2/token',
}

// Compatibilidade: versões antigas do workflow mandavam todos os segredos juntos em
// BANK_SYNC_SECRETS (JSON); aproveita só os do conector. O workflow atual passa cada segredo
// pelo nome, para o conector não receber segredos que não são dele (ex.: a chave do deploy).
try {
  const all = JSON.parse(process.env.BANK_SYNC_SECRETS || '{}')
  for (const [k, v] of Object.entries(all)) {
    if (/^(CORA_|BRADESCO_|LOUVORFLOW_URL$|BANK_SYNC_TOKEN$)/.test(k) && !process.env[k]) {
      process.env[k] = String(v)
    }
  }
} catch {
  console.error('BANK_SYNC_SECRETS não é um JSON válido.')
}

const env = (name) => (process.env[name] || '').trim()

function credentials(provider, key, fromServer, serverProblem) {
  if (fromServer?.client_id && fromServer.cert && fromServer.key) {
    // Entram na lista do que nunca pode aparecer em log ou mensagem de erro
    serverSecrets.push(
      ...[
        fromServer.client_id,
        fromServer.client_secret,
        fromServer.cert,
        fromServer.key,
        fromServer.pix_client_id,
        fromServer.pix_client_secret,
      ].filter(Boolean),
    )
    return {
      clientId: fromServer.client_id,
      clientSecret: fromServer.client_secret || '',
      pixClientId: fromServer.pix_client_id || '',
      pixClientSecret: fromServer.pix_client_secret || '',
      cert: fromServer.cert,
      key: fromServer.key,
    }
  }
  const p = key ? `${provider}_${key.toUpperCase()}` : provider
  const pem = (name) => {
    const inline = env(`${p}_${name}`)
    if (inline) return inline.replace(/\\n/g, '\n')
    const file = env(`${p}_${name}_FILE`)
    return file ? readFileSync(file, 'utf8') : ''
  }
  const c = {
    clientId: env(`${p}_CLIENT_ID`),
    clientSecret: env(`${p}_CLIENT_SECRET`),
    pixClientId: env(`${p}_PIX_CLIENT_ID`),
    pixClientSecret: env(`${p}_PIX_CLIENT_SECRET`),
    cert: pem('CERT'),
    key: pem('KEY'),
  }
  const missing = []
  if (!c.clientId) missing.push(`${p}_CLIENT_ID`)
  if (provider === 'BRADESCO' && !c.clientSecret) missing.push(`${p}_CLIENT_SECRET`)
  if (!c.cert) missing.push(`${p}_CERT`)
  if (!c.key) missing.push(`${p}_KEY`)
  if (missing.length) {
    // O LouvorFlow explica o que não bateu (ex.: credencial cadastrada só para Teste)
    if (serverProblem) throw new Error(serverProblem)
    throw new Error(`Credenciais faltando no conector: ${missing.join(', ')}`)
  }
  return c
}

/** Requisição HTTPS com certificado do cliente; devolve { status, json, text }. */
function request(url, { method = 'GET', headers = {}, body, cert, key } = {}) {
  return new Promise((resolve, reject) => {
    const req = https.request(url, { method, headers, cert, key, timeout: 60_000 }, (res) => {
      let text = ''
      res.setEncoding('utf8')
      res.on('data', (d) => (text += d))
      res.on('end', () => {
        let json = null
        try {
          json = text ? JSON.parse(text) : null
        } catch {}
        resolve({ status: res.statusCode, json, text })
      })
    })
    req.on('timeout', () => req.destroy(new Error('O banco demorou demais para responder')))
    req.on('error', reject)
    if (body) req.write(body)
    req.end()
  })
}

// O texto de erro do banco vai para o log do GitHub e para a tela: tira dele qualquer
// segredo do conector e qualquer coisa com cara de token
const serverSecrets = []
const secretValues = () =>
  [
    ...Object.entries(process.env)
      .filter(([k, v]) => /^(CORA_|BRADESCO_|BANK_SYNC_TOKEN)/.test(k) && v && v.length >= 6)
      .map(([, v]) => v),
    ...serverSecrets.filter(Boolean),
  ].flatMap((v) =>
    v
      .split('\n')
      .map((x) => x.trim())
      .filter((x) => x.length >= 6),
  )
function redact(text) {
  let out = String(text || '')
  for (const v of secretValues()) out = out.split(v).join('***')
  return out
    .replace(/bearer\s+\S+/gi, 'Bearer ***')
    .replace(/[A-Za-z0-9_\-]{20,}\.[A-Za-z0-9_\-]{20,}\.[A-Za-z0-9_\-]{10,}/g, '***')
    .replace(/("?(access_token|client_secret|token)"?\s*[:=]\s*"?)[^"&,\s}]+/gi, '$1***')
}
const short = (r) => redact(`${r.status} ${(r.text || '').slice(0, 200)}`.trim())

// Cada banco abre uma sessão (token) e oferece o saldo e o extrato de um período
async function openCora(conn, cred) {
  const base = HOSTS.CORA[conn.environment]
  const tls = { cert: cred.cert, key: cred.key }
  async function newToken() {
    const tok = await request(`${base}/token`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type: 'client_credentials',
        client_id: cred.clientId,
      }).toString(),
      ...tls,
    })
    if (tok.status !== 200 || !tok.json?.access_token)
      throw new Error(`Cora recusou o acesso: ${short(tok)}`)
    return { Authorization: `Bearer ${tok.json.access_token}`, Accept: 'application/json' }
  }
  let auth = await newToken()

  // GET na Cora. Quando ela responde 401 logo depois de entregar o token (às vezes o
  // servidor de login dela falha ao conferir o token), pega um token novo e tenta mais uma vez.
  async function get(url) {
    let r = await request(url, { headers: auth, ...tls })
    if (r.status === 401) {
      await new Promise((ok) => setTimeout(ok, 5000))
      auth = await newToken()
      r = await request(url, { headers: auth, ...tls })
    }
    return r
  }
  const fail = (what, r) =>
    coraAuthOutage(r.status, r.text)
      ? `${what}: ${CORA_AUTH_OUTAGE_MSG} (resposta: ${short(r)})`
      : `${what}: ${short(r)}`

  return {
    async balance() {
      const bal = await get(`${base}/third-party/account/balance`)
      if (bal.status !== 200) throw new Error(fail('Saldo da Cora', bal))
      const cents = Number.isInteger(Number(bal.json?.balance)) ? Number(bal.json.balance) : null
      return { balance_cents: cents, available_cents: cents, invested_cents: null }
    },
    // Período longo de uma vez faz a Cora devolver 504: busca em partes de até 31 dias,
    // páginas de 200, e tenta de novo uma vez quando a Cora está instável
    async statement(from, to) {
      const entries = []
      for (const [start, end] of splitPeriod(from, to, 31)) {
        for (let page = 1; page <= 100; page++) {
          const qs = new URLSearchParams({
            start,
            end,
            page: String(page),
            perPage: '200',
          })
          const url = `${base}/bank-statement/statement?${qs}`
          let st = await get(url)
          if (st.status >= 500 || st.status === 429) {
            await new Promise((r) => setTimeout(r, 3000))
            st = await get(url)
          }
          if (st.status !== 200) throw new BankError(fail('Extrato da Cora', st), st.status)
          const list = st.json?.entries || []
          entries.push(...list)
          if (list.length < 200) break
        }
      }
      this.lastRaw = {
        request: { method: 'GET', path: '/bank-statement/statement', start: from, end: to },
        response: { entries },
      }
      return coraLines(entries)
    },
  }
}

async function openBradesco(conn, cred) {
  const base = HOSTS.BRADESCO[conn.environment]
  const tls = { cert: cred.cert, key: cred.key }
  const tok = await request(`${base}${BRADESCO_TOKEN_PATH[conn.environment]}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'client_credentials',
      client_id: cred.clientId,
      client_secret: cred.clientSecret,
    }).toString(),
    ...tls,
  })
  if (tok.status !== 200 || !tok.json?.access_token) {
    throw new Error(`Bradesco recusou o acesso: ${short(tok)}`)
  }
  const auth = { Authorization: `Bearer ${tok.json.access_token}`, Accept: 'application/json' }
  const account = { agencia: conn.branch, conta: conn.account_number }

  // API Pix: Pix recebidos com CPF/CNPJ e nome de quem mandou (só com o app da API Pix)
  const pixBase = BRADESCO_PIX_HOSTS[conn.environment]
  let pixAuth = null
  async function pixReceived(from, to) {
    if (!pixAuth) {
      const pt = await request(`${pixBase}/auth/server/oauth/token`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          grant_type: 'client_credentials',
          client_id: cred.pixClientId,
          client_secret: cred.pixClientSecret,
        }).toString(),
        ...tls,
      })
      if (pt.status !== 200 || !pt.json?.access_token) {
        throw new Error(`API Pix recusou o acesso: ${short(pt)}`)
      }
      pixAuth = { Authorization: `Bearer ${pt.json.access_token}`, Accept: 'application/json' }
    }
    const list = []
    // Um dia antes: Pix da madrugada pode cair no extrato no dia seguinte
    for (const [start, end] of splitPeriod(shiftYmd(from, -1), to, 30)) {
      for (let page = 0; page < 200; page++) {
        // O Bradesco recusa "fim" depois da hora da consulta (412)
        const endIso = `${shiftYmd(end, 1)}T02:59:59.999Z`
        const nowIso = new Date(Date.now() - 60_000).toISOString()
        const qs = new URLSearchParams({
          inicio: `${start}T03:00:00.000Z`,
          fim: endIso < nowIso ? endIso : nowIso,
          'paginacao.paginaAtual': String(page),
          'paginacao.itensPorPagina': '100',
        })
        const r = await request(`${pixBase}/v2/pix?${qs}`, { headers: pixAuth, ...tls })
        if (r.status !== 200) throw new Error(`Pix recebidos do Bradesco: ${short(r)}`)
        list.push(...bradescoPixList(r.json))
        const pages = Number(r.json?.parametros?.paginacao?.quantidadeDePaginas) || 1
        if (page + 1 >= pages) break
      }
    }
    return list
  }

  return {
    async balance() {
      const bal = await request(
        `${base}/v1/fornecimento-saldos-contas/saldos?${new URLSearchParams({ ...account, tipoOperacao: '1' })}`,
        { headers: auth, ...tls },
      )
      if (bal.status !== 200) throw new Error(`Saldo do Bradesco: ${short(bal)}`)
      const balErr = bradescoError(bal.json)
      if (balErr) throw new Error(`Saldo do Bradesco: ${balErr}`)
      return bradescoBalance(bal.json)
    },
    // O Bradesco consulta no máximo 1 ano por vez
    async statement(from, to) {
      const query = {
        ...account,
        dataInicio: ddmmyyyy(from),
        dataFim: ddmmyyyy(to),
        tipo: (conn.account_type || 'CC').toLowerCase(),
        tipoOperacao: '1',
      }
      const path = '/v1/fornecimento-extratos-contas/extratos'
      const st = await request(`${base}${path}?${new URLSearchParams(query)}`, {
        headers: auth,
        ...tls,
      })
      // Resposta crua, guardada só no LouvorFlow (sem o token do pedido)
      this.lastRaw = { request: { method: 'GET', path, query }, response: st.json ?? st.text }
      if (st.status !== 200) throw new BankError(`Extrato do Bradesco: ${short(st)}`, st.status)
      const stErr = bradescoError(st.json)
      if (stErr) throw new BankError(`Extrato do Bradesco: ${stErr}`, 400)
      const lines = bradescoLines(st.json)
      if (cred.pixClientId && cred.pixClientSecret && lines.some((l) => l.amount_cents > 0)) {
        // Sem a API Pix o extrato segue normal: só não ganha o CPF/CNPJ
        try {
          const pix = await pixReceived(from, to)
          addPixPayers(lines, pix)
          const found = lines.filter((l) => l.counterparty_doc).length
          this.lastRaw.pix = { received: pix.length, matched: found }
          console.log(`Bradesco: ${pix.length} Pix recebido(s), ${found} com CPF/CNPJ no extrato.`)
        } catch (err) {
          this.lastRaw.pix = { error: redact(err.message) }
          console.error(`Bradesco: API Pix: ${redact(err.message)}`)
        }
      }
      return lines
    },
  }
}

function shiftYmd(ymd, n) {
  return new Date(Date.parse(ymd + 'T12:00:00Z') + n * 86400000).toISOString().slice(0, 10)
}

class BankError extends Error {
  constructor(message, status) {
    super(message)
    this.status = status
  }
}

async function louvorflow(path, body) {
  const base = env('LOUVORFLOW_URL').replace(/\/$/, '')
  // A VPS às vezes não atende por alguns instantes: tenta por uns 3 minutos antes de desistir
  return withRetry(async () => {
    let res
    try {
      res = await fetch(`${base}${path}`, {
        method: body ? 'POST' : 'GET',
        headers: { 'x-bank-sync-token': env('BANK_SYNC_TOKEN'), 'Content-Type': 'application/json' },
        body: body ? JSON.stringify(body) : undefined,
        signal: AbortSignal.timeout(120_000),
      })
    } catch (err) {
      // "fetch failed" sozinho não diz nada: mostra a causa (ex.: ECONNRESET, ETIMEDOUT)
      const cause = err.cause?.code || err.cause?.message
      const e = new Error(`Sem conexão com o LouvorFlow${cause ? ` (${cause})` : ''}`)
      e.transient = true
      throw e
    }
    const json = await res.json().catch(() => ({}))
    if (!res.ok) {
      const e = new Error(`LouvorFlow ${res.status}: ${json.message || ''}`)
      e.transient = [502, 503, 504].includes(res.status)
      throw e
    }
    return json
  }, { tries: 6, delays: [5000, 15000, 30000, 60000, 90000] })
}

async function main() {
  if (!env('LOUVORFLOW_URL') || !env('BANK_SYNC_TOKEN')) {
    console.log(
      'Conector bancário não configurado (LOUVORFLOW_URL e BANK_SYNC_TOKEN). Nada a fazer.',
    )
    return
  }
  const { connections } = await louvorflow('/backend/v1/finance/bank-sync/connections')
  console.log(`${connections.length} conta(s) conectada(s).`)
  let failures = 0
  for (const conn of connections) {
    const name = `${conn.account_name} (${conn.provider}, ${conn.from} a ${conn.to})`
    try {
      if (!HOSTS[conn.provider]?.[conn.environment])
        throw new Error('Banco ou ambiente desconhecido')
      const cred = credentials(
        conn.provider,
        conn.credential_key,
        conn.credentials,
        conn.credentials_problem,
      )
      const bank =
        conn.provider === 'CORA' ? await openCora(conn, cred) : await openBradesco(conn, cred)
      const bal = await bank.balance()
      const lines = await bank.statement(conn.from, conn.to)
      const res = await louvorflow('/backend/v1/finance/bank-sync/push', {
        connection_id: conn.id,
        ok: true,
        balance_cents: bal.balance_cents,
        available_cents: bal.available_cents,
        invested_cents: bal.invested_cents,
        balance_at: new Date().toISOString().replace('T', ' '),
        start_date: conn.from,
        end_date: conn.to,
        lines,
        raw: bank.lastRaw || null,
      })
      console.log(
        `${name}: ${lines.length} movimento(s), ${res.created} novo(s), ${res.auto_reconciled} conciliado(s) sozinho(s)` +
          (res.moved ? `, ${res.moved} com data mudada pelo banco` : '') +
          (res.merged ? `, ${res.merged} duplicado(s) juntado(s)` : '') +
          (res.conflicts ? `, ${res.conflicts} duplicado(s) conciliado(s) dos dois lados` : '') +
          (res.removed ? `, ${res.removed} que o banco não devolve mais tirado(s)` : '') +
          (res.stale_kept
            ? `, ${res.stale_kept} que o banco não devolve mais e está conciliado`
            : '') +
          '.' +
          (res.fund_yield ? ` Fundo: ${res.fund_yield}.` : ''),
      )
      if (conn.history) {
        await backfill(
          conn,
          bank,
          (body) => louvorflow('/backend/v1/finance/bank-sync/push', body),
          {
            log: (msg) => console.log(`${name}: ${redact(msg)}`),
          },
        )
      }
    } catch (err) {
      // Erro do banco (ex.: Cora fora do ar) fica na tela Saldos do LouvorFlow, no cartão da
      // conta: o job não falha por isso, senão o GitHub manda e-mail a cada hora
      console.log(`::warning::${name}: ${redact(err.message)}`)
      await louvorflow('/backend/v1/finance/bank-sync/push', {
        connection_id: conn.id,
        ok: false,
        error: redact(err.message),
      }).catch((e) => {
        if (!e.transient) failures++
        console.log(`::warning::Não foi possível avisar o LouvorFlow: ${e.message}`)
      })
    }
  }
  // Só falha (e o GitHub avisa por e-mail) quando o LouvorFlow recusou o aviso
  if (failures) process.exitCode = 1
}

main().catch((err) => {
  // O GitHub às vezes passa minutos sem alcançar a VPS, que segue no ar para todo mundo: a
  // próxima busca (de hora em hora) recupera tudo e a tela Saldos mostra a hora da última.
  // Só falha (e-mail do GitHub) o que precisa de alguém: chave do conector errada, etc.
  if (err.transient) {
    console.log(`::warning::${err.message}. A próxima busca tenta de novo.`)
    return
  }
  console.error(err.message)
  process.exitCode = 1
})
