// Financeiro › Envios automáticos (só o MASTER).
// Relatórios que saem sozinhos pelo WhatsApp (ou e-mail): toda semana, quando o mês é
// fechado, ou lembrete de fechamento. Cada pessoa só recebe se tiver acesso (o servidor
// confere de novo na hora de cada envio). Lógica em pocketbase/hooks/lib/report_sends.js.
import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  AlertTriangle,
  CalendarClock,
  CheckCircle2,
  FileDown,
  Loader2,
  Lock,
  Mail,
  MessageCircle,
  Pencil,
  Plus,
  Send,
  Trash2,
} from 'lucide-react'
import { useAuth } from '@/contexts/AuthContext'
import { useToast } from '@/hooks/use-toast'
import { cn } from '@/lib/utils'
import { listAccounts } from '@/services/finance'
import {
  decideReportSend,
  deleteReportRule,
  listChurchMembersForReports,
  listReportRules,
  listReportSends,
  receiveBlock,
  reportSendPdfUrl,
  saveReportRule,
  testReportRule,
  type MemberOption,
  type ReportRule,
  type ReportRuleKind,
  type ReportSend,
} from '@/services/reportRules'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Skeleton } from '@/components/ui/skeleton'
import { Switch } from '@/components/ui/switch'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { PageHeader, cardClass, errorMessage, primaryButtonClass, shortDate } from './shared'

const ALL = '__all__'
const WEEKDAYS = ['domingo', 'segunda', 'terça', 'quarta', 'quinta', 'sexta', 'sábado']
/** Relatórios que dá para mandar sozinhos (os que fecham um período inteiro). */
const RULE_REPORTS: { key: string; title: string }[] = [
  { key: 'cashflow', title: 'Fluxo de caixa (movimento do período)' },
  { key: 'trial', title: 'Balancete' },
  { key: 'dre', title: 'D.R.E. (superávit ou déficit)' },
  { key: 'availability', title: 'Disponibilidades (saldo das contas)' },
  { key: 'bills', title: 'Contas pagas e recebidas' },
  { key: 'contributions', title: 'Contribuições' },
]
const KIND_LABELS: Record<ReportRuleKind, string> = {
  SEMANAL: 'Toda semana',
  MES_FECHADO: 'Quando o mês for fechado',
  LEMBRETE_FECHAMENTO: 'Lembrete de fechamento do mês',
}
const STATUS: Record<ReportSend['status'], { label: string; cls: string }> = {
  AGUARDANDO_MASTER: { label: 'Esperando você confirmar', cls: 'bg-amber-50 text-amber-800' },
  GERANDO: { label: 'Gerando', cls: 'bg-sky-50 text-sky-800' },
  ENVIADO: { label: 'Enviado', cls: 'bg-emerald-50 text-emerald-800' },
  ERRO: { label: 'Erro', cls: 'bg-red-50 text-red-700' },
  CANCELADO: { label: 'Cancelado', cls: 'bg-slate-100 text-slate-600' },
}

/**
 * "Enviado" só quando alguém recebeu: com destinatários de fora ou com erro,
 * diz quantos receberam de fato ("Enviado para 1 de 3", "Ninguém recebeu").
 */
function sendStatus(s: Pick<ReportSend, 'status' | 'recipients_result'>) {
  const base = STATUS[s.status]
  const list = s.recipients_result || []
  if (s.status !== 'ENVIADO' || list.length === 0) return base
  const sent = list.filter((x) => x.status === 'ENVIADO' || x.status === 'NA_FILA').length
  if (sent === 0) return { label: 'Ninguém recebeu', cls: 'bg-red-50 text-red-700' }
  if (sent < list.length)
    return { label: `Enviado para ${sent} de ${list.length}`, cls: 'bg-amber-50 text-amber-800' }
  return base
}

type Draft = Omit<ReportRule, 'id' | 'church_id' | 'created_by_name'> & { id?: string }

