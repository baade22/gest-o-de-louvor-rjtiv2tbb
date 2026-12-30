// Importar a fatura do cartão: PDF (lido pela IA), OFX, CSV ou digitada. A pessoa confere o
// cabeçalho e as linhas; só entra se fechar no centavo (saldo anterior + linhas = total).

import { useEffect, useMemo, useState } from 'react'
import { FileText, Loader2, Plus, Sparkles, Trash2 } from 'lucide-react'
import { useToast } from '@/hooks/use-toast'
import { cn } from '@/lib/utils'
import { centsToInput, formatCents, parseMoneyToCents } from '@/lib/money'
import { decodeOfx } from '@/lib/ofx'
import {
  KIND_LABEL,
  checkEquation,
  kindOf,
  parseCardCsv,
  parseCardOfx,
  type CardImportLine,
} from '@/lib/cardStatement'
import {
  fileToBase64,
  importCardStatement,
  parseStatementPdf,
  type StatementImport,
} from '@/services/financeCards'
import type { FinAccount, FinCardStatement } from '@/types/finance'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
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
import { primaryButtonClass } from '../shared'
import { serverError } from './cardShared'

type Source = StatementImport['source']

interface EditLine {
  date: string
  description: string
  amount: string // com sinal: "-50,00" é crédito
  last4: string
  currency?: string
  amount_original_cents?: number
}

const toEdit = (l: CardImportLine): EditLine => ({
  date: l.date,
  description: l.description,
  amount: (l.amount_cents < 0 ? '-' : '') + centsToInput(Math.abs(l.amount_cents)),
  last4: l.last4 || '',
  currency: l.currency,
  amount_original_cents: l.amount_original_cents,
})

const cents = (s: string) => parseMoneyToCents(String(s || '').trim()) ?? NaN

/** Vencimento sugerido pelo dia de vencimento do cartão, no mês que vem. */
function nextDue(account?: FinAccount) {
  const d = new Date()
  const day = account?.due_day || 10
  const due = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, Math.min(day, 28)))
  return due.toISOString().slice(0, 10)
}

