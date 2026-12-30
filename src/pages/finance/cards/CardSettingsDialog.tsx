// Cadastro do cartão de crédito: a conta do cartão (fechamento, vencimento, conta que paga,
// política de comprovante e aprovação, categorias dos encargos) e os portadores (titular,
// adicionais e virtuais, só com os 4 últimos números).

import { useEffect, useState } from 'react'
import { Loader2, Plus } from 'lucide-react'
import { useToast } from '@/hooks/use-toast'
import { centsToInput, parseMoneyToCents } from '@/lib/money'
import { saveRegistry } from '@/services/finance'
import { listMembersForCards, saveCard, type CardMemberOption } from '@/services/financeCards'
import type { FinAccount, FinCard } from '@/types/finance'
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
import { primaryButtonClass } from '../shared'
import type { FinanceLookups } from '../TransactionSheet'
import { serverError } from './cardShared'

const NONE = '__none__'

interface Holder {
  id?: string
  last4: string
  kind: FinCard['kind']
  holder_name: string
  holder_user_id: string
  is_active: boolean
}

export default function CardSettingsDialog({
  churchId,
  account,
  open,
  lookups,
  cards,
  onClose,
  onSaved,
}: {
  churchId: string
  account: FinAccount | null
  open: boolean
  lookups: FinanceLookups
  cards: FinCard[]
  onClose: () => void
  onSaved: (accountId?: string) => void
}) {
  const { toast } = useToast()
  const [name, setName] = useState('')
  const [brand, setBrand] = useState('')
  const [closingDay, setClosingDay] = useState('')
  const [dueDay, setDueDay] = useState('')
  const [payAccount, setPayAccount] = useState('')
  const [autodebit, setAutodebit] = useState(false)
  const [limit, setLimit] = useState('')
  const [receipt, setReceipt] = useState('50,00')
  const [approval, setApproval] = useState('1.000,00')
  const [cats, setCats] = useState<Record<string, string>>({})
  const [holders, setHolders] = useState<Holder[]>([])
  const [members, setMembers] = useState<CardMemberOption[]>([])
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    if (!open) return
    setName(account?.name || '')
    setBrand(account?.card_brand || '')
    setClosingDay(account?.closing_day ? String(account.closing_day) : '')
    setDueDay(account?.due_day ? String(account.due_day) : '')
    setPayAccount(account?.pay_account_id || '')
    setAutodebit(Boolean(account?.autodebit))
    setLimit(account?.credit_limit_cents ? centsToInput(account.credit_limit_cents) : '')
    setReceipt(account ? centsToInput(account.receipt_required_above_cents || 0) : '50,00')
    setApproval(account ? centsToInput(account.approval_above_cents || 0) : '1.000,00')
    setCats({
      card_fee_category_id: account?.card_fee_category_id || '',
      card_interest_category_id: account?.card_interest_category_id || '',
      card_iof_category_id: account?.card_iof_category_id || '',
      card_cashback_category_id: account?.card_cashback_category_id || '',
    })
    setHolders(
      cards
        .filter((c) => account && c.account_id === account.id)
        .map((c) => ({
          id: c.id,
          last4: c.last4,
          kind: c.kind,
          holder_name: c.holder_name || '',
          holder_user_id: c.holder_user_id || '',
          is_active: c.is_active,
        })),
    )
    listMembersForCards(churchId).then(setMembers).catch(() => setMembers([]))
  }, [open, account, cards, churchId])

  const banks = lookups.accounts.filter((a) => a.is_active && a.kind !== 'CARTAO' && a.kind !== 'CAIXA')
  const expense = lookups.categories.filter((c) => c.is_active && c.direction === 'SAIDA')
  const income = lookups.categories.filter((c) => c.is_active && c.direction === 'ENTRADA')

  const day = (s: string) => {
    const n = parseInt(s, 10)
    return n >= 1 && n <= 31 ? n : null
  }

  const submit = async () => {
    if (!name.trim()) {
      toast({ title: 'Dê um nome ao cartão', variant: 'destructive' })
      return
    }
    for (const h of holders) {
      if (!/^\d{4}$/.test(h.last4)) {
        toast({ title: 'Use os 4 últimos números de cada cartão', variant: 'destructive' })
        return
      }
    }
    setSaving(true)
    try {
      const data: Record<string, unknown> = {
        name: name.trim(),
        kind: 'CARTAO',
        card_brand: brand.trim(),
        closing_day: day(closingDay),
        due_day: day(dueDay),
        pay_account_id: payAccount,
        autodebit,
        credit_limit_cents: parseMoneyToCents(limit) || 0,
        receipt_required_above_cents: parseMoneyToCents(receipt) || 0,
        approval_above_cents: parseMoneyToCents(approval) || 0,
        ...cats,
      }
      const saved = await saveRegistry<FinAccount>('fin_accounts', churchId, data, account?.id)
      for (const h of holders) {
        await saveCard(churchId, {
          id: h.id,
          account_id: saved.id,
          last4: h.last4,
          kind: h.kind,
          holder_name: h.holder_name.trim(),
          holder_user_id: h.holder_user_id,
          is_active: h.is_active,
        })
      }
      toast({ title: 'Cartão salvo' })
      onSaved(saved.id)
      onClose()
    } catch (err) {
      toast({ title: 'Não foi possível salvar', description: serverError(err, 'Confira os campos.'), variant: 'destructive' })
    } finally {
      setSaving(false)
    }
  }

  const label = 'text-xs font-semibold text-slate-600'
  const catSelect = (key: string, title: string, list = expense) => (
    <div className="space-y-1">
      <Label className={label}>{title}</Label>
      <Select value={cats[key] || NONE} onValueChange={(v) => setCats((c) => ({ ...c, [key]: v === NONE ? '' : v }))}>
        <SelectTrigger className="h-9 rounded-lg text-sm">
          <SelectValue placeholder="Escolha" />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value={NONE}>Detalhar à mão</SelectItem>
          {list.map((c) => (
            <SelectItem key={c.id} value={c.id}>
              {c.name}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  )

  return (
    <Dialog open={open} onOpenChange={(o) => !o && !saving && onClose()}>
      <DialogContent className="max-h-[92vh] overflow-y-auto rounded-xl sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>{account ? `Configurar ${account.name}` : 'Novo cartão de crédito'}</DialogTitle>
          <DialogDescription>
            Guarde só os 4 últimos números de cada cartão. Nunca o número inteiro, a validade ou o
            código de segurança.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-3">
            <div className="space-y-1 sm:col-span-2">
              <Label className={label}>Nome</Label>
              <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="Cartão Bradesco Visa" />
            </div>
            <div className="space-y-1">
              <Label className={label}>Bandeira</Label>
              <Input value={brand} onChange={(e) => setBrand(e.target.value)} placeholder="Visa" />
            </div>
            <div className="space-y-1">
              <Label className={label}>Dia do fechamento</Label>
              <Input inputMode="numeric" value={closingDay} onChange={(e) => setClosingDay(e.target.value)} />
            </div>
            <div className="space-y-1">
              <Label className={label}>Dia do vencimento</Label>
              <Input inputMode="numeric" value={dueDay} onChange={(e) => setDueDay(e.target.value)} />
            </div>
            <div className="space-y-1">
              <Label className={label}>Limite</Label>
              <Input value={limit} onChange={(e) => setLimit(e.target.value)} placeholder="0,00" />
            </div>
            <div className="space-y-1 sm:col-span-2">
              <Label className={label}>Conta que paga a fatura</Label>
              <Select value={payAccount || NONE} onValueChange={(v) => setPayAccount(v === NONE ? '' : v)}>
                <SelectTrigger className="h-10 rounded-lg">
                  <SelectValue placeholder="Escolha a conta" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={NONE}>Escolher na hora</SelectItem>
                  {banks.map((a) => (
                    <SelectItem key={a.id} value={a.id}>
                      {a.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <label className="flex items-end gap-2 pb-2 text-sm">
              <Checkbox checked={autodebit} onCheckedChange={(v) => setAutodebit(v === true)} />
              Débito automático
            </label>
          </div>

          <div className="grid gap-3 rounded-xl bg-slate-50 p-3 sm:grid-cols-2">
            <div className="space-y-1">
              <Label className={label}>Pedir comprovante a partir de</Label>
              <Input value={receipt} onChange={(e) => setReceipt(e.target.value)} />
              <p className="text-xs text-slate-500">0 = não pede. Sem comprovante, é preciso dizer o motivo.</p>
            </div>
            <div className="space-y-1">
              <Label className={label}>Pedir aprovação a partir de</Label>
              <Input value={approval} onChange={(e) => setApproval(e.target.value)} />
              <p className="text-xs text-slate-500">Parcelado conta o total. Quem usou o cartão não aprova a própria compra.</p>
            </div>
          </div>

          <div className="space-y-2">
            <div className="text-sm font-semibold text-slate-800">Encargos que entram já detalhados</div>
            <div className="grid gap-3 sm:grid-cols-2">
              {catSelect('card_fee_category_id', 'Anuidade e tarifas')}
              {catSelect('card_interest_category_id', 'Juros e multa')}
              {catSelect('card_iof_category_id', 'IOF')}
              {catSelect('card_cashback_category_id', 'Cashback e pontos', [...income, ...expense])}
            </div>
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <div className="text-sm font-semibold text-slate-800">Portadores</div>
              <Button
                variant="outline"
                size="sm"
                className="gap-1.5"
                onClick={() =>
                  setHolders((hs) => [
                    ...hs,
                    { last4: '', kind: hs.length ? 'ADICIONAL' : 'TITULAR', holder_name: '', holder_user_id: '', is_active: true },
                  ])
                }
              >
                <Plus className="h-4 w-4" /> Cartão
              </Button>
            </div>
            {holders.length === 0 && (
              <p className="text-xs text-slate-500">
                Cadastre cada cartão físico ou virtual: assim a fatura mostra de quem é cada compra e
                o portador lança as próprias compras com a foto do comprovante.
              </p>
            )}
            {holders.map((h, i) => {
              const set = (patch: Partial<Holder>) =>
                setHolders((hs) => hs.map((x, j) => (j === i ? { ...x, ...patch } : x)))
              return (
                <div key={i} className="grid items-center gap-2 rounded-lg border border-slate-200 p-2 sm:grid-cols-[80px_120px_1fr_1fr_auto]">
                  <Input
                    value={h.last4}
                    maxLength={4}
                    inputMode="numeric"
                    placeholder="Final"
                    onChange={(e) => set({ last4: e.target.value.replace(/\D/g, '').slice(0, 4) })}
                  />
                  <Select value={h.kind} onValueChange={(v) => set({ kind: v as Holder['kind'] })}>
                    <SelectTrigger className="h-10">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="TITULAR">Titular</SelectItem>
                      <SelectItem value="ADICIONAL">Adicional</SelectItem>
                      <SelectItem value="VIRTUAL">Virtual</SelectItem>
                    </SelectContent>
                  </Select>
                  <Input value={h.holder_name} placeholder="Nome no cartão" onChange={(e) => set({ holder_name: e.target.value })} />
                  <Select value={h.holder_user_id || NONE} onValueChange={(v) => set({ holder_user_id: v === NONE ? '' : v })}>
                    <SelectTrigger className="h-10">
                      <SelectValue placeholder="Quem usa no sistema" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value={NONE}>Ninguém lança pelo sistema</SelectItem>
                      {members.map((m) => (
                        <SelectItem key={m.id} value={m.user_id}>
                          {m.display_name || 'Sem nome'}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  <label className="flex items-center gap-1.5 text-xs text-slate-600">
                    <Checkbox checked={h.is_active} onCheckedChange={(v) => set({ is_active: v === true })} />
                    Ativo
                  </label>
                </div>
              )
            })}
            {holders.some((h) => h.holder_user_id) && (
              <p className="text-xs text-slate-500">
                Quem usa o cartão precisa ter no perfil de acesso a opção “Usar um cartão” em
                Financeiro › Cartões de crédito.
              </p>
            )}
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={saving}>
            Cancelar
          </Button>
          <Button className={primaryButtonClass} onClick={submit} disabled={saving}>
            {saving && <Loader2 className="h-4 w-4 animate-spin" />}
            Salvar cartão
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
