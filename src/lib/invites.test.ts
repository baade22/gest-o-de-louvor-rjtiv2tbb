import { describe, it, expect } from 'vitest'
import { inviteLink, inviteMessage, inviteWhatsAppLink } from './invites'

describe('convite de acesso', () => {
  it('monta o link no domínio oficial quando aberto pelo Skip', () => {
    expect(inviteLink('abc', 'https://x.goskip.app')).toBe(
      'https://gestao.ibmaldeia.com.br/convite/abc',
    )
    expect(inviteLink('abc', 'https://teste.ibmaldeia.com.br')).toBe(
      'https://teste.ibmaldeia.com.br/convite/abc',
    )
  })

  it('escreve a mensagem com o primeiro nome e o link', () => {
    const msg = inviteMessage('Luís Carlos', 'https://l/convite/1', 'IBMAldeia')
    expect(msg).toContain('Olá, Luís!')
    expect(msg).toContain('da IBMAldeia')
    expect(msg).toContain('https://l/convite/1')
  })

  it('abre o WhatsApp no número da pessoa ou sem número', () => {
    expect(inviteWhatsAppLink('(81) 99918-7966', 'Ana', 'L')).toMatch(
      /^https:\/\/wa\.me\/5581999187966\?text=/,
    )
    expect(inviteWhatsAppLink('', 'Ana', 'L')).toMatch(/^https:\/\/wa\.me\/\?text=/)
  })
})
