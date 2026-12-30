// Detalhar uma linha da fatura do cartão: uma ou mais partes (rateio), cada uma com
// categoria, centro de custo, campanha e fornecedor. As partes somam o valor da linha.
// Linha já paga: só a classificação muda (os valores ficam travados).

import { useEffect, useMemo, useState } from 'react'
import { Loader2, Plus, Trash2 } from 'lucide-react'
import { useToast } from '@/hooks/use-toast'
import { cn } from '@/lib/utils'
import { centsToInput, formatCents, parseMoneyToCents } from '@/lib/money'
import { checkSplits, splitEvenly } from '@/lib/cardStatement'
import { detailLine, listSplitsOfLine } from '@/services/financeCards'
import { saveRegistry } from '@/services/finance'
import type { CardSplitDraft, FinCardLine, FinSupplier } from '@/types/finance'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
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
import { SearchPicker, primaryButtonClass, shortDate } from '../shared'
import type { FinanceLookups } from '../TransactionSheet'
import { KindBadge, serverError, suggestionOf } from './cardShared'

const NONE = '__none__'

interface Row {
  category_id: string
  cost_center_id: string
  campaign_id: string
  supplier_id: string
  description: string
  amount: string // texto do campo, sem sinal
}

const toRow = (s: Partial<CardSplitDraft>): Row => ({
  category_id: s.category_id || '',
  cost_center_id: s.cost_center_id || '',
  campaign_id: s.campaign_id || '',
  supplier_id: s.supplier_id || '',
  description: s.description || '',
  amount: centsToInput(Math.abs(s.amount_cents || 0)),
})