const SUGGESTIONS: Draft[] = [
  {
    name: 'Movimento da semana',
    kind: 'SEMANAL',
    report: 'cashflow',
    weekday: 1,
    hour: 10,
    month_day: 5,
    congregation: '',
    recipients: [],
    options: {},
    is_active: true,
  },
  {
    name: 'DRE do mês fechado',
    kind: 'MES_FECHADO',
    report: 'dre',
    weekday: 1,
    hour: 10,
    month_day: 5,
    congregation: '',
    recipients: [],
    options: { levels: '3' },
    is_active: true,
  },
  {
    name: 'Lembrete de fechamento',
    kind: 'LEMBRETE_FECHAMENTO',
    report: '',
    weekday: 1,
    hour: 9,
    month_day: 5,
    congregation: '',
    recipients: [],
    options: {},
    is_active: true,
  },
]

function describeRule(r: Pick<ReportRule, 'kind' | 'weekday' | 'hour' | 'month_day'>) {
  const h = `${String(r.hour ?? 0).padStart(2, '0')}h`
  if (r.kind === 'SEMANAL')
    return `Toda ${WEEKDAYS[r.weekday ?? 1]}${r.weekday === 0 || r.weekday === 6 ? '' : '-feira'} às ${h}, com a semana anterior (segunda a domingo)`
  if (r.kind === 'MES_FECHADO')
    return 'Quando o mês for fechado (se outra pessoa fechar, espera você confirmar)'
  return `Dia ${r.month_day || 5} às ${h}, se o mês passado ainda não estiver fechado`
}

const periodText = (s: ReportSend) =>
  s.period_from.slice(8) === '01' && s.kind !== 'SEMANAL'
    ? `${s.period_from.slice(5, 7)}/${s.period_from.slice(0, 4)}`
    : `${shortDate(s.period_from)} a ${shortDate(s.period_to, true)}`

