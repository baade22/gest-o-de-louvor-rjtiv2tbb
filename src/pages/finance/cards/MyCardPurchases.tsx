// Minhas compras no cartão da igreja (portador): lançar a compra na hora, com a foto do
import { MoneyEcho } from '@/components/MoneyEcho'
// comprovante, e acompanhar o que a tesouraria fez com ela. Quando a fatura chega, a compra se
// liga sozinha à linha da fatura.

import { useCallback, useEffect, useState } from 'react'
import { Camera, Loader2, Paperclip, Plus, Trash2 } from 'lucide-react'
import pb from '@/lib/pocketbase/client'
import { useAuth } from '@/contexts/AuthContext'
import { useToast } from '@/hooks/use-toast'
import { cn } from '@/lib/utils'
import { formatCents, parseMoneyToCents } from '@/lib/money'
import { brtDay } from '@/lib/bankStatement'
import {
  attachReceipt,
  capturePurchase,
  dropCapture,
  justifyNoReceipt,
  listMyCardLines,
  openCardFile,
} from '@/services/financeCards'
import type { FinCard, FinCardLine } from '@/types/finance'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { PageHeader, cardClass, primaryButtonClass, shortDate } from '../shared'
import { useFinanceLookups } from '../useFinanceLookups'
import { LineStatusBadge, Money, serverError } from './cardShared'

const NONE = '__none__'

