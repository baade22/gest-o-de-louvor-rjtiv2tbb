'use strict'
// LouvorFlow Agent – atualizador e vigia.
//
// Roda escondido (sem janela) desde que o Windows liga, aberto por boot.cjs. Ele:
//  1. abre o Agent (agent.mjs desta versão) e abre de novo se cair;
//  2. a cada 30 min lê <endereço do LouvorFlow>/agent/manifest.json, que só muda quando uma
//     versão é publicada naquele ambiente (produção ou teste);
//  3. havendo versão nova, baixa por HTTPS, confere o SHA-256 de cada arquivo (e a assinatura,
//     quando a versão instalada tem chave), espera o Agent terminar o comando em andamento e
//     troca de versão sem ninguém precisar fazer nada;
//  4. se a versão nova cair 3 vezes seguidas logo ao abrir, volta para a anterior sozinho e
//     não tenta mais aquela versão.
// Nada aqui escuta fora do 127.0.0.1 e nada roda como administrador.

const fs = require('fs')
const path = require('path')
const net = require('net')
const crypto = require('crypto')
const { spawn } = require('child_process')

const PORTA_TRAVA = 8764 // só para garantir um atualizador por computador
const ARQUIVOS_PERMITIDOS = ['launcher.cjs', 'agent.mjs', 'chave-atualizacao.pem']
const ARQUIVOS_OBRIGATORIOS = ['launcher.cjs', 'agent.mjs']
const TAMANHO_MAXIMO = 25 * 1024 * 1024
const INTERVALO_VERIFICACAO_MS = 30 * 60 * 1000
const PRIMEIRA_VERIFICACAO_MS = 30 * 1000
const ESTAVEL_APOS_MS = 5 * 60 * 1000
const QUEDA_RAPIDA_MS = 60 * 1000
const QUEDAS_PARA_VOLTAR = 3
const DIAS_DE_LOG = 14

// ---------------------------------------------------------------------------
// Funções puras (testadas em src/services/agentInstaller.test.ts)
// ---------------------------------------------------------------------------

function versaoValida(v) {
  return typeof v === 'string' && /^\d{1,4}\.\d{1,4}\.\d{1,4}$/.test(v)
}

/** -1 se a < b, 0 se iguais, 1 se a > b ("0.0.9" < "0.0.10"). */
function compararVersoes(a, b) {
  const pa = String(a).split('.').map((n) => parseInt(n, 10) || 0)
  const pb = String(b).split('.').map((n) => parseInt(n, 10) || 0)
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const x = pa[i] || 0
    const y = pb[i] || 0
    if (x !== y) return x < y ? -1 : 1
  }
  return 0
}

/** Texto que a assinatura Ed25519 cobre: versão + nome, hash e tamanho de cada arquivo. */
function textoAssinado(manifesto) {
  const linhas = ['louvorflow-agent', String(manifesto.versao)]
  const arquivos = [...(manifesto.arquivos || [])].sort((a, b) => (a.nome < b.nome ? -1 : 1))
  for (const a of arquivos) linhas.push(`${a.nome} ${a.sha256} ${a.tamanho}`)
  return linhas.join('\n') + '\n'
}

/**
 * Confere o manifesto antes de baixar qualquer coisa. Devolve { ok, motivo }.
 * opcoes: { versaoAtual, ruins: string[], chavePublica?: string (PEM) }
 */
function conferirManifesto(manifesto, opcoes) {
  if (!manifesto || typeof manifesto !== 'object') return { ok: false, motivo: 'manifesto inválido' }
  if (manifesto.produto !== 'louvorflow-agent') return { ok: false, motivo: 'produto errado' }
  if (!versaoValida(manifesto.versao)) return { ok: false, motivo: 'versão inválida' }
  if (compararVersoes(manifesto.versao, opcoes.versaoAtual) <= 0) {
    return { ok: false, motivo: 'já está na versão mais nova' }
  }
  if ((opcoes.ruins || []).includes(manifesto.versao)) {
    return { ok: false, motivo: `versão ${manifesto.versao} falhou antes neste computador` }
  }
  const arquivos = manifesto.arquivos
  if (!Array.isArray(arquivos)) return { ok: false, motivo: 'sem lista de arquivos' }
  const nomes = new Set()
  for (const a of arquivos) {
    if (!a || !ARQUIVOS_PERMITIDOS.includes(a.nome) || nomes.has(a.nome)) {
      return { ok: false, motivo: `arquivo não permitido: ${a && a.nome}` }
    }
    if (typeof a.sha256 !== 'string' || !/^[0-9a-f]{64}$/.test(a.sha256)) {
      return { ok: false, motivo: `hash inválido: ${a.nome}` }
    }
    if (!Number.isInteger(a.tamanho) || a.tamanho <= 0 || a.tamanho > TAMANHO_MAXIMO) {
      return { ok: false, motivo: `tamanho inválido: ${a.nome}` }
    }
    if (typeof a.url !== 'string' || !a.url) return { ok: false, motivo: `sem endereço: ${a.nome}` }
    nomes.add(a.nome)
  }
  for (const obrigatorio of ARQUIVOS_OBRIGATORIOS) {
    if (!nomes.has(obrigatorio)) return { ok: false, motivo: `falta ${obrigatorio}` }
  }
  if (opcoes.chavePublica) {
    // Versão instalada com chave: daqui para frente só aceita atualização assinada.
    if (typeof manifesto.assinatura !== 'string') return { ok: false, motivo: 'sem assinatura' }
    let valida = false
    try {
      valida = crypto.verify(
        null,
        Buffer.from(textoAssinado(manifesto), 'utf8'),
        crypto.createPublicKey(opcoes.chavePublica),
        Buffer.from(manifesto.assinatura, 'base64'),
      )
    } catch {
      valida = false
    }
    if (!valida) return { ok: false, motivo: 'assinatura não confere' }
  }
  return { ok: true }
}

