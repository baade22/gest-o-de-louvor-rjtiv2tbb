import { describe, expect, it } from 'vitest'
import { ClientResponseError } from 'pocketbase'
import { fieldErrorsPt, getErrorMessage, portugueseServerMessage } from './errors'

describe('portugueseServerMessage', () => {
  it('traduz as mensagens padrão do PocketBase', () => {
    expect(portugueseServerMessage('Failed to authenticate.')).toBe('E-mail ou senha incorretos.')
    expect(portugueseServerMessage("The requested resource wasn't found.")).toMatch(/Não encontramos/)
    expect(portugueseServerMessage('Something went wrong while processing your request.')).toMatch(
      /Nada foi alterado/,
    )
    expect(portugueseServerMessage('Failed to fetch')).toMatch(/Sem conexão/)
  })

  it('mantém as mensagens dos hooks, que já estão em português', () => {
    const msg = 'Este mês já está fechado. Reabra o mês para alterar.'
    expect(portugueseServerMessage(msg)).toBe(msg)
    expect(portugueseServerMessage('Conta sem saldo suficiente')).toBe('Conta sem saldo suficiente')
  })

  it('esconde inglês técnico sem tradução', () => {
    expect(portugueseServerMessage('Invalid filter expression near token')).toBe('')
    expect(portugueseServerMessage('')).toBe('')
  })

  it('getErrorMessage nunca devolve inglês genérico', () => {
    expect(getErrorMessage(new Error('Load failed'))).toMatch(/Sem conexão/)
    expect(getErrorMessage('x')).toBe('Algo deu errado. Tente de novo.')
  })
})

describe('fieldErrorsPt', () => {
  it('traduz os códigos de validação e mantém o que já está em português', () => {
    const err = new ClientResponseError({
      status: 400,
      response: {
        message: 'Failed to create record.',
        data: {
          amount_cents: { code: 'validation_required', message: 'Cannot be blank.' },
          category_id: { code: 'x', message: 'Categoria de saída não serve para entrada.' },
          foo: { code: 'weird', message: 'Something odd.' },
        },
      },
    })
    expect(fieldErrorsPt(err)).toEqual({
      amount_cents: 'Preencha este campo.',
      category_id: 'Categoria de saída não serve para entrada.',
      foo: 'Confira este campo.',
    })
    expect(fieldErrorsPt(new Error('x'))).toEqual({})
  })
})
