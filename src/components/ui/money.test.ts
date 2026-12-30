import { describe, expect, it } from 'vitest'
import { moneyText } from './money'

describe('moneyText', () => {
  it('usa o sinal de menos de verdade e o formato brasileiro', () => {
    expect(moneyText(-156680)).toBe('−R$ 1.566,80')
    expect(moneyText(156680)).toBe('R$ 1.566,80')
    expect(moneyText(150, 'always')).toBe('+R$ 1,50')
    expect(moneyText(-150, 'never')).toBe('R$ 1,50')
    expect(moneyText(0, 'always')).toBe('R$ 0,00')
  })
})
