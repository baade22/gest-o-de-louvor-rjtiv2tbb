import { describe, expect, it } from 'vitest'
import {
  DEFAULT_PREFS,
  dueLabel,
  eventTodos,
  financeTodos,
  homeAreas,
  initialTab,
  loadPrefs,
  louvorTodos,
  membershipTodos,
  moveBlock,
  savePrefs,
  sortTodos,
  toggleBlock,
  visibleBlocks,
} from './home'

const keys = (list: string[]) => (prefix: string) => list.some((k) => k.startsWith(prefix + '.'))

class MemoryStorage {
  data: Record<string, string> = {}
  getItem(k: string) {
    return this.data[k] ?? null
  }
  setItem(k: string, v: string) {
    this.data[k] = v
  }
}

describe('homeAreas', () => {
  it('mostra só as áreas que o perfil libera', () => {
    expect(homeAreas(keys(['financeiro.painel.ver']))).toEqual(['financeiro'])
    expect(homeAreas(keys(['membresia.pessoas.ver', 'membresia.cadastros.ver']))).toEqual([
      'membresia',
    ])
    expect(homeAreas(keys(['louvor.minhas_escalas.ver']))).toEqual(['louvor'])
    expect(homeAreas(keys(['culto.som.ver']))).toEqual(['louvor'])
    expect(homeAreas(keys(['admin.site.ver']))).toEqual([])
  })
  it('MASTER vê todas, na ordem das abas', () => {
    expect(homeAreas(() => true)).toEqual(['louvor', 'membresia', 'eventos', 'financeiro'])
  })
})

describe('financeTodos', () => {
  const base = {
    today: '2026-12-26',
    bills: null,
    countsToApprove: null,
    pendingLines: null,
    receipts: null,
    objections: null,
  }
  it('sem acesso ou sem pendência, nada aparece', () => {
    expect(financeTodos(base)).toEqual([])
    expect(
      financeTodos({ ...base, bills: [], countsToApprove: [], pendingLines: {}, receipts: 0 }),
    ).toEqual([])
  })
  it('contas que vencem até amanhã, com o total do que falta', () => {
    const [t] = financeTodos({
      ...base,
      bills: [
        { description: 'Energia', due_date: '2026-12-26', left_cents: 81240 },
        { description: 'Internet', due_date: '2026-12-27', left_cents: 24000 },
        { description: 'Aluguel', due_date: '2027-01-02', left_cents: 230000 },
      ],
    })
    expect(t.level).toBe('danger')
    expect(t.title).toBe('2 contas vencem até amanhã')
    expect(t.detail).toContain('Energia, Internet')
    expect(t.detail).toContain('1.052,40')
    expect(t.when).toBe('vence hoje')
  })
  it('conta só de amanhã é aviso, não urgente', () => {
    const [t] = financeTodos({
      ...base,
      bills: [{ description: 'Internet', due_date: '2026-12-27', left_cents: 100 }],
    })
    expect(t.level).toBe('warn')
  })
  it('vencidas sem baixa', () => {
    const [t] = financeTodos({
      ...base,
      bills: [{ description: 'Água', due_date: '2026-12-20', left_cents: 100 }],
    })
    expect(t.title).toBe('1 conta vencida sem baixa')
    expect(t.when).toBe('venceu há 6 dias')
  })
  it('extrato a conciliar mostra quantidade por conta, nunca valor', () => {
    const [t] = financeTodos({ ...base, pendingLines: { Bradesco: 9, Cora: 5 } })
    expect(t.title).toBe('14 movimentos do extrato para conciliar')
    expect(t.detail).toContain('Bradesco 9 · Cora 5')
    expect(t.detail).not.toMatch(/R\$/)
  })
  it('contagem, comprovantes, ressalvas e mês sem fechar', () => {
    const todos = financeTodos({
      ...base,
      countsToApprove: [{ date: '2026-12-21 00:00:00.000Z' }],
      receipts: 2,
      objections: ['2026-11'],
      unclosed: '2026-11',
    })
    expect(todos.map((t) => t.id)).toEqual([
      'fin-counts',
      'fin-receipts',
      'fin-objections',
      'fin-closing',
    ])
    expect(todos[0].title).toBe('Contagem do culto de 21/12 para aprovar')
    expect(todos[0].level).toBe('warn')
    expect(todos[2].to).toBe('/financeiro/auditoria?mes=2026-11')
    expect(todos[3].title).toBe('Novembro ainda não foi fechado')
  })
})

