/* Central de segurança (revisão de design, etapa 3, 31/12/2026): quem entrou na conta, de onde,
   em quantos aparelhos, o botão "Perdi meu celular" e, para quem cuida da igreja, o registro
   das alterações sensíveis dos últimos 7 dias. Tudo o que aparece vem do servidor (audit_logs). */
import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import {
  AlertTriangle,
  Check,
  KeyRound,
  Laptop,
  Loader2,
  LogOut,
  ShieldAlert,
  ShieldCheck,
  Smartphone,
  Tablet,
  HelpCircle,
  Trash2,
  UserCog,
  Info,
} from 'lucide-react'
import pb from '@/lib/pocketbase/client'
import { useAuth } from '@/contexts/AuthContext'
import { Button } from '@/components/ui/button'
import { StatusBadge } from '@/components/ui/status-badge'
import { useConfirm } from '@/components/ConfirmDialog'
import { useToast } from '@/hooks/use-toast'
import { getErrorMessage } from '@/lib/pocketbase/errors'
import {
  SECURITY_ACTIONS,
  agoText,
  describeAudit,
  deviceFromUserAgent,
  loginMethodLabel,
  whenText,
  type AuditRow,
} from '@/lib/security'
import { cn } from '@/lib/utils'

interface SecurityMe {
  mfa: { required: boolean; active: boolean }
  logins: { at: string; ip: string; method: string; user_agent: string }[]
  password_changed_at: string
  logout_others_at: string
  devices_30d: number
}

interface AuditLog extends AuditRow {
  id: string
  created: string
}

const DEVICE_ICON = {
  celular: Smartphone,
  tablet: Tablet,
  computador: Laptop,
  desconhecido: HelpCircle,
}
const TONE_ICON = { danger: Trash2, warning: UserCog, info: Info }
const TONE_BOX = {
  danger: 'bg-danger-soft text-danger',
  warning: 'bg-warning-soft text-warning',
  info: 'bg-info-soft text-info',
}

