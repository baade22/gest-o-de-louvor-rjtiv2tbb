// Convite de acesso (Usuários > Novo usuário): o link que a pessoa abre para criar a senha e
// a mensagem pronta para mandar pelo WhatsApp.
import { publicOrigin } from '@/lib/publicOrigin'
import { waLink } from '@/lib/whatsapp'

export function inviteLink(token: string, origin?: string): string {
  return `${publicOrigin(origin)}/convite/${token}`
}

export function inviteMessage(name: string, link: string, church?: string): string {
  const first = (name || '').trim().split(/\s+/)[0] || ''
  return (
    `Olá${first ? `, ${first}` : ''}! Você foi convidado(a) para usar o LouvorFlow` +
    `${church ? ` da ${church}` : ''}. Abra o link para criar a sua senha e entrar ` +
    `(vale por 7 dias): ${link}`
  )
}

/** Link do WhatsApp com a mensagem do convite; sem telefone abre o WhatsApp para escolher o contato. */
export function inviteWhatsAppLink(
  phone: string | undefined,
  name: string,
  link: string,
  church?: string,
): string {
  const text = inviteMessage(name, link, church)
  return waLink(phone, text) || `https://wa.me/?text=${encodeURIComponent(text)}`
}
