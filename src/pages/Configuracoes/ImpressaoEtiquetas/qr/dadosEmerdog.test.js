import { describe, expect, it } from 'vitest'
import { etiquetaDeDadosEmerdog } from './dadosEmerdog.js'

describe('etiquetaDeDadosEmerdog', () => {
    it('monta a etiqueta completa', () => {
        const et = etiquetaDeDadosEmerdog({
            nome: 'Maria da Silva',
            tipoLogradouro: 'RUA',
            logradouro: 'Sinimbu',
            numero: '1500',
            complemento: 'Apto 302',
            bairro: 'Centro',
            cidade: 'Caxias do Sul',
            uf: 'RS',
            cep: '95020000',
        })
        expect(et).toEqual({
            nome: 'MARIA DA SILVA',
            endereco: 'RUA SINIMBU, 1500 - APTO 302',
            localidade: 'CENTRO - CAXIAS DO SUL - RS',
            cep: '95020-000',
        })
    })

    it('não repete o tipo de logradouro', () => {
        const et = etiquetaDeDadosEmerdog({ nome: 'A', tipoLogradouro: 'AV', logradouro: 'AV Julio', numero: '10' })
        expect(et.endereco).toBe('AV JULIO, 10')
    })

    it('tolera campos faltando e corta textos longos', () => {
        const et = etiquetaDeDadosEmerdog({ nome: 'x'.repeat(500) })
        expect(et.nome.length).toBe(200)
        expect(et.endereco).toBe('')
        expect(et.localidade).toBe('')
    })
})
