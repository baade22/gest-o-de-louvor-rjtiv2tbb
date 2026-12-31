import { describe, expect, it } from 'vitest'
import {
  dupReasons,
  findDuplicatePairs,
  matchesFor,
  normName,
  normPhone,
  suggestKeep,
  type PersonLike,
} from './duplicates'

const p = (id: string, extra: Partial<PersonLike>): PersonLike => ({ id, name: '', ...extra })

describe('fichas repetidas', () => {
  it('normaliza nome e celular', () => {
    expect(normName('  José  da Silva Araújo ')).toBe('jose silva araujo')
    expect(normPhone('+55 (81) 99876-5432')).toBe('8198765432')
    expect(normPhone('98765432')).toBe('98765432')
    expect(normPhone('123')).toBe('')
  })

  it('acha pelo CPF, e-mail, celular e nome com nascimento', () => {
    expect(
      dupReasons(
        p('1', { name: 'Ana', document: '123.456.789-09' }),
        p('2', { name: 'Ana Paula', document: '12345678909' }),
      ),
    ).toEqual(['cpf'])
    expect(
      dupReasons(
        p('1', { name: 'Ana', email: 'A@x.com ' }),
        p('2', { name: 'Outra', email: 'a@x.com' }),
      ),
    ).toEqual(['email'])
    expect(
      dupReasons(
        p('1', { name: 'Ana Lima', phone: '81 99876-5432' }),
        p('2', { name: 'Ana L.', phone: '(81) 9 9876 5432' }),
      ),
    ).toEqual(['celular'])
    expect(
      dupReasons(
        p('1', { name: 'João Souza', birth_date: '1990-02-01 00:00:00.000Z' }),
        p('2', { name: 'Joao  Souza', birth_date: '1990-02-01' }),
      ),
    ).toEqual(['nome_nascimento'])
    expect(dupReasons(p('1', { name: 'João Souza' }), p('2', { name: 'joão souza' }))).toEqual([
      'nome',
    ])
  })

  it('não junta celular de família (primeiro nome diferente) nem CPFs diferentes', () => {
    expect(
      dupReasons(
        p('1', { name: 'Ana Lima', phone: '81998765432' }),
        p('2', { name: 'Pedro Lima', phone: '81998765432' }),
      ),
    ).toEqual([])
    expect(
      dupReasons(
        p('1', { name: 'João Souza', document: '12345678909' }),
        p('2', { name: 'João Souza', document: '98765432100' }),
      ),
    ).toEqual([])
    expect(
      dupReasons(
        p('1', { name: 'X', document: '111.111.111-11' }),
        p('2', { name: 'Y', document: '11111111111' }),
      ),
    ).toEqual([])
  })

  it('lista pares uma vez só, os certos primeiro', () => {
    const people = [
      p('a', { name: 'Maria Souza', document: '12345678909', phone: '81911112222' }),
      p('b', { name: 'Maria de Souza', document: '123.456.789-09', phone: '81 91111-2222' }),
      p('c', { name: 'Carlos Lima' }),
      p('d', { name: 'Carlos Lima' }),
    ]
    const pairs = findDuplicatePairs(people)
    expect(pairs.map((x) => [x.a.id, x.b.id, x.strong])).toEqual([
      ['a', 'b', true],
      ['c', 'd', false],
    ])
    expect(pairs[0].reasons).toEqual(['cpf', 'celular', 'nome'])
  })

  it('avisa no formulário e sugere a ficha que fica', () => {
    const people = [p('x', { name: 'Ana Lima', email: 'ana@x.com', created: '2025' })]
    expect(matchesFor(p('', { name: 'Outra', email: 'ana@x.com' }), people)).toHaveLength(1)
    expect(matchesFor(p('x', { name: 'Ana Lima', email: 'ana@x.com' }), people)).toHaveLength(0)
    const old = p('o', { name: 'A', created: '2024' })
    const full = p('f', { name: 'A', phone: '81911112222', created: '2026' })
    expect(suggestKeep(old, full).id).toBe('f')
    expect(suggestKeep(old, p('n', { name: 'A', created: '2026' })).id).toBe('o')
    expect(suggestKeep(full, p('u', { name: 'A', user_id: 'u1' })).id).toBe('u')
  })
})

import { maskCpf } from './privacy'
describe('CPF mascarado', () => {
  it('esconde o começo e o fim do CPF', () => {
    expect(maskCpf('123.456.789-09')).toBe('•••.456.789-••')
    expect(maskCpf('12345678909')).toBe('•••.456.789-••')
    expect(maskCpf('12345678000199')).toBe('12.345.678/0001-99')
    expect(maskCpf('AB1234567')).toBe('•••4567')
    expect(maskCpf('')).toBe('')
  })
})

import { myDataText } from './privacy'
describe('meus dados em texto', () => {
  it('monta o arquivo com datas no formato brasileiro', () => {
    const t = myDataText({
      church: 'IB Teste',
      generated_at: '2026-12-31T02:00:00Z',
      ficha: [
        { label: 'Nome', value: 'Ana' },
        { label: 'Nascimento', value: '1990-02-01' },
        { label: 'RG', value: '' },
      ],
      family: [{ relation: 'FILHO', name: 'Leo' }],
      groups: [],
      timeline: [{ date: '2020-05-10', title: 'Batismo', kind: 'BATISMO' }],
      registrations: [{ event: 'Retiro', date: '2026-02-13', attended: true }],
    })
    expect(t).toContain('Meus dados em IB Teste')
    expect(t).toContain('Nascimento: 01/02/1990')
    expect(t).toContain('RG: —')
    expect(t).toContain('Leo (filho)')
    expect(t).toContain('GRUPOS\n(nada)')
    expect(t).toContain('13/02/2026  Retiro (presente)')
  })
})