export default function CardImportDialog({
  account,
  lastStatement,
  open,
  onClose,
  onImported,
}: {
  account?: FinAccount
  lastStatement?: FinCardStatement
  open: boolean
  onClose: () => void
  onImported: (statementId: string) => void
}) {
  const { toast } = useToast()
  const [source, setSource] = useState<Source>('PDF')
  const [file, setFile] = useState<File | null>(null)
  const [reading, setReading] = useState(false)
  const [saving, setSaving] = useState(false)
  const [due, setDue] = useState('')
  const [closing, setClosing] = useState('')
  const [previous, setPrevious] = useState('0,00')
  const [total, setTotal] = useState('')
  const [minimum, setMinimum] = useState('')
  const [settledOld, setSettledOld] = useState(true)
  const [lines, setLines] = useState<EditLine[]>([])
  const [notes, setNotes] = useState<string[]>([])

  useEffect(() => {
    if (!open) return
    setSource('PDF')
    setFile(null)
    // Próxima fatura: um mês depois da última importada (ou pelo dia de vencimento do cartão)
    if (lastStatement?.due_date) {
      const d = new Date(`${lastStatement.due_date.slice(0, 10)}T12:00:00Z`)
      d.setUTCMonth(d.getUTCMonth() + 1)
      setDue(d.toISOString().slice(0, 10))
    } else setDue(nextDue(account))
    setClosing('')
    setPrevious(lastStatement ? centsToInput(lastStatement.total_cents) : '0,00')
    setTotal('')
    setMinimum('')
    setSettledOld(true)
    setLines([])
    setNotes([])
  }, [open, account, lastStatement])

  const parsed = lines.map((l) => ({ ...l, cents: cents(l.amount) }))
  const bad = parsed.filter((l) => !/^\d{4}-\d{2}-\d{2}$/.test(l.date) || !l.cents || isNaN(l.cents))
  const eq = useMemo(
    () =>
      checkEquation(
        cents(previous) || 0,
        parsed.filter((l) => !isNaN(l.cents)).map((l) => ({ description: l.description, amount_cents: l.cents })),
        cents(total) || 0,
      ),
    // oxlint-disable-next-line react-hooks/exhaustive-deps
    [lines, previous, total],
  )
  const balanced = lines.length > 0 && bad.length === 0 && !isNaN(cents(total)) && eq.diff_cents === 0

  const readFile = async (f: File) => {
    setFile(f)
    setNotes([])
    try {
      if (source === 'PDF') {
        if (!account) return
        setReading(true)
        const r = await parseStatementPdf(account.id, await fileToBase64(f))
        if (r.due_date) setDue(r.due_date)
        if (r.closing_date) setClosing(r.closing_date)
        setPrevious(centsToInput(r.previous_balance_cents || 0).replace(/^/, r.previous_balance_cents < 0 ? '-' : ''))
        setTotal(centsToInput(r.total_cents || 0))
        setMinimum(r.minimum_cents ? centsToInput(r.minimum_cents) : '')
        setLines(
          r.lines.map((l) =>
            toEdit({
              ...l,
              currency: l.currency && l.currency !== 'BRL' ? l.currency : undefined,
              amount_original_cents: l.currency && l.currency !== 'BRL' ? l.amount_original_cents : undefined,
            }),
          ),
        )
        setNotes(r.notes ? [r.notes] : [])
      } else if (source === 'OFX') {
        const r = parseCardOfx(decodeOfx(await f.arrayBuffer()))
        setLines(r.lines.map(toEdit))
        if (r.balanceCents !== null) setTotal(centsToInput(Math.abs(r.balanceCents)))
        setNotes(['Confira o saldo anterior e o total com o PDF da fatura: o OFX nem sempre traz.'])
      } else if (source === 'CSV') {
        const r = parseCardCsv(await f.text())
        setLines(r.lines.map(toEdit))
        setNotes(r.errors.slice(0, 5))
      }
    } catch (err) {
      toast({
        title: 'Não foi possível ler o arquivo',
        description: serverError(err, 'Confira se é a fatura do cartão.'),
        variant: 'destructive',
      })
    } finally {
      setReading(false)
    }
  }

  const set = (i: number, patch: Partial<EditLine>) =>
    setLines((ls) => ls.map((l, j) => (j === i ? { ...l, ...patch } : l)))

  const submit = async () => {
    if (!account || !balanced) return
    setSaving(true)
    try {
      const r = await importCardStatement(
        {
          account_id: account.id,
          source,
          file_name: file?.name,
          due_date: due,
          closing_date: closing || undefined,
          previous_balance_cents: cents(previous) || 0,
          total_cents: cents(total),
          minimum_cents: cents(minimum) || 0,
          previous_settled_old: !lastStatement && settledOld,
          lines: parsed.map((l) => ({
            date: l.date,
            description: l.description.trim(),
            amount_cents: l.cents,
            ...(l.last4 ? { last4: l.last4 } : {}),
            ...(l.currency ? { currency: l.currency, amount_original_cents: l.amount_original_cents || 0 } : {}),
          })),
        },
        file,
      )
      toast({
        title: 'Fatura importada',
        description: `${r.counts.lines} linhas · ${r.counts.detailed} já detalhadas · ${r.counts.suggested} com sugestão${
          r.warnings.length ? ` · ${r.warnings.join(' ')}` : ''
        }`,
      })
      onImported(r.statement_id)
      onClose()
    } catch (err) {
      toast({ title: 'Não foi possível importar', description: serverError(err), variant: 'destructive' })
    } finally {
      setSaving(false)
    }
  }

  const label = 'text-xs font-semibold text-slate-600'
  const SOURCES: { value: Source; label: string }[] = [
    { value: 'PDF', label: 'PDF (a IA lê)' },
    { value: 'OFX', label: 'OFX' },
    { value: 'CSV', label: 'CSV' },
    { value: 'DIGITADA', label: 'Digitar' },
  ]

  return (
    <Dialog open={open} onOpenChange={(o) => !o && !saving && onClose()}>
      <DialogContent className="max-h-[94vh] overflow-y-auto rounded-xl sm:max-w-4xl">
        <DialogHeader>
          <DialogTitle>Importar fatura · {account?.name}</DialogTitle>
          <DialogDescription>
            A fatura só entra se fechar no centavo: saldo anterior + linhas = total. Cada compra
            depois é detalhada (categoria, centro de custo, rateio).
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          <div className="grid grid-cols-4 gap-1 rounded-lg bg-slate-100 p-1">
            {SOURCES.map((s) => (
              <button
                key={s.value}
                type="button"
                onClick={() => {
                  setSource(s.value)
                  setFile(null)
                }}
                className={cn(
                  'rounded-md py-2 text-[13px] font-semibold',
                  source === s.value ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-500',
                )}
              >
                {s.label}
              </button>
            ))}
          </div>

          {source !== 'DIGITADA' ? (
            <label className="flex cursor-pointer items-center gap-3 rounded-xl border border-dashed border-slate-300 p-4 text-sm text-slate-600 hover:bg-slate-50">
              {reading ? (
                <Loader2 className="h-5 w-5 animate-spin text-teal-700" />
              ) : source === 'PDF' ? (
                <Sparkles className="h-5 w-5 text-violet-600" />
              ) : (
                <FileText className="h-5 w-5 text-slate-500" />
              )}
              <span>
                {reading
                  ? 'A IA está lendo a fatura (pode levar até um minuto)…'
                  : file
                    ? file.name
                    : source === 'PDF'
                      ? 'Escolha o PDF da fatura. A IA lê o cabeçalho e todas as linhas; você confere antes de importar.'
                      : `Escolha o arquivo ${source} que o banco exporta.`}
              </span>
              <input
                type="file"
                className="hidden"
                accept={source === 'PDF' ? 'application/pdf' : source === 'OFX' ? '.ofx,.qfx' : '.csv,text/csv'}
                onChange={(e) => {
                  const f = e.target.files?.[0]
                  if (f) readFile(f)
                  e.target.value = ''
                }}
              />
            </label>
          ) : (
            <label className="flex cursor-pointer items-center gap-3 rounded-xl border border-dashed border-slate-300 p-3 text-sm text-slate-600">
              <FileText className="h-5 w-5 text-slate-500" />
              <span>{file ? file.name : 'Anexar o PDF da fatura (opcional, fica guardado com ela)'}</span>
              <input
                type="file"
                className="hidden"
                accept="application/pdf,image/*"
                onChange={(e) => setFile(e.target.files?.[0] || null)}
              />
            </label>
          )}

          {notes.length > 0 && (
            <ul className="space-y-1 rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-800">
              {notes.map((n, i) => (
                <li key={i}>{n}</li>
              ))}
            </ul>
          )}

          <div className="grid gap-3 sm:grid-cols-5">
            <div className="space-y-1">
              <Label className={label}>Vencimento</Label>
              <Input type="date" value={due} onChange={(e) => setDue(e.target.value)} className="h-10" />
            </div>
            <div className="space-y-1">
              <Label className={label}>Fechamento</Label>
              <Input type="date" value={closing} onChange={(e) => setClosing(e.target.value)} className="h-10" />
            </div>
            <div className="space-y-1">
              <Label className={label}>Saldo anterior</Label>
              <Input value={previous} onChange={(e) => setPrevious(e.target.value)} className="h-10 text-right" />
            </div>
            <div className="space-y-1">
              <Label className={label}>Total da fatura</Label>
              <Input value={total} onChange={(e) => setTotal(e.target.value)} className="h-10 text-right" />
            </div>
            <div className="space-y-1">
              <Label className={label}>Pagamento mínimo</Label>
              <Input value={minimum} onChange={(e) => setMinimum(e.target.value)} className="h-10 text-right" />
            </div>
          </div>
          {!lastStatement && (
            <label className="flex items-start gap-2 text-sm text-slate-700">
              <Checkbox checked={settledOld} onCheckedChange={(v) => setSettledOld(v === true)} />
              <span>
                É a primeira fatura deste cartão no LouvorFlow e a fatura anterior já foi paga e
                lançada do jeito antigo (como despesa no banco). Assim o saldo anterior não espera
                pagamento aqui.
              </span>
            </label>
          )}

          <div className="overflow-x-auto rounded-xl border border-slate-200">
            <table className="w-full text-sm">
              <thead className="bg-slate-50 text-xs text-slate-500">
                <tr>
                  <th className="px-2 py-2 text-left font-semibold">Data</th>
                  <th className="px-2 py-2 text-left font-semibold">Descrição</th>
                  <th className="px-2 py-2 text-left font-semibold">Final</th>
                  <th className="px-2 py-2 text-left font-semibold">Tipo</th>
                  <th className="px-2 py-2 text-right font-semibold">Valor</th>
                  <th className="w-8" />
                </tr>
              </thead>
              <tbody>
                {parsed.map((l, i) => (
                  <tr key={i} className="border-t border-slate-100">
                    <td className="px-1 py-1">
                      <Input type="date" value={l.date} onChange={(e) => set(i, { date: e.target.value })} className="h-8 w-36 text-xs" />
                    </td>
                    <td className="px-1 py-1">
                      <Input value={l.description} onChange={(e) => set(i, { description: e.target.value })} className="h-8 min-w-48 text-xs" />
                    </td>
                    <td className="px-1 py-1">
                      <Input
                        value={l.last4}
                        maxLength={4}
                        inputMode="numeric"
                        onChange={(e) => set(i, { last4: e.target.value.replace(/\D/g, '').slice(0, 4) })}
                        className="h-8 w-16 text-xs"
                      />
                    </td>
                    <td className="px-2 py-1 text-xs text-slate-500">
                      {isNaN(l.cents) ? '' : KIND_LABEL[kindOf(l.description, l.cents)]}
                      {l.currency ? ` · ${l.currency}` : ''}
                    </td>
                    <td className="px-1 py-1">
                      <Input
                        value={l.amount}
                        onChange={(e) => set(i, { amount: e.target.value })}
                        className={cn('h-8 w-28 text-right text-xs tabular-nums', (isNaN(l.cents) || !l.cents) && 'border-rose-300')}
                      />
                    </td>
                    <td>
                      <Button variant="ghost" size="icon" className="h-8 w-8" aria-label="Tirar a linha" onClick={() => setLines((ls) => ls.filter((_, j) => j !== i))}>
                        <Trash2 className="h-3.5 w-3.5 text-slate-500" />
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            <div className="flex items-center justify-between border-t border-slate-100 px-2 py-2">
              <Button
                variant="ghost"
                size="sm"
                className="gap-1.5"
                onClick={() =>
                  setLines((ls) => [
                    ...ls,
                    { date: ls[ls.length - 1]?.date || '', description: '', amount: '', last4: ls[ls.length - 1]?.last4 || '' },
                  ])
                }
              >
                <Plus className="h-4 w-4" /> Linha
              </Button>
              <span className="text-xs text-slate-500">
                Compra positiva; pagamento, estorno e crédito com sinal de menos (ex.: -50,00).
              </span>
            </div>
          </div>

          <div
            className={cn(
              'grid gap-2 rounded-xl p-3 text-sm sm:grid-cols-6',
              balanced ? 'bg-emerald-50 text-emerald-900' : 'bg-slate-50 text-slate-700',
            )}
          >
            <div>
              <div className="text-xs opacity-70">Saldo anterior</div>
              {formatCents(cents(previous) || 0)}
            </div>
            <div>
              <div className="text-xs opacity-70">Pagamentos</div>−{formatCents(eq.payments_cents)}
            </div>
            <div>
              <div className="text-xs opacity-70">Compras</div>
              {formatCents(eq.purchases_cents)}
            </div>
            <div>
              <div className="text-xs opacity-70">Créditos</div>−{formatCents(eq.credits_cents)}
            </div>
            <div>
              <div className="text-xs opacity-70">Encargos</div>
              {formatCents(eq.charges_cents)}
            </div>
            <div className="font-semibold">
              <div className="text-xs font-normal opacity-70">= Total pelas linhas</div>
              {formatCents(eq.expected_total_cents)}
            </div>
            <div className="sm:col-span-6 text-sm font-semibold">
              {lines.length === 0
                ? 'Leia o arquivo ou digite as linhas.'
                : bad.length
                  ? `${bad.length} linha(s) com data ou valor faltando.`
                  : eq.diff_cents === 0
                    ? 'Fecha no centavo com o total da fatura.'
                    : `Não fecha: diferença de ${formatCents(eq.diff_cents)} para o total. Confira se faltou alguma linha.`}
            </div>
          </div>
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={saving}>
            Cancelar
          </Button>
          <Button className={primaryButtonClass} disabled={!balanced || saving || !due} onClick={submit}>
            {saving && <Loader2 className="h-4 w-4 animate-spin" />}
            Importar {lines.length} linhas
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