export default function SecurityCenter() {
  const { currentChurch, isMaster, can } = useAuth()
  const churchId = currentChurch?.id
  const { toast } = useToast()
  const { confirm, dialog } = useConfirm()
  const [me, setMe] = useState<SecurityMe | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [audit, setAudit] = useState<AuditLog[] | null>(null)
  const seesChurch = isMaster || can('admin.configuracoes.ver') || can('admin.pessoas.ver')

  const load = useCallback(async () => {
    if (!churchId) return
    setLoading(true)
    setError('')
    try {
      const data = await pb.send<SecurityMe>('/backend/v1/security/me', {
        query: { church_id: churchId },
      })
      setMe(data)
    } catch (err) {
      setError(getErrorMessage(err))
    } finally {
      setLoading(false)
    }
    if (seesChurch) {
      try {
        const since = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString().replace('T', ' ')
        const res = await pb.collection('audit_logs').getList<AuditLog>(1, 50, {
          filter: pb.filter(
            `church_id = {:c} && created >= {:since} && (${SECURITY_ACTIONS.map(
              (a) => `action = '${a}'`,
            ).join(' || ')})`,
            { c: churchId, since },
          ),
          sort: '-created',
        })
        setAudit(res.items)
      } catch {
        setAudit([])
      }
    }
  }, [churchId, seesChurch])

  useEffect(() => {
    load()
  }, [load])

  const logoutOthers = () =>
    confirm({
      title: 'Tirar a sua conta de todos os outros aparelhos?',
      description:
        'Todo celular, computador ou navegador em que você entrou vai sair na hora. Este aparelho continua conectado. Se alguém pode saber a sua senha, troque-a em seguida.',
      confirmLabel: 'Sair dos outros aparelhos',
      destructive: true,
      onConfirm: async () => {
        try {
          const res = await pb.send<{ token: string; record: Record<string, unknown> }>(
            '/backend/v1/security/logout-others',
            { method: 'POST', body: { church_id: churchId } },
          )
          pb.authStore.save(res.token, pb.authStore.record)
          toast({
            title: 'Pronto: os outros aparelhos saíram',
            description: 'Só este aparelho continua com a sua conta aberta.',
          })
          load()
        } catch (err) {
          toast({
            title: 'Não foi possível tirar os outros aparelhos',
            description: getErrorMessage(err),
            variant: 'destructive',
          })
        }
      },
    })

  const last = me?.logins[0]
  // Um item por aparelho (o mesmo navegador entra várias vezes): o acesso mais recente e quantos
  const devices: {
    label: string
    kind: keyof typeof DEVICE_ICON
    at: string
    method: string
    ip: string
    count: number
  }[] = []
  for (const l of me?.logins || []) {
    const dev = deviceFromUserAgent(l.user_agent)
    const found = devices.find((d) => d.label === dev.label)
    if (found) found.count++
    else
      devices.push({
        label: dev.label,
        kind: dev.kind,
        at: l.at,
        method: l.method,
        ip: l.ip,
        count: 1,
      })
  }
  const mfaText = !me
    ? ''
    : me.mfa.active
      ? 'Ativada'
      : me.mfa.required
        ? 'Ainda não ligada no servidor'
        : 'Não exigida para o seu acesso'

  return (
    <div className="mx-auto max-w-6xl space-y-6 pb-8">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">Segurança da conta</h1>
          <p className="mt-0.5 text-sm text-slate-500">
            Quem entrou na sua conta, de onde, e o que fazer se perder o celular.
          </p>
        </div>
        <Button
          variant="outline"
          onClick={logoutOthers}
          disabled={!me}
          className="gap-2 rounded-lg border-red-200 font-semibold text-danger hover:bg-danger-soft hover:text-danger"
        >
          <Smartphone className="h-4 w-4" aria-hidden />
          Perdi meu celular
        </Button>
      </div>

      {loading && !me ? (
        <div className="flex items-center gap-2 rounded-2xl border border-slate-200 bg-white p-6 text-sm text-slate-500">
          <Loader2 className="h-4 w-4 animate-spin" /> Carregando…
        </div>
      ) : error ? (
        <div className="rounded-2xl border border-red-200 bg-danger-soft p-5 text-sm text-danger-soft-foreground">
          {error}
        </div>
      ) : me ? (
        <>
          {/* Resumo */}
          <section className="flex flex-col gap-5 rounded-2xl border border-slate-200 bg-white p-5 shadow-xs sm:flex-row sm:items-center sm:p-6">
            <div
              className={cn(
                'flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl',
                me.mfa.active || !me.mfa.required
                  ? 'bg-success-soft text-success'
                  : 'bg-warning-soft text-warning',
              )}
            >
              {me.mfa.active || !me.mfa.required ? (
                <ShieldCheck className="h-7 w-7" aria-hidden />
              ) : (
                <ShieldAlert className="h-7 w-7" aria-hidden />
              )}
            </div>
            <div className="min-w-0 flex-1">
              <h2 className="text-lg font-bold text-slate-900">
                {me.mfa.active || !me.mfa.required
                  ? 'Sua conta está protegida'
                  : 'Falta ligar a verificação em duas etapas'}
              </h2>
              <dl className="mt-3 grid grid-cols-2 gap-x-6 gap-y-3 text-sm lg:grid-cols-4">
                <div>
                  <dt className="text-slate-500">Verificação em duas etapas</dt>
                  <dd
                    className={cn(
                      'mt-0.5 flex items-center gap-1 font-semibold',
                      me.mfa.active
                        ? 'text-success'
                        : me.mfa.required
                          ? 'text-warning'
                          : 'text-slate-700',
                    )}
                  >
                    {me.mfa.active && <Check className="h-4 w-4" aria-hidden />}
                    {mfaText}
                  </dd>
                </div>
                <div>
                  <dt className="text-slate-500">Último acesso</dt>
                  <dd className="mt-0.5 font-semibold text-slate-900">
                    {last ? whenText(last.at) : 'Sem registro'}
                  </dd>
                </div>
                <div>
                  <dt className="text-slate-500">Senha alterada</dt>
                  <dd className="mt-0.5 font-semibold text-slate-900">
                    {me.password_changed_at ? agoText(me.password_changed_at) : 'Sem registro'}
                  </dd>
                </div>
                <div>
                  <dt className="text-slate-500">Aparelhos em 30 dias</dt>
                  <dd className="mt-0.5 font-semibold text-slate-900">{me.devices_30d}</dd>
                </div>
              </dl>
            </div>
            <Button asChild variant="outline" className="gap-2 rounded-lg font-semibold">
              <Link to="/perfil#senha">
                <KeyRound className="h-4 w-4" aria-hidden />
                Trocar senha
              </Link>
            </Button>
          </section>

          <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
            {/* Acessos */}
            <section className="rounded-2xl border border-slate-200 bg-white shadow-xs">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 px-5 py-4">
                <div>
                  <h2 className="font-bold text-slate-900">Aparelhos que entraram na sua conta</h2>
                  <p className="text-xs text-slate-500">
                    Não reconhece algum? Use "Perdi meu celular" e troque a senha.
                  </p>
                </div>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={logoutOthers}
                  className="gap-1.5 rounded-lg font-semibold text-danger hover:bg-danger-soft hover:text-danger"
                >
                  <LogOut className="h-4 w-4" aria-hidden />
                  Sair dos outros aparelhos
                </Button>
              </div>
              {me.logins.length === 0 ? (
                <p className="px-5 py-6 text-sm text-slate-500">Nenhum acesso registrado ainda.</p>
              ) : (
                <ul className="divide-y divide-slate-100">
                  {devices.map((l, i) => {
                    const Icon = DEVICE_ICON[l.kind]
                    const method = loginMethodLabel(l.method)
                    return (
                      <li key={l.label} className="flex items-center gap-3 px-5 py-3">
                        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-slate-100 text-slate-600">
                          <Icon className="h-5 w-5" aria-hidden />
                        </span>
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-2 text-sm font-semibold text-slate-900">
                            {l.label}
                            {i === 0 && <StatusBadge tone="success">Mais recente</StatusBadge>}
                          </div>
                          <div className="text-xs text-slate-500">
                            {whenText(l.at)}
                            {method ? ` · ${method}` : ''}
                            {l.ip ? ` · IP ${l.ip}` : ''}
                            {l.count > 1 ? ` · ${l.count} entradas` : ''}
                          </div>
                        </div>
                      </li>
                    )
                  })}
                </ul>
              )}
              {me.logout_others_at && (
                <p className="border-t border-slate-100 px-5 py-3 text-xs text-slate-500">
                  Você tirou a conta dos outros aparelhos {whenText(me.logout_others_at)}.
                </p>
              )}
            </section>

            {/* Registro da igreja */}
            {seesChurch ? (
              <section className="rounded-2xl border border-slate-200 bg-white shadow-xs">
                <div className="border-b border-slate-100 px-5 py-4">
                  <h2 className="font-bold text-slate-900">
                    Registro de alterações{' '}
                    <span className="text-sm font-normal text-slate-500">últimos 7 dias</span>
                  </h2>
                  <p className="text-xs text-slate-500">
                    Exclusões, acessos, senhas, chave Pix, listas de membros baixadas e o painel do banco de dados.
                  </p>
                </div>
                {audit === null ? (
                  <p className="flex items-center gap-2 px-5 py-6 text-sm text-slate-500">
                    <Loader2 className="h-4 w-4 animate-spin" /> Carregando…
                  </p>
                ) : audit.length === 0 ? (
                  <p className="px-5 py-6 text-sm text-slate-500">
                    Nada sensível foi alterado nos últimos 7 dias.
                  </p>
                ) : (
                  <ul className="divide-y divide-slate-100">
                    {audit.map((row) => {
                      const d = describeAudit(row)
                      const Icon = TONE_ICON[d.tone]
                      return (
                        <li key={row.id} className="flex gap-3 px-5 py-3">
                          <span
                            className={cn(
                              'flex h-9 w-9 shrink-0 items-center justify-center rounded-xl',
                              TONE_BOX[d.tone],
                            )}
                          >
                            <Icon className="h-4 w-4" aria-hidden />
                          </span>
                          <div className="min-w-0 flex-1 text-sm">
                            <p className="text-slate-800">
                              <span className="font-semibold text-slate-900">{d.who}</span> {d.text}
                            </p>
                            <p className="text-xs text-slate-500">{whenText(row.created)}</p>
                          </div>
                        </li>
                      )
                    })}
                  </ul>
                )}
              </section>
            ) : (
              <section className="rounded-2xl border border-slate-200 bg-white p-5 text-sm text-slate-600 shadow-xs">
                <div className="mb-2 flex items-center gap-2 font-bold text-slate-900">
                  <AlertTriangle className="h-4 w-4 text-warning" aria-hidden />
                  Se perder o celular
                </div>
                <ol className="list-decimal space-y-1 pl-5">
                  <li>Clique em "Perdi meu celular" para tirar a conta de todos os aparelhos.</li>
                  <li>Troque a senha logo em seguida.</li>
                  <li>Avise o responsável pelo sistema na igreja.</li>
                </ol>
              </section>
            )}
          </div>
        </>
      ) : null}
      {dialog}
    </div>
  )
}
