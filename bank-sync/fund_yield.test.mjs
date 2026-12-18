// Regra do rendimento automático do fundo (pocketbase/hooks/lib/fund_yield.js)
import { readFileSync } from 'node:fs'
import { expect, test } from 'vitest'

// O arquivo é CommonJS do PocketBase (JSVM): carrega com um `module` próprio
const mod = { exports: {} }
new Function('module', readFileSync(new URL('../pocketbase/hooks/lib/fund_yield.js', import.meta.url), 'utf8'))(mod)
const { plan, brtDay } = mod.exports

test('diferença pequena vira rendimento do dia', () => {
  // Caso real de 18/12/2026: banco 65.942,14, conciliado 65.913,68
  expect(plan(6594214, 6591368, 0)).toEqual({ action: 'SET', type: 'ENTRADA', cents: 2846 })
  expect(plan(6594214, 6594214, 0)).toEqual({ action: 'NONE' })
})

test('queda do fundo (IR come-cotas) vira rendimento negativo', () => {
  expect(plan(6500000, 6550000, 0)).toEqual({ action: 'SET', type: 'SAIDA', cents: 50000 })
})

test('não lança com aplicação/resgate a conciliar nem diferença grande', () => {
  expect(plan(6594214, 6591368, 1).action).toBe('SKIP')
  // R$ 5.000 de diferença em R$ 65 mil não é rendimento: fica para uma pessoa
  expect(plan(7000000, 6500000, 0).action).toBe('SKIP')
  expect(plan(0, 0, 0).action).toBe('SKIP')
})

test('dia de Brasília do saldo', () => {
  expect(brtDay('2026-12-18 02:00:00.000Z')).toBe('2026-12-17')
  expect(brtDay('2026-12-18T16:12:00.000Z')).toBe('2026-12-18')
})
