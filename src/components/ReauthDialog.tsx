/* Confirmar que é você (revisão de design, etapa 4): antes de estornar, mudar a chave Pix da
   igreja ou exportar a lista de membros, a pessoa digita a senha de novo. O servidor confere e
   libera essas ações por 5 minutos; o estorno e o Pix também são barrados lá sem isso.

   Uso: const { ensure, dialog } = useReauth()
        if (!(await ensure('estornar'))) return
        ... ação ...
        {dialog} no JSX */
import { useCallback, useRef, useState } from 'react'
import { Loader2, ShieldCheck } from 'lucide-react'
import pb from '@/lib/pocketbase/client'
import { useAuth } from '@/contexts/AuthContext'
import { getErrorMessage } from '@/lib/pocketbase/errors'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { FieldError } from '@/components/ui/field-error'

export type ReauthPurpose = 'estornar' | 'pix' | 'exportar_membros' | 'juntar_fichas'

const TEXT: Record<ReauthPurpose, string> = {
  estornar: 'Estornar tira o lançamento dos saldos. Por segurança, digite a sua senha.',
  pix: 'A chave Pix é para onde vão as ofertas e inscrições. Por segurança, digite a sua senha.',
  exportar_membros:
    'A lista tem dados pessoais dos membros e a exportação fica registrada. Por segurança, digite a sua senha.',
  juntar_fichas:
    'Juntar fichas apaga a ficha repetida e não dá para desfazer. Por segurança, digite a sua senha.',
}

// Vale para a aba inteira: o servidor guarda a liberação por 5 minutos
let confirmedUntil = 0

/** Esquece a confirmação (ex.: o servidor reiniciou e pediu a senha de novo) */
export function forgetReauth() {
  confirmedUntil = 0
}

/** O servidor recusou porque falta confirmar a senha? */
export function needsReauth(err: unknown) {
  const msg = err instanceof Error ? err.message : String(err || '')
  return /Confirme a sua senha/i.test(msg)
}

export function useReauth() {
  const { currentChurch } = useAuth()
  const [purpose, setPurpose] = useState<ReauthPurpose | null>(null)
  const [detail, setDetail] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const resolver = useRef<((ok: boolean) => void) | null>(null)

  const ensure = useCallback((p: ReauthPurpose, d = '') => {
    // Exportar e juntar fichas sempre perguntam; as outras valem pelos 5 minutos
    if (p !== 'exportar_membros' && p !== 'juntar_fichas' && confirmedUntil > Date.now() + 10_000)
      return Promise.resolve(true)
    setPurpose(p)
    setDetail(d)
    setPassword('')
    setError('')
    return new Promise<boolean>((resolve) => {
      resolver.current = resolve
    })
  }, [])

  const close = (ok: boolean) => {
    resolver.current?.(ok)
    resolver.current = null
    setPurpose(null)
    setPassword('')
  }

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    // O diálogo pode estar dentro de outro formulário (no React o submit sobe pelo portal)
    e.stopPropagation()
    if (!password) {
      setError('Digite a sua senha.')
      return
    }
    setBusy(true)
    setError('')
    try {
      const res = await pb.send<{ until: number }>('/backend/v1/security/confirm', {
        method: 'POST',
        body: { password, church_id: currentChurch?.id, purpose, detail },
      })
      confirmedUntil = res.until
      close(true)
    } catch (err) {
      setError(getErrorMessage(err))
    } finally {
      setBusy(false)
    }
  }

  const dialog = (
    <Dialog open={!!purpose} onOpenChange={(open) => !open && !busy && close(false)}>
      <DialogContent className="max-w-sm">
        <form onSubmit={submit}>
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <ShieldCheck className="h-5 w-5 text-primary" aria-hidden />
              Confirme que é você
            </DialogTitle>
            <DialogDescription>{purpose ? TEXT[purpose] : ''}</DialogDescription>
          </DialogHeader>
          <div className="mt-4 space-y-1.5">
            <Label htmlFor="reauth-password" className="text-xs font-semibold text-slate-600">
              Sua senha
            </Label>
            <Input
              id="reauth-password"
              type="password"
              autoComplete="current-password"
              autoFocus
              value={password}
              onChange={(e) => {
                setPassword(e.target.value)
                setError('')
              }}
              aria-invalid={!!error}
              className="h-11 rounded-lg"
            />
            <FieldError id="reauth-password" message={error} />
          </div>
          <DialogFooter className="mt-5 gap-2 sm:gap-2">
            <Button type="button" variant="outline" onClick={() => close(false)} disabled={busy}>
              Cancelar
            </Button>
            <Button type="submit" disabled={busy} className="gap-2">
              {busy && <Loader2 className="h-4 w-4 animate-spin" />}
              Confirmar
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )

  return { ensure, dialog }
}

/** Pede a senha (se preciso) e faz a ação; se o servidor ainda pedir a senha, pergunta de novo
    uma vez. Devolve false quando a pessoa cancelou. */
export async function withReauth(
  ensure: (p: ReauthPurpose, d?: string) => Promise<boolean>,
  purpose: ReauthPurpose,
  action: () => Promise<unknown>,
): Promise<boolean> {
  if (!(await ensure(purpose))) return false
  try {
    await action()
  } catch (err) {
    if (!needsReauth(err)) throw err
    forgetReauth()
    if (!(await ensure(purpose))) return false
    await action()
  }
  return true
}