/** Só HTTPS (ou o próprio computador, para testes) e no mesmo servidor do manifesto. */
function enderecoDoArquivo(urlManifesto, urlArquivo) {
  const base = new URL(urlManifesto)
  const alvo = new URL(urlArquivo, base)
  const local = ['127.0.0.1', 'localhost', '[::1]'].includes(alvo.hostname)
  if (alvo.protocol !== 'https:' && !(local && alvo.protocol === 'http:')) {
    throw new Error(`endereço sem HTTPS: ${alvo.href}`)
  }
  if (alvo.host !== base.host) throw new Error(`arquivo fora do servidor do LouvorFlow: ${alvo.href}`)
  return alvo.href
}

function urlDoManifesto(saasUrl) {
  const base = String(saasUrl || '').replace(/\/+$/, '')
  return enderecoDoArquivo(`${base}/agent/manifest.json`, `${base}/agent/manifest.json`)
}

// ---------------------------------------------------------------------------
// Execução
// ---------------------------------------------------------------------------

function iniciar(ctx) {
  const { home, versao, dir, boot } = ctx
  const dados = path.join(home, 'dados')
  const pastaLogs = path.join(dados, 'logs')
  fs.mkdirSync(pastaLogs, { recursive: true })

  const arquivoLog = () => path.join(pastaLogs, `agente-${new Date().toISOString().slice(0, 10)}.log`)
  const log = (texto) => {
    try {
      fs.appendFileSync(arquivoLog(), `${new Date().toISOString()} ${texto}\n`)
    } catch {
      /* disco cheio etc.: segue sem log */
    }
  }
  const limparLogsAntigos = () => {
    try {
      const limite = Date.now() - DIAS_DE_LOG * 24 * 60 * 60 * 1000
      for (const nome of fs.readdirSync(pastaLogs)) {
        const f = path.join(pastaLogs, nome)
        if (fs.statSync(f).mtimeMs < limite) fs.rmSync(f, { force: true })
      }
    } catch {
      /* ignora */
    }
  }

  const lerJson = (arquivo, padrao) => {
    try {
      return JSON.parse(fs.readFileSync(arquivo, 'utf8'))
    } catch {
      return padrao
    }
  }
  const gravarJson = (arquivo, valor) => {
    const tmp = `${arquivo}.tmp`
    fs.writeFileSync(tmp, JSON.stringify(valor, null, 2))
    fs.renameSync(tmp, arquivo)
  }
  const ARQ_ATUAL = path.join(home, 'atual.json')
  const ARQ_RUINS = path.join(dados, 'versoes-com-falha.json')
  const ARQ_ESTADO = path.join(dados, 'atualizacao.json')

  const instalacao = lerJson(path.join(home, 'instalacao.json'), {})
  const saasUrl = process.env.LOUVORFLOW_URL || instalacao.saasUrl || 'https://gestao.ibmaldeia.com.br'
  const chavePath = path.join(dir, 'chave-atualizacao.pem')
  const chavePublica = fs.existsSync(chavePath) ? fs.readFileSync(chavePath, 'utf8') : null

  const estado = { versao, ultimaVerificacao: null, ultimoErro: null, saasUrl }
  const salvarEstado = () => {
    try {
      gravarJson(ARQ_ESTADO, estado)
    } catch {
      /* ignora */
    }
  }

  process.on('uncaughtException', (err) => log(`[atualizador] erro inesperado: ${err && err.stack}`))
  process.on('unhandledRejection', (err) => log(`[atualizador] erro inesperado: ${err && err.stack}`))

  let filho = null
  let filhoIniciadoEm = 0
  let quedasRapidas = 0
  let trocando = false
  let timerEstavel = null
  let trava = null

  function voltarParaAnterior(motivo) {
    const atual = lerJson(ARQ_ATUAL, {})
    if (!atual.anterior || atual.anterior === versao) return false
    log(`[atualizador] ${motivo}. Voltando para a versão ${atual.anterior}.`)
    const ruins = lerJson(ARQ_RUINS, [])
    if (!ruins.includes(versao)) ruins.push(versao)
    gravarJson(ARQ_RUINS, ruins)
    gravarJson(ARQ_ATUAL, { versao: atual.anterior, anterior: null, emTeste: false })
    reabrirAtualizador()
    return true
  }

  function marcarEstavel() {
    const atual = lerJson(ARQ_ATUAL, {})
    if (atual.versao === versao && atual.emTeste) {
      gravarJson(ARQ_ATUAL, { ...atual, emTeste: false, inicios: 0 })
      log(`[atualizador] versão ${versao} estável.`)
    }
    // Guarda só a versão atual, a anterior e a do instalador.
    try {
      const manter = new Set([versao, atual.anterior, instalacao.versaoInstalada].filter(Boolean))
      for (const nome of fs.readdirSync(path.join(home, 'versoes'))) {
        if (!manter.has(nome)) fs.rmSync(path.join(home, 'versoes', nome), { recursive: true, force: true })
      }
    } catch {
      /* ignora */
    }
  }

  function abrirAgent() {
    if (trocando) return
    const agentPath = path.join(dir, 'agent.mjs')
    filhoIniciadoEm = Date.now()
    log(`[atualizador] abrindo o Agent ${versao}`)
    filho = spawn(process.execPath, [agentPath], {
      cwd: dados,
      env: { ...process.env, LOUVORFLOW_URL: saasUrl, LOUVORFLOW_SUPERVISIONADO: '1' },
      stdio: ['ignore', 'pipe', 'pipe', 'ipc'],
      windowsHide: true,
    })
    const repassar = (dados) => {
      for (const linha of String(dados).split(/\r?\n/)) if (linha.trim()) log(`[agent] ${linha}`)
    }
    filho.stdout.on('data', repassar)
    filho.stderr.on('data', repassar)
    filho.on('error', (err) => log(`[atualizador] não abriu o Agent: ${err.message}`))
    clearTimeout(timerEstavel)
    timerEstavel = setTimeout(() => {
      quedasRapidas = 0
      marcarEstavel()
    }, ESTAVEL_APOS_MS)
    filho.on('exit', (codigo, sinal) => {
      filho = null
      clearTimeout(timerEstavel)
      if (trocando) return
      log(`[atualizador] o Agent fechou (código ${codigo}${sinal ? `, sinal ${sinal}` : ''})`)
      let espera
      if (codigo === 3) {
        // Porta 8765 ocupada: outro Agent (o antigo, do zip) está aberto. Tenta de novo depois.
        estado.ultimoErro = 'Outro LouvorFlow Agent está aberto neste computador (porta 8765). Feche-o.'
        salvarEstado()
        espera = 30 * 1000
      } else {
        const rapida = Date.now() - filhoIniciadoEm < QUEDA_RAPIDA_MS
        quedasRapidas = rapida ? quedasRapidas + 1 : 0
        const atual = lerJson(ARQ_ATUAL, {})
        if (atual.emTeste && quedasRapidas >= QUEDAS_PARA_VOLTAR) {
          if (voltarParaAnterior(`a versão ${versao} caiu ${quedasRapidas} vezes ao abrir`)) return
        }
        espera = Math.min(60 * 1000, 1000 * 2 ** Math.min(quedasRapidas, 6))
      }
      setTimeout(abrirAgent, espera)
    })
  }

  function fecharAgent() {
    return new Promise((resolve) => {
      if (!filho) return resolve()
      const atual = filho
      const forcar = setTimeout(() => {
        log('[atualizador] o Agent não fechou em 6 min; fechando à força.')
        try {
          atual.kill()
        } catch {
          /* já fechou */
        }
      }, 6 * 60 * 1000)
      atual.once('exit', () => {
        clearTimeout(forcar)
        resolve()
      })
      try {
        atual.send({ tipo: 'encerrar' })
      } catch {
        atual.kill()
      }
    })
  }

  function reabrirAtualizador() {
    trocando = true
    fecharAgent().then(() => {
      log('[atualizador] reabrindo.')
      const novo = spawn(process.execPath, [boot], {
        cwd: home,
        detached: true,
        stdio: 'ignore',
        windowsHide: true,
      })
      novo.unref()
      if (trava) trava.close()
      setTimeout(() => process.exit(0), 200)
    })
  }

  async function baixar(url, limite) {
    const ctrl = new AbortController()
    const timer = setTimeout(() => ctrl.abort(), 5 * 60 * 1000)
    try {
      const res = await fetch(url, { signal: ctrl.signal, headers: { 'Cache-Control': 'no-cache' } })
      if (!res.ok) throw new Error(`HTTP ${res.status} em ${url}`)
      const buf = Buffer.from(await res.arrayBuffer())
      if (buf.length > limite) throw new Error(`arquivo grande demais: ${url}`)
      return buf
    } finally {
      clearTimeout(timer)
    }
  }

  async function verificarAtualizacao() {
    if (trocando) return
    estado.ultimaVerificacao = new Date().toISOString()
    try {
      const urlManifesto = urlDoManifesto(saasUrl)
      const bruto = await baixar(`${urlManifesto}?t=${Date.now()}`, 256 * 1024)
      let manifesto
      try {
        manifesto = JSON.parse(bruto.toString('utf8'))
      } catch {
        throw new Error('o servidor não devolveu o manifesto (ainda não publicado?)')
      }
      const conferido = conferirManifesto(manifesto, {
        versaoAtual: versao,
        ruins: lerJson(ARQ_RUINS, []),
        chavePublica,
      })
      if (!conferido.ok) {
        estado.ultimoErro = null
        if (conferido.motivo !== 'já está na versão mais nova') {
          log(`[atualizador] atualização ignorada: ${conferido.motivo}`)
          estado.ultimoErro = conferido.motivo
        }
        return
      }
      log(`[atualizador] versão nova ${manifesto.versao} disponível; baixando.`)
      const destino = path.join(home, 'versoes', manifesto.versao)
      const temp = `${destino}.baixando`
      fs.rmSync(temp, { recursive: true, force: true })
      fs.mkdirSync(temp, { recursive: true })
      for (const arq of manifesto.arquivos) {
        const buf = await baixar(enderecoDoArquivo(urlManifesto, arq.url), arq.tamanho)
        const hash = crypto.createHash('sha256').update(buf).digest('hex')
        if (buf.length !== arq.tamanho || hash !== arq.sha256) {
          fs.rmSync(temp, { recursive: true, force: true })
          throw new Error(`${arq.nome} chegou diferente do esperado (hash não confere)`)
        }
        fs.writeFileSync(path.join(temp, arq.nome), buf)
      }
      fs.rmSync(destino, { recursive: true, force: true })
      fs.renameSync(temp, destino)
      gravarJson(ARQ_ATUAL, { versao: manifesto.versao, anterior: versao, emTeste: true, inicios: 0 })
      log(`[atualizador] versão ${manifesto.versao} pronta; trocando assim que o Agent terminar o que está fazendo.`)
      estado.ultimoErro = null
      salvarEstado()
      reabrirAtualizador()
    } catch (err) {
      estado.ultimoErro = String((err && err.message) || err)
      log(`[atualizador] não verificou atualização: ${estado.ultimoErro}`)
    } finally {
      salvarEstado()
    }
  }

  function comecar() {
    log(`[atualizador] iniciado (versão ${versao}, servidor ${saasUrl})`)
    limparLogsAntigos()
    // Versão nova que não chega a ficar estável em 3 aberturas seguidas volta sozinha.
    const atual = lerJson(ARQ_ATUAL, {})
    if (atual.versao === versao && atual.emTeste) {
      const inicios = (atual.inicios || 0) + 1
      gravarJson(ARQ_ATUAL, { ...atual, inicios })
      if (inicios > QUEDAS_PARA_VOLTAR && voltarParaAnterior(`a versão ${versao} não ficou estável`)) return
    }
    salvarEstado()
    abrirAgent()
    setTimeout(verificarAtualizacao, PRIMEIRA_VERIFICACAO_MS)
    setInterval(
      () => {
        limparLogsAntigos()
        verificarAtualizacao()
      },
      INTERVALO_VERIFICACAO_MS + Math.floor(Math.random() * 5 * 60 * 1000),
    )
  }

  // Um atualizador por computador: a trava é uma porta local (some sozinha se o processo cair).
  let tentativas = 0
  const pegarTrava = () => {
    const servidor = net.createServer((sock) => sock.destroy())
    servidor.once('error', () => {
      tentativas++
      if (tentativas > 20) {
        log('[atualizador] já existe um LouvorFlow Agent rodando neste computador; saindo.')
        process.exit(0)
      }
      setTimeout(pegarTrava, 1000)
    })
    servidor.listen(PORTA_TRAVA, '127.0.0.1', () => {
      trava = servidor
      comecar()
    })
  }
  pegarTrava()
}

module.exports = {
  iniciar,
  compararVersoes,
  conferirManifesto,
  textoAssinado,
  enderecoDoArquivo,
  urlDoManifesto,
  versaoValida,
}
