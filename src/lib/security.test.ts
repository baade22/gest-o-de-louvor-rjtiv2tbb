import { describe, expect, it } from 'vitest'
import { agoText, describeAudit, deviceFromUserAgent, whenText } from './security'

describe('deviceFromUserAgent', () => {
  it('reconhece iPhone, Android e computador', () => {
    expect(
      deviceFromUserAgent(
        'Mozilla/5.0 (iPhone; CPU iPhone OS 18_2 like Mac OS X) AppleWebKit/605.1.15 Version/18.2 Mobile/15E148 Safari/604.1',
      ),
    ).toEqual({ kind: 'celular', label: 'iPhone · Safari' })
    expect(
      deviceFromUserAgent(
        'Mozilla/5.0 (Linux; Android 14; SM-A546E) AppleWebKit/537.36 Chrome/131.0 Mobile Safari/537.36',
      ).label,
    ).toBe('Celular Android · Chrome')
    expect(
      deviceFromUserAgent(
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131.0 Safari/537.36 Edg/131.0',
      ).label,
    ).toBe('Computador Windows · Edge')
    expect(
      deviceFromUserAgent(
        'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Version/18.2 Safari/605.1.15',
      ).label,
    ).toBe('Mac · Safari')
    expect(deviceFromUserAgent('').kind).toBe('desconhecido')
  })
})

describe('datas', () => {
  const now = Date.parse('2026-12-31T15:00:00Z') // 12h em Brasília
  it('fala hoje, ontem ou a data, no horário de Brasília', () => {
    expect(whenText('2026-12-31 11:47:00.000Z', now)).toBe('hoje às 08:47')
    expect(whenText('2026-12-31 01:10:00.000Z', now)).toBe('ontem às 22:10')
    expect(whenText('2026-12-27 21:10:00.000Z', now)).toBe('27/12/2026 às 18:10')
    expect(whenText('', now)).toBe('')
  })
  it('conta há quanto tempo', () => {
    expect(agoText('2026-12-31 10:00:00.000Z', now)).toBe('hoje')
    expect(agoText('2026-12-28 10:00:00.000Z', now)).toBe('há 3 dias')
    expect(agoText('2026-10-20 10:00:00.000Z', now)).toBe('há 2 meses')
  })
})

describe('describeAudit', () => {
  it('escreve a frase de cada ação', () => {
    expect(
      describeAudit({
        action: 'EXCLUIU',
        entity_type: 'songs',
        details: { by_name: 'Ana', label: 'Grande é o Senhor' },
      }),
    ).toEqual({ who: 'Ana', text: 'apagou a música "Grande é o Senhor"', tone: 'danger' })
    expect(
      describeAudit({
        action: 'ACESSO_ALTERADO',
        entity_type: 'church_members',
        details: {
          by_name: 'Daniel',
          added: ['Tesouraria'],
          removed: [],
          master_before: false,
          master_after: false,
        },
      }).text,
    ).toBe('mudou o acesso de uma pessoa: deu Tesouraria')
    expect(
      describeAudit({ action: 'SAIU_DOS_APARELHOS', entity_type: 'users', details: {} }).who,
    ).toBe('Alguém')
  })
})