export default function CardLineDialog({
  line,
  churchId,
  lookups,
  onLookupsChanged,
  onClose,
  onSaved,
}: {
  line: FinCardLine | null
  churchId: string
  lookups: FinanceLookups
  onLookupsChanged: () => void
  onClose: () => void
  onSaved: () => void
}) {
  const { toast } = useToast()
  const [rows, setRows] = useState<Row[]>([])
  const [locked, setLocked] = useState(false)
  const [saveRule, setSaveRule] = useState(true)
  const [asset, setAsset] = useState(false)
  const [plan, setPlan] = useState(true)
  const [saving, setSaving] = useState(false)
  const [loading, setLoading] = useState(false)
  const sign = (line?.amount_cents || 0) < 0 ? -1 : 1
  const abs = Math.abs(line?.amount_cents || 0)

  useEffect(() => {
    if (!line) return
    setAsset(Boolean(line.is_asset))
    setPlan(true)
    setSaveRule(true)
    setLoading(true)
    listSplitsOfLine(line.id)
      .then((splits) => {
        if (splits.length) {
          setRows(splits.map((s) => toRow(s)))
          setLocked(splits.some((s) => s.paid_cents > 0))
        } else {
          const sug = suggestionOf(line)
          setRows(sug.length ? sug.map(toRow) : [toRow({ amount_cents: abs })])
          setLocked(false)
        }
      })
      .catch(() => setRows([toRow({ amount_cents: abs })]))
      .finally(() => setLoading(false))
    // oxlint-disable-next-line react-hooks/exhaustive-deps
  }, [line])

  // Estorno e crédito usam a categoria de despesa da compra (descontam a despesa); cashback
  // e crédito que não é estorno podem ir para uma categoria de entrada
  const categories = useMemo(() => {
    const out = lookups.categories.filter((c) => c.is_active && c.direction === 'SAIDA')
    if (sign < 0)
      out.push(...lookups.categories.filter((c) => c.is_active && c.direction === 'ENTRADA'))
    return out
  }, [lookups.categories, sign])
  const centers = lookups.costCenters.filter((c) => c.is_active)
  const campaigns = (lookups.campaigns || []).filter((c) => c.status === 'ATIVA')
  const suppliers = lookups.suppliers
    .filter((s) => s.is_active)
    .map((s) => ({ id: s.id, label: s.name, hint: s.document }))

  const cents = rows.map((r) => parseMoneyToCents(r.amount) || 0)
  const sum = cents.reduce((a, b) => a + b, 0)
  const left = abs - sum

  const set = (i: number, patch: Partial<Row>) =>
    setRows((rs) => rs.map((r, j) => (j === i ? { ...r, ...patch } : r)))
  const evenly = () => {
    const parts = splitEvenly(abs, rows.length)
    setRows((rs) => rs.map((r, i) => ({ ...r, amount: centsToInput(parts[i]) })))
  }

  const createSupplier = async (name: string) => {
    const s = await saveRegistry<FinSupplier>('fin_suppliers', churchId, { name })
    onLookupsChanged()
    return s.id
  }

  const submit = async () => {
    if (!line) return
    const splits: CardSplitDraft[] = rows.map((r, i) => ({
      category_id: r.category_id,
      cost_center_id: r.cost_center_id,
      campaign_id: r.campaign_id,
      supplier_id: r.supplier_id,
      description: r.description.trim(),
      amount_cents: sign * cents[i],
    }))
    const msg = checkSplits(line.amount_cents, splits)
    if (msg) {
      toast({ title: 'Confira o detalhamento', description: msg, variant: 'destructive' })
      return
    }
    setSaving(true)
    try {
      await detailLine(line.id, splits, {
        is_asset: asset,
        save_rule: splits.length === 1 && saveRule,
        plan: line.plan_pending ? plan : undefined,
      })
      toast({ title: 'Compra detalhada' })
      onSaved()
      onClose()
    } catch (err) {
      toast({
        title: 'Não foi possível detalhar',
        description: serverError(err),
        variant: 'destructive',
      })
    } finally {
      setSaving(false)
    }
  }

  const label = 'text-xs font-semibold text-slate-600'

  return (
    <Dialog open={Boolean(line)} onOpenChange={(o) => !o && !saving && onClose()}>
      <DialogContent className="max-h-[92vh] overflow-y-auto rounded-xl sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle className="flex flex-wrap items-center gap-2">
            Detalhar {formatCents(line?.amount_cents || 0)}
            {line && <KindBadge line={line} />}
          </DialogTitle>
          <DialogDescription>
            {line &&
              `${shortDate(line.date, true)} · ${line.description}${line.last4 ? ` · final ${line.last4}` : ''}${
                line.currency ? ` · ${line.currency} ${centsToInput(line.amount_original_cents || 0)}` : ''
              }`}
          </DialogDescription>
        </DialogHeader>

        {loading ? (
          <div className="flex justify-center py-10">
            <Loader2 className="h-5 w-5 animate-spin text-slate-500" />
          </div>
        ) : (
          <div className="space-y-3">
            {locked && (
              <p className="rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-800">
                Esta compra já foi paga e lançada. Dá para trocar a categoria, o centro de custo, a
                campanha e o fornecedor; os valores das partes ficam como estão.
              </p>
            )}
            {rows.map((r, i) => (
              <div key={i} className="space-y-2 rounded-xl border border-slate-200 p-3">
                <div className="grid gap-2 sm:grid-cols-[1fr_140px]">
                  <div className="space-y-1">
                    <Label className={label}>Categoria</Label>
                    <Select value={r.category_id} onValueChange={(v) => set(i, { category_id: v })}>
                      <SelectTrigger className="h-10 rounded-lg">
                        <SelectValue placeholder="Escolha a categoria" />
                      </SelectTrigger>
                      <SelectContent>
                        {categories.map((c) => (
                          <SelectItem key={c.id} value={c.id}>
                            {c.name}
                            {c.direction === 'ENTRADA' ? ' (entrada)' : ''}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="space-y-1">
                    <Label className={label}>Valor</Label>
                    <Input
                      inputMode="decimal"
                      value={r.amount}
                      disabled={locked}
                      onChange={(e) => set(i, { amount: e.target.value })}
                      className="h-10 rounded-lg text-right tabular-nums"
                    />
                  </div>
                </div>
                <div className="grid gap-2 sm:grid-cols-3">
                  <Select
                    value={r.cost_center_id || NONE}
                    onValueChange={(v) => set(i, { cost_center_id: v === NONE ? '' : v })}
                  >
                    <SelectTrigger className="h-9 rounded-lg text-sm">
                      <SelectValue placeholder="Centro de custo" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value={NONE}>Sem centro de custo</SelectItem>
                      {centers.map((c) => (
                        <SelectItem key={c.id} value={c.id}>
                          {c.name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  <Select
                    value={r.campaign_id || NONE}
                    onValueChange={(v) => set(i, { campaign_id: v === NONE ? '' : v })}
                  >
                    <SelectTrigger className="h-9 rounded-lg text-sm">
                      <SelectValue placeholder="Campanha" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value={NONE}>Sem campanha</SelectItem>
                      {campaigns.map((c) => (
                        <SelectItem key={c.id} value={c.id}>
                          {c.name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  <SearchPicker
                    value={r.supplier_id}
                    options={suppliers}
                    onChange={(v) => set(i, { supplier_id: v })}
                    placeholder="Fornecedor"
                    onCreate={createSupplier}
                  />
                </div>
                <div className="flex gap-2">
                  <Input
                    value={r.description}
                    onChange={(e) => set(i, { description: e.target.value })}
                    placeholder="O que foi (opcional)"
                    className="h-9 rounded-lg text-sm"
                  />
                  {rows.length > 1 && !locked && (
                    <Button
                      variant="ghost"
                      size="icon"
                      aria-label="Tirar esta parte"
                      onClick={() => setRows((rs) => rs.filter((_, j) => j !== i))}
                    >
                      <Trash2 className="h-4 w-4 text-slate-500" />
                    </Button>
                  )}
                </div>
              </div>
            ))}

            {!locked && (
              <div className="flex flex-wrap items-center gap-2">
                <Button
                  variant="outline"
                  size="sm"
                  className="gap-1.5"
                  onClick={() =>
                    setRows((rs) => [...rs, toRow({ amount_cents: Math.max(0, left) })])
                  }
                >
                  <Plus className="h-4 w-4" /> Dividir em mais uma parte
                </Button>
                {rows.length > 1 && (
                  <Button variant="ghost" size="sm" onClick={evenly}>
                    Dividir igual
                  </Button>
                )}
                <span
                  className={cn(
                    'ml-auto text-sm font-semibold tabular-nums',
                    left === 0 ? 'text-emerald-700' : 'text-amber-700',
                  )}
                >
                  {left === 0
                    ? 'Fecha com a linha'
                    : left > 0
                      ? `Faltam ${formatCents(left)}`
                      : `Passou ${formatCents(-left)}`}
                </span>
              </div>
            )}

            <div className="space-y-2 border-t border-slate-100 pt-3 text-sm">
              {line?.plan_pending && (line.installments || 0) > 1 && (
                <label className="flex items-start gap-2">
                  <Checkbox checked={plan} onCheckedChange={(v) => setPlan(v === true)} />
                  <span>
                    Parcela {line.installment} de {line.installments}: as próximas parcelas desta
                    compra entram já detalhadas assim.
                  </span>
                </label>
              )}
              {rows.length === 1 && line?.statement_id && (
                <label className="flex items-start gap-2">
                  <Checkbox checked={saveRule} onCheckedChange={(v) => setSaveRule(v === true)} />
                  <span>
                    Lembrar para as próximas compras em “{line.merchant_norm || line.description}”
                    (vira sugestão; só entra sozinho se alguém ligar a regra).
                  </span>
                </label>
              )}
              <label className="flex items-start gap-2">
                <Checkbox checked={asset} onCheckedChange={(v) => setAsset(v === true)} />
                <span>É um bem durável da igreja (equipamento, móvel): avisar para o patrimônio.</span>
              </label>
            </div>
          </div>
        )}

        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={saving}>
            Cancelar
          </Button>
          <Button className={primaryButtonClass} onClick={submit} disabled={saving || loading}>
            {saving && <Loader2 className="h-4 w-4 animate-spin" />}
            Salvar detalhamento
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
