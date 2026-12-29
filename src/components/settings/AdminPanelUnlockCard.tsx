import React, { useEffect, useState } from 'react'
import { Database, Lock, Unlock } from 'lucide-react'
import pb from '@/lib/pocketbase/client'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card'
import { useToast } from '@/hooks/use-toast'

type Status = { ip: string; unlocked: boolean; expires_at: number }

// Painel do banco (/_/): fechado para a internet. O MASTER libera por 60 minutos só para o
// endereço de internet (IP) deste aparelho, confirmando a senha (hook admin_panel_guard.js).
export default function AdminPanelUnlockCard() {
  const { toast } = useToast()
  const [status, setStatus] = useState<Status | null>(null)
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    pb.send<Status>('/backend/v1/admin-panel/unlock', { method: 'GET' })
      .then(setStatus)
      .catch(() => setStatus(null))
  }, [])

  const act = async (action: 'unlock' | 'lock') => {
    setBusy(true)
    try {
      const res = await pb.send<Status>('/backend/v1/admin-panel/unlock', {
        method: 'POST',
        body: { action, password },
      })
      setStatus(res)
      setPassword('')
      if (action === 'unlock') window.open('/_/', '_blank', 'noopener')
    } catch (err: unknown) {
      const message =
        (err as { response?: { message?: string } })?.response?.message ||
        'Não deu para liberar agora.'
      toast({ title: 'Painel do banco', description: message, variant: 'destructive' })
    } finally {
      setBusy(false)
    }
  }

  const until = status?.unlocked
    ? new Date(status.expires_at).toLocaleTimeString('pt-BR', {
        hour: '2-digit',
        minute: '2-digit',
      })
    : ''

  return (
    <Card className="rounded-2xl border-slate-200 shadow-xs">
      <CardHeader className="pb-3 border-b border-slate-100">
        <CardTitle className="text-base font-bold text-slate-900 flex items-center gap-2">
          <Database className="h-5 w-5 text-slate-600" />
          <span>Painel do banco (super-admin)</span>
        </CardTitle>
        <CardDescription className="text-xs text-slate-500 mt-0.5">
          Fica fechado para a internet. Libere por 60 minutos só para este aparelho quando precisar
          entrar nele.
        </CardDescription>
      </CardHeader>
      <CardContent className="p-6 space-y-3">
        {status?.unlocked ? (
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <p className="text-xs text-slate-700">
              Liberado até <strong>{until}</strong> para o endereço {status.ip}.
            </p>
            <div className="flex gap-2">
              <Button asChild variant="outline" className="rounded-xl text-xs">
                <a href="/_/" target="_blank" rel="noopener">
                  Abrir o painel
                </a>
              </Button>
              <Button
                variant="outline"
                disabled={busy}
                onClick={() => act('lock')}
                className="rounded-xl text-xs gap-1.5"
              >
                <Lock className="h-3.5 w-3.5" />
                Fechar agora
              </Button>
            </div>
          </div>
        ) : (
          <form
            onSubmit={(e) => {
              e.preventDefault()
              void act('unlock')
            }}
            className="flex flex-col sm:flex-row sm:items-end gap-3"
          >
            <div className="space-y-1.5 flex-1">
              <Label htmlFor="admin-pass" className="text-xs font-semibold text-slate-700">
                Sua senha do LouvorFlow
              </Label>
              <Input
                id="admin-pass"
                type="password"
                autoComplete="current-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="rounded-xl text-xs"
                required
              />
            </div>
            <Button
              type="submit"
              disabled={busy || !password}
              className="rounded-xl text-xs gap-1.5 bg-slate-800 hover:bg-slate-900 text-white"
            >
              <Unlock className="h-3.5 w-3.5" />
              Liberar por 60 minutos
            </Button>
          </form>
        )}
      </CardContent>
    </Card>
  )
}
