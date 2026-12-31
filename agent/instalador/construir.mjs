// Gera a atualização automática do LouvorFlow Agent e, se pedido, o instalador do Windows.
//
//   node agent/instalador/construir.mjs            → public/agent/manifest.json + public/agent/<versão>/
//   LOUVORFLOW_SETUP=1 node agent/instalador/...   → também public/LouvorFlow-Agent-Setup.exe
//
// Roda no "prebuild" do site. No GitHub Actions (publicar.yml) o instalador é gerado para o
// endereço do ambiente publicado (LOUVORFLOW_SETUP_URL), então o PC instalado pelo site do
// teste atualiza pelo teste e o PC instalado pela produção atualiza pela produção.
//
// Assinatura (opcional): com o segredo AGENT_UPDATE_PRIVATE_KEY (chave Ed25519 em PEM) o
// manifesto sai assinado e a chave pública vai junto da versão. A partir daí o PC só aceita
// atualização assinada com essa chave.
import { execFileSync } from 'child_process'
import crypto from 'crypto'
import fs from 'fs'
import os from 'os'
import path from 'path'
import { createRequire } from 'module'

const require = createRequire(import.meta.url)
const { textoAssinado } = require('./launcher.cjs')

const raiz = process.cwd()
const aqui = path.join(raiz, 'agent', 'instalador')
const versao = JSON.parse(fs.readFileSync(path.join(raiz, 'agent', 'package.json'), 'utf8')).version

// Node.js para Windows que vai dentro do instalador (conferido pelo SHASUMS256 oficial).
const NODE_VERSAO = '22.24.0'

function sha256(buf) {
  return crypto.createHash('sha256').update(buf).digest('hex')
}

async function empacotarAgent(saida) {
  const { build } = await import('vite')
  await build({
    configFile: false,
    publicDir: false,
    logLevel: 'warn',
    root: raiz,
    build: {
      ssr: 'agent/src/index.ts',
      outDir: saida,
      emptyOutDir: true,
      minify: false,
      target: 'node18',
      rollupOptions: { output: { entryFileNames: 'agent.mjs', format: 'es' } },
    },
  })
  return fs.readFileSync(path.join(saida, 'agent.mjs'))
}

/** Marca o node.exe como programa de janela (subsystem GUI): abre sem a janela preta. */
export function semJanela(exe) {
  const buf = Buffer.from(exe)
  const pe = buf.readUInt32LE(0x3c)
  if (buf.readUInt32LE(pe) !== 0x00004550) throw new Error('node.exe inválido (sem cabeçalho PE)')
  const opcional = pe + 24
  const magic = buf.readUInt16LE(opcional)
  if (magic !== 0x20b && magic !== 0x10b) throw new Error('node.exe inválido (cabeçalho opcional)')
  buf.writeUInt16LE(2, opcional + 68) // IMAGE_SUBSYSTEM_WINDOWS_GUI
  return buf
}

async function baixar(url) {
  const res = await fetch(url)
  if (!res.ok) throw new Error(`HTTP ${res.status} em ${url}`)
  return Buffer.from(await res.arrayBuffer())
}

async function nodeParaWindows() {
  const cache = path.join(raiz, 'node_modules', '.cache', 'louvorflow-agent')
  fs.mkdirSync(cache, { recursive: true })
  const nome = `node-v${NODE_VERSAO}-win-x64.zip`
  const zip = path.join(cache, nome)
  const somas = (await baixar(`https://nodejs.org/dist/v${NODE_VERSAO}/SHASUMS256.txt`)).toString('utf8')
  const esperado = somas
    .split('\n')
    .map((l) => l.trim().split(/\s+/))
    .find((p) => p[1] === nome)?.[0]
  if (!esperado) throw new Error(`SHASUMS256 sem ${nome}`)
  if (!fs.existsSync(zip) || sha256(fs.readFileSync(zip)) !== esperado) {
    console.log(`[Agent Setup] Baixando ${nome}...`)
    const buf = await baixar(`https://nodejs.org/dist/v${NODE_VERSAO}/${nome}`)
    if (sha256(buf) !== esperado) throw new Error(`${nome} com hash diferente do oficial`)
    fs.writeFileSync(zip, buf)
  }
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'lf-node-'))
  execFileSync('unzip', ['-q', '-j', zip, `node-v${NODE_VERSAO}-win-x64/node.exe`, '-d', tmp])
  return fs.readFileSync(path.join(tmp, 'node.exe'))
}

