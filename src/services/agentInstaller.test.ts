import { describe, it, expect } from 'vitest'
import crypto from 'crypto'
import { createRequire } from 'module'
import path from 'path'

const require = createRequire(import.meta.url)
const launcher = require(path.resolve(process.cwd(), 'agent/instalador/launcher.cjs'))

const sha = (s: string) => crypto.createHash('sha256').update(s).digest('hex')

function manifesto(versao = '0.0.60', extra: Record<string, unknown> = {}) {
  return {
    produto: 'louvorflow-agent',
    versao,
    arquivos: [
      { nome: 'launcher.cjs', url: `${versao}/launcher.cjs`, sha256: sha('l'), tamanho: 100 },
      { nome: 'agent.mjs', url: `${versao}/agent.mjs`, sha256: sha('a'), tamanho: 200 },
    ],
    ...extra,
  }
}

describe('atualizador do Agent (agent/instalador/launcher.cjs)', () => {
  it('compara versões como números', () => {
    expect(launcher.compararVersoes('0.0.9', '0.0.10')).toBe(-1)
    expect(launcher.compararVersoes('0.1.0', '0.0.99')).toBe(1)
    expect(launcher.compararVersoes('0.0.52', '0.0.52')).toBe(0)
  })

  it('aceita só versão mais nova, que não falhou antes, com os arquivos esperados', () => {
    const base = { versaoAtual: '0.0.52', ruins: [] }
    expect(launcher.conferirManifesto(manifesto(), base).ok).toBe(true)
    expect(launcher.conferirManifesto(manifesto('0.0.52'), base).ok).toBe(false)
    expect(launcher.conferirManifesto(manifesto('0.0.40'), base).ok).toBe(false)
    expect(launcher.conferirManifesto(manifesto(), { ...base, ruins: ['0.0.60'] }).ok).toBe(false)
    expect(launcher.conferirManifesto({ ...manifesto(), produto: 'outro' }, base).ok).toBe(false)

    const semAgent = manifesto()
    semAgent.arquivos = semAgent.arquivos.slice(0, 1)
    expect(launcher.conferirManifesto(semAgent, base).motivo).toContain('agent.mjs')

    const estranho = manifesto()
    estranho.arquivos.push({ nome: '../../Windows/evil.exe', url: 'x', sha256: sha('x'), tamanho: 1 })
    expect(launcher.conferirManifesto(estranho, base).ok).toBe(false)

    const grande = manifesto()
    grande.arquivos[1].tamanho = 500 * 1024 * 1024
    expect(launcher.conferirManifesto(grande, base).ok).toBe(false)
  })

  it('com chave instalada, exige assinatura Ed25519 válida', () => {
    const { privateKey, publicKey } = crypto.generateKeyPairSync('ed25519')
    const chavePublica = publicKey.export({ type: 'spki', format: 'pem' }).toString()
    const m = manifesto()
    const assinatura = crypto
      .sign(null, Buffer.from(launcher.textoAssinado(m), 'utf8'), privateKey)
      .toString('base64')
    const opcoes = { versaoAtual: '0.0.52', ruins: [], chavePublica }

    expect(launcher.conferirManifesto(m, opcoes).motivo).toBe('sem assinatura')
    expect(launcher.conferirManifesto({ ...m, assinatura }, opcoes).ok).toBe(true)

    // Trocar um hash depois de assinado invalida.
    const adulterado = { ...m, assinatura, arquivos: m.arquivos.map((a) => ({ ...a })) }
    adulterado.arquivos[1].sha256 = sha('outro')
    expect(launcher.conferirManifesto(adulterado, opcoes).motivo).toBe('assinatura não confere')

    // Assinado por outra chave também não passa.
    const outra = crypto.generateKeyPairSync('ed25519').privateKey
    const falsa = crypto.sign(null, Buffer.from(launcher.textoAssinado(m), 'utf8'), outra).toString('base64')
    expect(launcher.conferirManifesto({ ...m, assinatura: falsa }, opcoes).ok).toBe(false)
  })

  it('baixa só por HTTPS e do mesmo servidor do manifesto', () => {
    const man = 'https://gestao.ibmaldeia.com.br/agent/manifest.json'
    expect(launcher.enderecoDoArquivo(man, '0.0.60/agent.mjs')).toBe(
      'https://gestao.ibmaldeia.com.br/agent/0.0.60/agent.mjs',
    )
    expect(() => launcher.enderecoDoArquivo(man, 'https://exemplo.com/agent.mjs')).toThrow()
    expect(() => launcher.enderecoDoArquivo(man, 'http://gestao.ibmaldeia.com.br/agent/a.mjs')).toThrow()
    expect(() => launcher.urlDoManifesto('http://gestao.ibmaldeia.com.br')).toThrow()
    expect(launcher.urlDoManifesto('https://teste.ibmaldeia.com.br/')).toBe(
      'https://teste.ibmaldeia.com.br/agent/manifest.json',
    )
  })
})

describe('instalador (agent/instalador/construir.mjs)', () => {
  it('marca o executável como programa sem janela (subsystem GUI)', async () => {
    const { semJanela } = await import('../../agent/instalador/construir.mjs')
    // PE mínimo: "MZ", ponteiro para o cabeçalho em 0x3c, "PE\0\0", cabeçalho opcional PE32+.
    const buf = Buffer.alloc(0x200)
    buf.write('MZ', 0)
    buf.writeUInt32LE(0x80, 0x3c)
    buf.writeUInt32LE(0x00004550, 0x80)
    buf.writeUInt16LE(0x20b, 0x80 + 24)
    buf.writeUInt16LE(3, 0x80 + 24 + 68) // console
    const saida = semJanela(buf)
    expect(saida.readUInt16LE(0x80 + 24 + 68)).toBe(2)
    expect(buf.readUInt16LE(0x80 + 24 + 68)).toBe(3) // não altera o original
    expect(() => semJanela(Buffer.alloc(0x200))).toThrow()
  })
})
