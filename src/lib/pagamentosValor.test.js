import { describe, expect, it } from 'vitest'
import { resumirTotaisPagamentos } from './pagamentosValor.js'

describe('resumirTotaisPagamentos', () => {
    it('separa bruto, líquido (RPA −11%), pago e em aberto sem erro de centavos', () => {
        const t = resumirTotaisPagamentos([
            { valor: 0.1, tipoRepasse: 'nota', pago: true },
            { valor: 0.2, tipoRepasse: 'nota', pago: false },
            { valor: 1000, tipoRepasse: 'rpa', pago: false },
            { valor: 1000, tipoRepasse: 'rpa_sd', pago: true },
            { valor: null, pago: false },
            { valor: '', pago: false },
        ])
        expect(t.qtd).toBe(6)
        expect(t.semValor).toBe(2)
        expect(t.bruto).toBe(2000.3)
        expect(t.liquido).toBe(1890.3)
        expect(t.retidoRpa).toBe(110)
        expect(t.pago).toBe(1000.1)
        expect(t.aberto).toBe(890.2)
        expect(t.qtdPago).toBe(2)
        expect(t.qtdAberto).toBe(4)
    })
    it('lista vazia zera tudo', () => {
        expect(resumirTotaisPagamentos([]).liquido).toBe(0)
    })
})