async function main() {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'lf-agent-'))
  const agent = await empacotarAgent(path.join(tmp, 'bundle'))
  const launcher = fs.readFileSync(path.join(aqui, 'launcher.cjs'))
  const arquivos = { 'launcher.cjs': launcher, 'agent.mjs': agent }

  let chavePrivada = null
  if (process.env.AGENT_UPDATE_PRIVATE_KEY) {
    chavePrivada = crypto.createPrivateKey(process.env.AGENT_UPDATE_PRIVATE_KEY)
    arquivos['chave-atualizacao.pem'] = Buffer.from(
      crypto.createPublicKey(chavePrivada).export({ type: 'spki', format: 'pem' }),
    )
  }

  // public/agent/<versão>/ + manifest.json (só a versão atual fica no site)
  const pastaPublica = path.join(raiz, 'public', 'agent')
  fs.rmSync(pastaPublica, { recursive: true, force: true })
  fs.mkdirSync(path.join(pastaPublica, versao), { recursive: true })
  const manifesto = { produto: 'louvorflow-agent', versao, arquivos: [] }
  for (const [nome, buf] of Object.entries(arquivos)) {
    fs.writeFileSync(path.join(pastaPublica, versao, nome), buf)
    manifesto.arquivos.push({ nome, url: `${versao}/${nome}`, sha256: sha256(buf), tamanho: buf.length })
  }
  if (chavePrivada) {
    manifesto.assinatura = crypto
      .sign(null, Buffer.from(textoAssinado(manifesto), 'utf8'), chavePrivada)
      .toString('base64')
  }
  fs.writeFileSync(path.join(pastaPublica, 'manifest.json'), JSON.stringify(manifesto, null, 2))
  console.log(
    `[Agent Update] public/agent/manifest.json → ${versao}${chavePrivada ? ' (assinado)' : ' (sem assinatura)'}`,
  )

  if (process.env.LOUVORFLOW_SETUP !== '1') return

  // Instalador do Windows (NSIS, roda no Linux do GitHub Actions)
  const saasUrl = String(process.env.LOUVORFLOW_SETUP_URL || 'https://gestao.ibmaldeia.com.br').replace(/\/+$/, '')
  const origem = path.join(tmp, 'setup')
  fs.mkdirSync(path.join(origem, 'versoes', versao), { recursive: true })
  fs.writeFileSync(path.join(origem, 'LouvorFlow Agent.exe'), semJanela(await nodeParaWindows()))
  fs.copyFileSync(path.join(aqui, 'boot.cjs'), path.join(origem, 'boot.cjs'))
  fs.writeFileSync(path.join(origem, 'instalacao.json'), JSON.stringify({ saasUrl, versaoInstalada: versao }, null, 2))
  fs.writeFileSync(path.join(origem, 'atual.json'), JSON.stringify({ versao, anterior: null, emTeste: false }, null, 2))
  for (const [nome, buf] of Object.entries(arquivos)) fs.writeFileSync(path.join(origem, 'versoes', versao, nome), buf)

  const saida = path.join(raiz, 'public', 'LouvorFlow-Agent-Setup.exe')
  execFileSync(
    'makensis',
    ['-V2', `-DVERSAO=${versao}`, `-DORIGEM=${origem}`, `-DSAIDA=${saida}`, `-DSAAS_URL=${saasUrl}`, path.join(aqui, 'setup.nsi')],
    { stdio: 'inherit' },
  )
  console.log(`[Agent Setup] ${path.relative(raiz, saida)} (${fs.statSync(saida).size} bytes) para ${saasUrl}`)
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(new URL(import.meta.url).pathname)) {
  await main()
}
export { main }
