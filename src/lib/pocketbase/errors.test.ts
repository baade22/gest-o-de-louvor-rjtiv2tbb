import { describe, expect, it } from 'vitest'
import { getErrorMessage, portugueseServerMessage } from './errors'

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
