'use strict'
// LouvorFlow Agent – arranque. Este arquivo NUNCA muda depois de instalado: ele só acha a
// versão atual (pasta versoes/<versão>/) e entrega para o atualizador dela (launcher.cjs).
// Se a versão atual não abrir, tenta a anterior e depois a que veio no instalador.
const fs = require('fs')
const path = require('path')

const home = __dirname

function lerJson(arquivo) {
  try {
    return JSON.parse(fs.readFileSync(path.join(home, arquivo), 'utf8'))
  } catch {
    return {}
  }
}

const atual = lerJson('atual.json')
const instalacao = lerJson('instalacao.json')
const candidatas = [atual.versao, atual.anterior, instalacao.versaoInstalada].filter(
  (v, i, todas) => typeof v === 'string' && /^\d+\.\d+\.\d+$/.test(v) && todas.indexOf(v) === i,
)

let iniciou = false
for (const versao of candidatas) {
  const dir = path.join(home, 'versoes', versao)
  try {
    const launcher = require(path.join(dir, 'launcher.cjs'))
    launcher.iniciar({ home, versao, dir, boot: __filename })
    iniciou = true
    break
  } catch (err) {
    try {
      fs.mkdirSync(path.join(home, 'dados', 'logs'), { recursive: true })
      fs.appendFileSync(
        path.join(home, 'dados', 'logs', 'arranque.log'),
        `${new Date().toISOString()} versão ${versao} não abriu: ${err && err.stack ? err.stack : err}\n`,
      )
    } catch {
      /* sem onde registrar */
    }
  }
}

if (!iniciou) process.exit(1)