export default function MyCardPurchases() {
  const { currentChurch, user } = useAuth()
  const churchId = currentChurch?.id || ''
  const { toast } = useToast()
  const { lookups } = useFinanceLookups(churchId)
  const [cards, setCards] = useState<FinCard[]>([])
  const [lines, setLines] = useState<FinCardLine[]>([])
  const [loading, setLoading] = useState(true)
  const [cardId, setCardId] = useState('')
  const [date, setDate] = useState(brtDay(new Date().toISOString()))
  const [amount, setAmount] = useState('')
  const [description, setDescription] = useState('')
  const [categoryId, setCategoryId] = useState('')
  const [file, setFile] = useState<File | null>(null)
  const [saving, setSaving] = useState(false)
  const [busy, setBusy] = useState('')
  const [justify, setJustify] = useState<{ id: string; text: string } | null>(null)

  const load = useCallback(async () => {
    if (!user?.id) return
    try {
      const [c, l] = await Promise.all([
        pb.collection('fin_cards').getFullList<FinCard>({
          filter: pb.filter('holder_user_id = {:u} && is_active = true', { u: user.id }),
        }),
        listMyCardLines(user.id),
      ])
      setCards(c)
      setLines(l)
      if (c.length && !cardId) setCardId(c[0].id)
    } catch (err) {
      toast({ title: 'Não foi possível carregar', description: serverError(err), variant: 'destructive' })
    } finally {
      setLoading(false)
    }
  }, [user?.id, cardId, toast])

  useEffect(() => {
    load()
  }, [load])

  const submit = async () => {
    const cents = parseMoneyToCents(amount)
    if (!cardId || !cents || cents <= 0 || !description.trim()) {
      toast({ title: 'Informe o cartão, o valor e o que foi comprado', variant: 'destructive' })
      return
    }
    setSaving(true)
    try {
      await capturePurchase(
        {
          card_id: cardId,
          date,
          amount_cents: cents,
          description: description.trim(),
          ...(categoryId ? { splits: [{ category_id: categoryId, amount_cents: cents }] } : {}),
        },
        file,
      )
      toast({ title: 'Compra lançada', description: 'Quando a fatura chegar, ela se liga sozinha.' })
      setAmount('')
      setDescription('')
      setCategoryId('')
      setFile(null)
      await load()
    } catch (err) {
      toast({ title: 'Não foi possível lançar', description: serverError(err), variant: 'destructive' })
    } finally {
      setSaving(false)
    }
  }

  const run = async (id: string, fn: () => Promise<unknown>, done: string) => {
    setBusy(id)
    try {
      await fn()
      toast({ title: done })
      await load()
    } catch (err) {
      toast({ title: 'Não deu certo', description: serverError(err), variant: 'destructive' })
    } finally {
      setBusy('')
    }
  }

  const pick = (line: FinCardLine) => {
    const input = document.createElement('input')
    input.type = 'file'
    input.accept = 'image/*,application/pdf'
    input.onchange = () => {
      const f = input.files?.[0]
      if (f) run(line.id, () => attachReceipt(line.id, f), 'Comprovante anexado')
    }
    input.click()
  }

  const categories = lookups.categories.filter((c) => c.is_active && c.direction === 'SAIDA')
  const label = 'text-xs font-semibold text-slate-600'

  return (
    <div className="mx-auto max-w-3xl space-y-5 p-4 md:p-6">
      <PageHeader
        title="Minhas compras no cartão"
        subtitle="Lance a compra assim que pagar, com a foto do comprovante. A tesouraria confere quando a fatura chegar."
      />

      {!loading && cards.length === 0 ? (
        <div className={cn(cardClass, 'p-6 text-sm text-slate-500')}>
          Nenhum cartão da igreja está com você. Se você usa um, peça ao tesoureiro para te colocar
          como portador no cadastro do cartão.
        </div>
      ) : (
        <div className={cn(cardClass, 'space-y-3 p-4')}>
          <div className="grid gap-3 sm:grid-cols-3">
            <div className="space-y-1">
              <Label className={label}>Cartão</Label>
              <Select value={cardId} onValueChange={setCardId}>
                <SelectTrigger className="h-10">
                  <SelectValue placeholder="Escolha" />
                </SelectTrigger>
                <SelectContent>
                  {cards.map((c) => (
                    <SelectItem key={c.id} value={c.id}>
                      Final {c.last4} {c.holder_name ? `· ${c.holder_name}` : ''}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1">
              <Label className={label}>Data</Label>
              <Input type="date" value={date} onChange={(e) => setDate(e.target.value)} className="h-10" />
            </div>
            <div className="space-y-1">
              <Label className={label}>Valor</Label>
              <Input inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="0,00" className="h-10" />
              <MoneyEcho value={amount} />
            </div>
          </div>
          <div className="space-y-1">
            <Label className={label}>O que foi comprado</Label>
            <Input value={description} onChange={(e) => setDescription(e.target.value)} placeholder="Ex.: lanche do ensaio no Atacadão" />
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1">
              <Label className={label}>Categoria (se souber)</Label>
              <Select value={categoryId || NONE} onValueChange={(v) => setCategoryId(v === NONE ? '' : v)}>
                <SelectTrigger className="h-10">
                  <SelectValue placeholder="A tesouraria escolhe" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={NONE}>A tesouraria escolhe</SelectItem>
                  {categories.map((c) => (
                    <SelectItem key={c.id} value={c.id}>
                      {c.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <label className="flex cursor-pointer items-center gap-2 self-end rounded-lg border border-dashed border-slate-300 px-3 py-2.5 text-sm text-slate-600">
              <Camera className="h-4 w-4" />
              <span className="truncate">{file ? file.name : 'Foto do comprovante'}</span>
              <input type="file" accept="image/*,application/pdf" capture="environment" className="hidden" onChange={(e) => setFile(e.target.files?.[0] || null)} />
            </label>
          </div>
          <Button className={cn(primaryButtonClass, 'w-full sm:w-auto')} onClick={submit} disabled={saving}>
            {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />}
            Lançar compra
          </Button>
        </div>
      )}

      <div className={cn(cardClass, 'divide-y divide-slate-100')}>
        {lines.length === 0 && !loading && <p className="p-6 text-center text-sm text-slate-500">Nenhuma compra ainda.</p>}
        {lines.map((l) => (
          <div key={l.id} className="flex flex-wrap items-center gap-2 px-4 py-3 text-sm">
            <span className="w-16 text-xs text-slate-500">{shortDate(l.date)}</span>
            <div className="min-w-0 flex-1">
              <div className="truncate font-medium">{l.description}</div>
              <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-xs text-slate-500">
                <LineStatusBadge line={l} />
                {l.attachment ? (
                  <button className="inline-flex items-center gap-0.5 text-teal-700" onClick={() => openCardFile(l, l.attachment)}>
                    <Paperclip className="h-3 w-3" /> comprovante
                  </button>
                ) : l.no_receipt_reason ? (
                  <span>sem comprovante: {l.no_receipt_reason}</span>
                ) : l.amount_cents > 0 && l.status !== 'CONTESTADA' ? (
                  <span className="text-amber-700">sem comprovante</span>
                ) : null}
              </div>
            </div>
            <Money cents={l.amount_cents} className="font-semibold" />
            {!l.attachment && l.amount_cents > 0 && l.status !== 'CONTESTADA' && (
              <Button size="sm" variant="outline" className="h-8" disabled={busy === l.id} onClick={() => pick(l)}>
                Anexar
              </Button>
            )}
            {!l.attachment && !l.no_receipt_reason && l.amount_cents > 0 && l.status !== 'CONTESTADA' && (
              <Button
                size="sm"
                variant="ghost"
                className="h-8"
                onClick={() => setJustify({ id: l.id, text: '' })}
              >
                Sem comprovante
              </Button>
            )}
            {justify?.id === l.id && (
              <div className="flex w-full gap-2">
                <Input
                  autoFocus
                  value={justify.text}
                  onChange={(e) => setJustify({ id: l.id, text: e.target.value })}
                  placeholder="Por que não há comprovante?"
                  className="h-9"
                />
                <Button
                  size="sm"
                  className="h-9"
                  disabled={justify.text.trim().length < 5}
                  onClick={() => {
                    const text = justify.text.trim()
                    setJustify(null)
                    run(l.id, () => justifyNoReceipt(l.id, text), 'Motivo guardado')
                  }}
                >
                  Guardar
                </Button>
              </div>
            )}
            {l.status === 'AGUARDANDO' && (
              <Button size="icon" variant="ghost" className="h-8 w-8" aria-label="Apagar" disabled={busy === l.id} onClick={() => run(l.id, () => dropCapture(l.id), 'Compra apagada')}>
                <Trash2 className="h-4 w-4 text-slate-500" />
              </Button>
            )}
          </div>
        ))}
      </div>
      <p className="text-xs text-slate-500">Total lançado: {formatCents(lines.reduce((a, l) => a + l.amount_cents, 0))}</p>
    </div>
  )
}