describe('membershipTodos', () => {
  it('cadastro do QR parado há dias fica urgente', () => {
    const [t] = membershipTodos({
      today: '2026-12-26',
      signups: [{ created: '2026-12-22 10:00:00.000Z' }, { created: '2026-12-25 10:00:00.000Z' }],
      staleVisitors: null,
      visitorsWithoutOwner: null,
      incomplete: null,
      birthdaysToday: null,
    })
    expect(t.level).toBe('danger')
    expect(t.title).toBe('2 cadastros pelo QR esperando aprovação')
    expect(t.when).toBe('há 4 dias')
  })
  it('visitantes, fichas e aniversariantes', () => {
    const todos = membershipTodos({
      today: '2026-12-26',
      signups: [],
      staleVisitors: 6,
      visitorsWithoutOwner: 1,
      incomplete: 12,
      birthdaysToday: ['Rute', 'Paulo', 'Sofia', 'Ana'],
    })
    expect(todos.map((t) => t.id)).toEqual([
      'mem-stale',
      'mem-owner',
      'mem-incomplete',
      'mem-birthdays',
    ])
    expect(todos[3].detail).toBe('Rute, Paulo, Sofia e mais 1')
  })
})

describe('eventTodos e louvorTodos', () => {
  it('inscrições sem pagamento só de eventos que ainda vão acontecer', () => {
    const todos = eventTodos({
      today: '2026-12-26',
      events: [
        { id: 'a', title: 'Retiro', starts_on: '2027-02-14', registration_open: true, unpaid: 12 },
        { id: 'b', title: 'Passado', starts_on: '2026-12-01', registration_open: false, unpaid: 3 },
        { id: 'c', title: 'Pago', starts_on: '2027-01-10', registration_open: true, unpaid: 0 },
      ],
    })
    expect(todos).toHaveLength(1)
    expect(todos[0].title).toBe('12 inscrições sem pagamento: Retiro')
    expect(todos[0].level).toBe('info')
  })
  it('minha escala sem resposta e culto da semana com problema', () => {
    const todos = louvorTodos({
      today: '2026-12-26',
      myPending: [{ id: 's1', title: 'Culto de Celebração', date: '2026-12-28', role: 'Violão' }],
      upcoming: [
        { id: 'e1', title: 'Virada', date: '2026-12-31', totalMembers: 6, declined: 1, songs: 5 },
        { id: 'e2', title: 'Ok', date: '2026-12-28', totalMembers: 6, declined: 0, songs: 5 },
        { id: 'e3', title: 'Longe', date: '2027-01-20', totalMembers: 0, declined: 0, songs: 0 },
      ],
    })
    expect(todos.map((t) => t.id)).toEqual(['louvor-scale-s1', 'louvor-event-e1'])
    expect(todos[0].level).toBe('danger')
    expect(todos[0].detail).toBe('28/12 · Violão')
    expect(todos[1].title).toBe('Virada: 1 pessoa recusou')
  })
})

describe('sortTodos', () => {
  it('urgente primeiro, mantendo a ordem dentro do nível', () => {
    const t = (id: string, level: 'danger' | 'warn' | 'info') => ({
      id,
      level,
      area: 'financeiro' as const,
      icon: 'bill' as const,
      title: id,
      action: '',
      to: '',
    })
    expect(
      sortTodos([t('a', 'info'), t('b', 'warn'), t('c', 'danger'), t('d', 'warn')]).map(
        (x) => x.id,
      ),
    ).toEqual(['c', 'b', 'd', 'a'])
  })
})

describe('preferências do Início', () => {
  it('esconder, reordenar e guardar por pessoa', () => {
    let prefs = toggleBlock(DEFAULT_PREFS, 'financeiro.accounts')
    prefs = moveBlock(prefs, 'financeiro', 'financeiro.bills', -1)
    expect(visibleBlocks('financeiro', prefs)).toEqual([
      'financeiro.bills',
      'financeiro.kpis',
      'financeiro.quick',
    ])
    const storage = new MemoryStorage() as unknown as Storage
    savePrefs('u1', { ...prefs, startTab: 'financeiro' }, storage)
    expect(loadPrefs('u1', storage).hidden).toEqual(['financeiro.accounts'])
    expect(loadPrefs('u2', storage)).toEqual(DEFAULT_PREFS)
  })
  it('preferência estragada volta ao padrão', () => {
    const storage = new MemoryStorage() as unknown as Storage
    storage.setItem('louvorflow.inicio.u1', '{quebrado')
    expect(loadPrefs('u1', storage)).toEqual(DEFAULT_PREFS)
  })
  it('aba inicial: a única área, a escolhida se ainda existir, ou Tudo', () => {
    expect(initialTab(['financeiro'], DEFAULT_PREFS)).toBe('financeiro')
    expect(initialTab(['louvor', 'financeiro'], { ...DEFAULT_PREFS, startTab: 'financeiro' })).toBe(
      'financeiro',
    )
    expect(initialTab(['louvor', 'membresia'], { ...DEFAULT_PREFS, startTab: 'financeiro' })).toBe(
      'tudo',
    )
  })
  it('prazo em palavras', () => {
    expect(dueLabel(0)).toBe('vence hoje')
    expect(dueLabel(1)).toBe('vence amanhã')
    expect(dueLabel(-1)).toBe('venceu ontem')
  })
})