export default function FinanceReportRules() {
  const { currentChurch } = useAuth()
  const churchId = currentChurch?.id
  const { toast } = useToast()
  const [rules, setRules] = useState<ReportRule[]>([])
  const [sends, setSends] = useState<ReportSend[]>([])
  const [members, setMembers] = useState<MemberOption[]>([])
  const [congregations, setCongregations] = useState<string[]>([])
  const [loading, setLoading] = useState(true)
  const [draft, setDraft] = useState<Draft | null>(null)
  const [busy, setBusy] = useState('')

  const load = useCallback(async () => {
    if (!churchId) return
    try {
      const [r, s, m, acc] = await Promise.all([
        listReportRules(churchId),
        listReportSends(churchId),
        listChurchMembersForReports(churchId),
        listAccounts(churchId),
      ])
      setRules(r)
      setSends(s.items)
      setMembers(m)
      setCongregations([...new Set(acc.map((a) => a.congregation || '').filter(Boolean))].sort())
    } catch (err) {
      toast({
        title: 'Não foi possível carregar os envios',
        description: errorMessage(err, 'Tente de novo.'),
        variant: 'destructive',
      })
    } finally {
      setLoading(false)
    }
  }, [churchId, toast])

  useEffect(() => {
    load()
  }, [load])

  // Enquanto algum envio está sendo gerado, atualiza sozinho
  const generating = sends.some((s) => s.status === 'GERANDO')
  useEffect(() => {
    if (!generating) return
    const t = setInterval(load, 15000)
    return () => clearInterval(t)
  }, [generating, load])

  const memberName = useMemo(
    () => new Map(members.map((m) => [m.id, m.display_name || 'Sem nome'])),
    [members],
  )
  const waiting = sends.filter((s) => s.status === 'AGUARDANDO_MASTER')

  const run = async (key: string, fn: () => Promise<unknown>, ok: string) => {
    setBusy(key)
    try {
      await fn()
      toast({ title: ok })
      await load()
    } catch (err) {
      toast({
        title: 'Não deu certo',
        description: errorMessage(err, 'Tente de novo.'),
        variant: 'destructive',
      })
    } finally {
      setBusy('')
    }
  }

  const openPdf = async (s: ReportSend) => {
    try {
      window.open(await reportSendPdfUrl(s), '_blank', 'noopener')
    } catch (err) {
      toast({
        title: 'Não abriu o PDF',
        description: errorMessage(err, ''),
        variant: 'destructive',
      })
    }
  }

  return (
    <div className="flex flex-col gap-5">
      <PageHeader
        title="Envios automáticos"
        subtitle="Relatórios que saem sozinhos pelo WhatsApp (ou e-mail, para quem não tem celular), com um resumo e o PDF."
      >
        <Button
          className={primaryButtonClass}
          onClick={() => setDraft({ ...SUGGESTIONS[0], name: '', recipients: [] })}
        >
          <Plus className="h-4 w-4" />
          Novo envio
        </Button>
      </PageHeader>

      <div className="flex items-start gap-2.5 rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-sm text-slate-600">
        <Lock className="mt-0.5 h-4 w-4 shrink-0 text-slate-500" />
        <span>
          Só o MASTER cria e muda os envios. Cada pessoa só recebe se tiver a tela Relatórios (o
          lembrete pede a tela Fechamento) e a congregação do envio; isso é conferido de novo na
          hora de cada envio. Os números contam só o que foi conciliado, igual à tela Relatórios.
        </span>
      </div>

      {waiting.length > 0 && (
        <section className={cn(cardClass, 'border-amber-300 p-4')}>
          <h2 className="mb-3 flex items-center gap-2 font-semibold text-amber-900">
            <AlertTriangle className="h-4 w-4" />
            Esperando você confirmar
          </h2>
          <div className="flex flex-col gap-3">
            {waiting.map((s) => (
              <div
                key={s.id}
                className="flex flex-col gap-2 rounded-lg bg-amber-50 p-3 sm:flex-row sm:items-center"
              >
                <div className="min-w-0 flex-1 text-sm">
                  <p className="font-semibold text-slate-900">
                    {s.rule_name} · {periodText(s)}
                  </p>
                  <p className="text-slate-600">
                    O mês foi fechado{s.closed_by_name ? ` por ${s.closed_by_name}` : ''}.
                    {s.version > 1 ? ' Vai como versão corrigida.' : ''}
                  </p>
                </div>
                <div className="flex gap-2">
                  <Button
                    variant="outline"
                    disabled={!!busy}
                    onClick={() =>
                      run(s.id, () => decideReportSend(s.id, 'cancel'), 'Envio cancelado')
                    }
                  >
                    Não enviar
                  </Button>
                  <Button
                    className={primaryButtonClass}
                    disabled={!!busy}
                    onClick={() =>
                      run(
                        s.id,
                        () => decideReportSend(s.id, 'confirm'),
                        'Confirmado: sai em até 1 minuto',
                      )
                    }
                  >
                    {busy === s.id ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <CheckCircle2 className="h-4 w-4" />
                    )}
                    Confirmar envio
                  </Button>
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      {loading ? (
        <Skeleton className="h-40 w-full" />
      ) : rules.length === 0 ? (
        <section className={cn(cardClass, 'p-5')}>
          <h2 className="font-semibold text-slate-900">Comece por uma sugestão</h2>
          <p className="mt-1 text-sm text-slate-500">Escolha e depois marque quem recebe.</p>
          <div className="mt-4 grid gap-3 md:grid-cols-3">
            {SUGGESTIONS.map((s) => (
              <button
                key={s.name}
                type="button"
                onClick={() => setDraft({ ...s })}
                className="rounded-lg border border-slate-200 p-4 text-left hover:border-teal-600 hover:bg-teal-50/40"
              >
                <p className="font-semibold text-slate-900">{s.name}</p>
                <p className="mt-1 text-xs text-slate-500">{describeRule(s)}</p>
              </button>
            ))}
          </div>
        </section>
      ) : (
        <div className="flex flex-col gap-3">
          {rules.map((r) => {
            const reportTitle = RULE_REPORTS.find((x) => x.key === r.report)?.title
            return (
              <section key={r.id} className={cn(cardClass, 'p-4', !r.is_active && 'opacity-60')}>
                <div className="flex flex-col gap-3 sm:flex-row sm:items-start">
                  <div className="min-w-0 flex-1">
                    <p className="font-semibold text-slate-900">
                      {r.name}
                      {!r.is_active && (
                        <span className="ml-2 text-xs font-normal text-slate-500">(desligado)</span>
                      )}
                    </p>
                    <p className="mt-0.5 flex items-center gap-1.5 text-sm text-slate-600">
                      <CalendarClock className="h-3.5 w-3.5" />
                      {describeRule(r)}
                    </p>
                    <p className="mt-0.5 text-sm text-slate-500">
                      {r.kind === 'LEMBRETE_FECHAMENTO'
                        ? 'Só texto, com o que está travando o fechamento'
                        : reportTitle}
                      {' · '}
                      {r.congregation || 'Todas as congregações'}
                    </p>
                    <p className="mt-1 text-sm text-slate-500">
                      Para:{' '}
                      {r.recipients.length
                        ? r.recipients
                            .map((id) => memberName.get(id) || 'pessoa removida')
                            .join(', ')
                        : 'ninguém ainda'}
                    </p>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <Button
                      variant="outline"
                      size="sm"
                      disabled={!!busy}
                      onClick={() =>
                        run(
                          'test' + r.id,
                          () => testReportRule(r.id),
                          'Teste pedido: chega para você em 1 ou 2 minutos',
                        )
                      }
                    >
                      {busy === 'test' + r.id ? (
                        <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />
                      ) : (
                        <Send className="mr-1.5 h-4 w-4" />
                      )}
                      Enviar teste para mim
                    </Button>
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() =>
                        setDraft({
                          ...r,
                          options: r.options || {},
                          recipients: r.recipients || [],
                        })
                      }
                    >
                      <Pencil className="mr-1.5 h-4 w-4" />
                      Editar
                    </Button>
                  </div>
                </div>
              </section>
            )
          })}
        </div>
      )}

      <section className={cn(cardClass, 'overflow-hidden')}>
        <h2 className="border-b border-slate-100 px-4 py-3 font-semibold text-slate-900">
          Últimos envios
        </h2>
        {sends.length === 0 ? (
          <p className="px-4 py-6 text-center text-sm text-slate-500">Nenhum envio ainda.</p>
        ) : (
          <ul className="divide-y divide-slate-100">
            {sends.map((s) => {
              const st = sendStatus(s)
              const got = (s.recipients_result || []).filter((x) => x.status !== 'FORA')
              const out = (s.recipients_result || []).filter((x) => x.status === 'FORA')
              return (
                <li key={s.id} className="flex flex-col gap-1.5 px-4 py-3 text-sm">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-medium text-slate-900">
                      {s.rule_name}
                      {s.is_test && <span className="text-slate-500"> (teste)</span>}
                    </span>
                    <span className="text-slate-500">{periodText(s)}</span>
                    {s.version > 1 && (
                      <span className="text-xs text-slate-500">versão corrigida</span>
                    )}
                    <span className={cn('rounded-full px-2 py-0.5 text-xs font-medium', st.cls)}>
                      {st.label}
                    </span>
                    {s.pdf && (
                      <button
                        type="button"
                        onClick={() => openPdf(s)}
                        className="ml-auto inline-flex items-center gap-1 text-teal-700 hover:underline"
                      >
                        <FileDown className="h-4 w-4" />
                        PDF
                      </button>
                    )}
                  </div>
                  {s.summary && (
                    <p className="text-slate-600">{s.summary.split('\n').join(' · ')}</p>
                  )}
                  {got.length > 0 && (
                    <p className="flex flex-wrap gap-x-3 gap-y-1 text-slate-500">
                      {got.map((x) => (
                        <span key={x.member_id} className="inline-flex items-center gap-1">
                          {x.channel === 'EMAIL' ? (
                            <Mail className="h-3.5 w-3.5" />
                          ) : (
                            <MessageCircle className="h-3.5 w-3.5" />
                          )}
                          {x.name || 'Sem nome'}
                          {x.status === 'ERRO' && <span className="text-red-600">(erro)</span>}
                        </span>
                      ))}
                    </p>
                  )}
                  {out.length > 0 && (
                    <p className="text-amber-700">
                      Ficou de fora:{' '}
                      {out.map((x) => `${x.name || 'Sem nome'} (${x.reason})`).join('; ')}
                    </p>
                  )}
                  {s.error && s.status !== 'ENVIADO' && <p className="text-red-600">{s.error}</p>}
                </li>
              )
            })}
          </ul>
        )}
      </section>

      {draft && (
        <RuleDialog
          draft={draft}
          members={members}
          congregations={congregations}
          onClose={() => setDraft(null)}
          onSaved={async () => {
            setDraft(null)
            await load()
          }}
          churchId={churchId!}
        />
      )}
    </div>
  )
}

function RuleDialog({
  draft: initial,
  members,
  congregations,
  churchId,
  onClose,
  onSaved,
}: {
  draft: Draft
  members: MemberOption[]
  congregations: string[]
  churchId: string
  onClose: () => void
  onSaved: () => Promise<void>
}) {
  const { toast } = useToast()
  const [d, setD] = useState<Draft>(initial)
  const [saving, setSaving] = useState(false)
  const set = (patch: Partial<Draft>) => setD((x) => ({ ...x, ...patch }))
  const isReminder = d.kind === 'LEMBRETE_FECHAMENTO'
  const usesLevels = d.report === 'dre' || d.report === 'trial'

  const save = async () => {
    if (!d.name.trim()) {
      toast({ title: 'Dê um nome ao envio', variant: 'destructive' })
      return
    }
    setSaving(true)
    try {
      await saveReportRule({
        ...d,
        report: isReminder ? '' : d.report,
        church_id: churchId,
        // Só quem pode receber fica na lista
        recipients: d.recipients.filter((id) => {
          const m = members.find((x) => x.id === id)
          return m && !receiveBlock(m, d.kind, d.congregation)
        }),
      })
      toast({ title: 'Envio salvo' })
      await onSaved()
    } catch (err) {
      toast({
        title: 'Não foi possível salvar',
        description: errorMessage(err, 'Tente de novo.'),
        variant: 'destructive',
      })
    } finally {
      setSaving(false)
    }
  }

  const remove = async () => {
    if (!d.id || !window.confirm('Apagar este envio automático? O histórico fica.')) return
    setSaving(true)
    try {
      await deleteReportRule(d.id)
      await onSaved()
    } catch (err) {
      toast({
        title: 'Não foi possível apagar',
        description: errorMessage(err, ''),
        variant: 'destructive',
      })
      setSaving(false)
    }
  }

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>{d.id ? 'Editar envio' : 'Novo envio automático'}</DialogTitle>
          <DialogDescription>{describeRule(d)}</DialogDescription>
        </DialogHeader>

        <div className="grid gap-4">
          <div className="grid gap-1.5">
            <Label htmlFor="rr-name">Nome</Label>
            <Input
              id="rr-name"
              value={d.name}
              maxLength={120}
              onChange={(e) => set({ name: e.target.value })}
              placeholder="Ex.: Movimento da semana"
            />
          </div>

          <div className="grid gap-1.5">
            <Label>Quando</Label>
            <Select value={d.kind} onValueChange={(v) => set({ kind: v as ReportRuleKind })}>
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {(Object.keys(KIND_LABELS) as ReportRuleKind[]).map((k) => (
                  <SelectItem key={k} value={k}>
                    {KIND_LABELS[k]}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          {d.kind === 'SEMANAL' && (
            <div className="grid grid-cols-2 gap-3">
              <div className="grid gap-1.5">
                <Label>Dia da semana</Label>
                <Select
                  value={String(d.weekday)}
                  onValueChange={(v) => set({ weekday: Number(v) })}
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {WEEKDAYS.map((w, i) => (
                      <SelectItem key={w} value={String(i)}>
                        {w}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <HourPicker value={d.hour} onChange={(hour) => set({ hour })} />
            </div>
          )}
          {isReminder && (
            <div className="grid grid-cols-2 gap-3">
              <div className="grid gap-1.5">
                <Label>Dia do mês</Label>
                <Select
                  value={String(d.month_day || 5)}
                  onValueChange={(v) => set({ month_day: Number(v) })}
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {Array.from({ length: 28 }, (_, i) => i + 1).map((n) => (
                      <SelectItem key={n} value={String(n)}>
                        Dia {n}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <HourPicker value={d.hour} onChange={(hour) => set({ hour })} />
            </div>
          )}

          {!isReminder && (
            <div className="grid gap-3 sm:grid-cols-[1fr_auto]">
              <div className="grid gap-1.5">
                <Label>Relatório</Label>
                <Select value={d.report || 'cashflow'} onValueChange={(v) => set({ report: v })}>
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {RULE_REPORTS.map((r) => (
                      <SelectItem key={r.key} value={r.key}>
                        {r.title}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              {usesLevels && (
                <div className="grid gap-1.5">
                  <Label>Nível do plano</Label>
                  <Select
                    value={d.options?.levels || '3'}
                    onValueChange={(v) => set({ options: { ...d.options, levels: v } })}
                  >
                    <SelectTrigger className="w-28">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {['1', '2', '3', '4'].map((l) => (
                        <SelectItem key={l} value={l}>
                          Nível {l}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              )}
            </div>
          )}

          {!isReminder && congregations.length > 0 && (
            <div className="grid gap-1.5">
              <Label>Congregação</Label>
              <Select
                value={d.congregation || ALL}
                onValueChange={(v) => set({ congregation: v === ALL ? '' : v })}
              >
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={ALL}>Todas as congregações</SelectItem>
                  {congregations.map((c) => (
                    <SelectItem key={c} value={c}>
                      {c}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          )}

          <div className="grid gap-1.5">
            <Label>Quem recebe</Label>
            <div className="max-h-64 overflow-y-auto rounded-lg border border-slate-200">
              {members.map((m) => {
                const block = receiveBlock(m, d.kind, d.congregation)
                const checked = !block && d.recipients.includes(m.id)
                return (
                  <label
                    key={m.id}
                    className={cn(
                      'flex items-center gap-2.5 border-b border-slate-100 px-3 py-2 last:border-b-0',
                      block ? 'cursor-not-allowed opacity-60' : 'cursor-pointer hover:bg-slate-50',
                    )}
                  >
                    <Checkbox
                      checked={checked}
                      disabled={!!block}
                      onCheckedChange={(on) =>
                        set({
                          recipients: on
                            ? [...d.recipients, m.id]
                            : d.recipients.filter((id) => id !== m.id),
                        })
                      }
                    />
                    <span className="min-w-0 flex-1 text-sm">
                      <span className="font-medium text-slate-900">
                        {m.display_name || 'Sem nome'}
                      </span>
                      {m.role === 'MASTER' && <span className="text-slate-500"> · MASTER</span>}
                      {block ? (
                        <span className="block text-xs text-slate-500">
                          {block}: libere em Perfis de acesso
                        </span>
                      ) : (
                        !m.phone && (
                          <span className="block text-xs text-slate-500">
                            Sem celular: vai por e-mail
                          </span>
                        )
                      )}
                    </span>
                  </label>
                )
              })}
            </div>
          </div>

          <label className="flex items-center justify-between gap-3 rounded-lg border border-slate-200 px-3 py-2.5">
            <span className="text-sm font-medium text-slate-900">Ligado</span>
            <Switch checked={d.is_active} onCheckedChange={(on) => set({ is_active: on })} />
          </label>
        </div>

        <DialogFooter className="gap-2 sm:justify-between">
          {d.id ? (
            <Button variant="ghost" className="text-red-600" onClick={remove} disabled={saving}>
              <Trash2 className="mr-1.5 h-4 w-4" />
              Apagar
            </Button>
          ) : (
            <span />
          )}
          <div className="flex gap-2">
            <Button variant="outline" onClick={onClose} disabled={saving}>
              Cancelar
            </Button>
            <Button className={primaryButtonClass} onClick={save} disabled={saving}>
              {saving && <Loader2 className="h-4 w-4 animate-spin" />}
              Salvar
            </Button>
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

function HourPicker({ value, onChange }: { value: number; onChange: (h: number) => void }) {
  return (
    <div className="grid gap-1.5">
      <Label>Hora (Brasília)</Label>
      <Select value={String(value ?? 10)} onValueChange={(v) => onChange(Number(v))}>
        <SelectTrigger>
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {Array.from({ length: 24 }, (_, i) => i).map((h) => (
            <SelectItem key={h} value={String(h)}>
              {String(h).padStart(2, '0')}h
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  )
}
