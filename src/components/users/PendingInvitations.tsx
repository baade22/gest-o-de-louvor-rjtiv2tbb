// Convites que ainda não viraram acesso (aguardando, vencidos ou cancelados), mostrados na tela
// Usuários. Antes ficavam numa aba própria (Convites); o Pedro pediu tudo em Usuários (29/12/2026).
import { useEffect, useState } from 'react'
import pb from '@/lib/pocketbase/client'
import type { Invitation } from '@/types'
import { inviteLink, inviteWhatsAppLink } from '@/lib/invites'
import { Check, Clock, Copy, Mail, MessageCircle, RefreshCw, Trash2, XCircle } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { useToast } from '@/hooks/use-toast'
import { useConfirm } from '@/components/ConfirmDialog'

interface Props {
  churchId: string
  churchName?: string
  search?: string
  /** Muda quando a lista precisa ser recarregada */
  refreshKey?: number
}

function formatDate(s: string) {
  const d = new Date(s.replace(' ', 'T') + (s.includes('Z') ? '' : 'Z'))
  return isNaN(d.getTime())
    ? s
    : d.toLocaleDateString('pt-BR', {
        day: '2-digit',
        month: 'short',
        year: 'numeric',
      })
}

export default function PendingInvitations({
  churchId,
  churchName,
  search = '',
  refreshKey,
}: Props) {
  const { toast } = useToast()
  const { confirm, dialog: confirmDialog } = useConfirm()
  const [invitations, setInvitations] = useState<Invitation[]>([])
  const [copiedId, setCopiedId] = useState<string | null>(null)

  const load = async () => {
    try {
      const res = await pb.send<{ items: Invitation[] }>(
        `/backend/v1/invitations/list?church_id=${churchId}`,
        { method: 'GET' },
      )
      setInvitations(res.items || [])
    } catch (err) {
      console.error('Erro ao buscar convites:', err)
    }
  }

  useEffect(() => {
    load()
  }, [churchId, refreshKey])

  const copy = async (text: string, id: string) => {
    try {
      await navigator.clipboard.writeText(text)
      setCopiedId(id)
      toast({
        title: 'Link copiado!',
        description: 'Agora é só colar e enviar para a pessoa.',
      })
      setTimeout(() => setCopiedId(null), 3000)
    } catch (_) {
      toast({ title: 'Não deu para copiar', variant: 'destructive' })
    }
  }

  const act = async (action: 'resend' | 'cancel' | 'delete', inv: Invitation) => {
    try {
      const res = await pb.send<{ message: string }>('/backend/v1/invitations/actions', {
        method: 'POST',
        body: { action, invitation_id: inv.id },
      })
      toast({
        title:
          action === 'resend'
            ? 'Convite renovado por mais 7 dias'
            : action === 'delete'
              ? 'Convite excluído'
              : 'Convite cancelado',
        description: action === 'resend' ? 'O link mudou: envie o novo link.' : res.message,
      })
      load()
    } catch (err: any) {
      toast({
        title: 'Erro no convite',
        description: err.data?.message || err.message,
        variant: 'destructive',
      })
    }
  }

  const q = search.toLowerCase()
  const shown = invitations.filter(
    (inv) =>
      inv.status !== 'ACCEPTED' &&
      (inv.name.toLowerCase().includes(q) ||
        inv.email.toLowerCase().includes(q) ||
        (inv.phone || '').toLowerCase().includes(q)),
  )

  if (shown.length === 0) return confirmDialog

  return (
    <section className="space-y-3" aria-label="Convites aguardando">
      <div>
        <h2 className="text-base font-bold text-slate-900">Convites aguardando</h2>
        <p className="text-xs text-slate-500">
          A pessoa vira usuário quando abre o link e cria a própria senha. O link vale 7 dias.
        </p>
      </div>
      <div className="grid grid-cols-1 gap-3">
        {shown.map((inv) => {
          const link = inviteLink(inv.token)
          const isPending = inv.status === 'PENDING'
          const profiles = inv.access_profiles?.length
            ? inv.access_profiles.map((p) => p.name)
            : inv.role === 'MASTER'
              ? []
              : inv.operational_roles || []
          return (
            <div
              key={inv.id}
              className="bg-white rounded-2xl border border-dashed border-slate-300 p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
            >
              <div className="space-y-1.5 min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="text-base font-bold text-slate-900 truncate">{inv.name}</h3>
                  {isPending ? (
                    <Badge className="bg-amber-100 text-amber-800 border-amber-200 text-[10px] gap-1 font-semibold hover:bg-amber-100">
                      <Clock className="h-3 w-3" />
                      Convite enviado
                    </Badge>
                  ) : (
                    <Badge
                      variant="outline"
                      className={
                        inv.status === 'CANCELLED'
                          ? 'text-rose-600 border-rose-200 text-[10px]'
                          : 'text-slate-500 text-[10px]'
                      }
                    >
                      {inv.status === 'CANCELLED' ? 'Convite cancelado' : 'Convite vencido'}
                    </Badge>
                  )}
                  {inv.role === 'MASTER' && (
                    <Badge variant="secondary" className="text-[10px] bg-amber-50 text-amber-800">
                      Master
                    </Badge>
                  )}
                  {profiles.map((label) => (
                    <Badge key={label} variant="outline" className="text-[10px] text-slate-600">
                      {label}
                    </Badge>
                  ))}
                </div>
                <div className="flex flex-wrap items-center gap-3 text-xs text-slate-500">
                  <span className="flex items-center gap-1">
                    <Mail className="h-3.5 w-3.5 text-slate-400" />
                    {inv.email}
                  </span>
                  {isPending && <span>Vale até {formatDate(inv.expires_at)}</span>}
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2 shrink-0">
                {isPending ? (
                  <>
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => copy(link, inv.id)}
                      className="rounded-xl text-xs font-semibold gap-1.5"
                    >
                      {copiedId === inv.id ? (
                        <Check className="h-3.5 w-3.5 text-emerald-600" />
                      ) : (
                        <Copy className="h-3.5 w-3.5 text-slate-500" />
                      )}
                      {copiedId === inv.id ? 'Copiado!' : 'Copiar link'}
                    </Button>
                    <a
                      href={inviteWhatsAppLink(inv.phone, inv.name, link, churchName)}
                      target="_blank"
                      rel="noreferrer"
                    >
                      <Button
                        variant="outline"
                        size="sm"
                        className="rounded-xl text-xs font-semibold gap-1.5 text-emerald-700"
                      >
                        <MessageCircle className="h-3.5 w-3.5" />
                        WhatsApp
                      </Button>
                    </a>
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => act('resend', inv)}
                      title="Gera um link novo, válido por mais 7 dias"
                      className="text-xs text-slate-600"
                    >
                      <RefreshCw className="h-3.5 w-3.5 mr-1" />
                      Renovar
                    </Button>
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() =>
                        confirm({
                          title: `Cancelar o convite de ${inv.name}?`,
                          description:
                            'O link enviado para essa pessoa para de funcionar. Dá para reenviar depois.',
                          confirmLabel: 'Cancelar convite',
                          destructive: true,
                          onConfirm: () => act('cancel', inv),
                        })
                      }
                      className="text-xs text-rose-600 hover:text-rose-700 hover:bg-rose-50"
                    >
                      <XCircle className="h-3.5 w-3.5 mr-1" />
                      Cancelar
                    </Button>
                  </>
                ) : (
                  <>
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => act('resend', inv)}
                      className="rounded-xl text-xs font-semibold gap-1.5"
                    >
                      <RefreshCw className="h-3.5 w-3.5" />
                      Reenviar convite
                    </Button>
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() =>
                        confirm({
                          title: `Excluir o convite de ${inv.name}?`,
                          description: 'Ele sai desta lista de vez.',
                          confirmLabel: 'Excluir convite',
                          destructive: true,
                          onConfirm: () => act('delete', inv),
                        })
                      }
                      className="text-xs text-rose-600 hover:text-rose-700 hover:bg-rose-50"
                      aria-label="Excluir convite"
                    >
                      <Trash2 className="h-3.5 w-3.5 mr-1" />
                      Excluir
                    </Button>
                  </>
                )}
              </div>
            </div>
          )
        })}
      </div>
      {confirmDialog}
    </section>
  )
}
