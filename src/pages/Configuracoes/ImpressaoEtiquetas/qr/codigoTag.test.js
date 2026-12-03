import { describe, expect, it } from 'vitest'
import { extrairCodigoTag, urlTesteTag } from './codigoTag.js'

describe('extrairCodigoTag', () => {
    it('aceita o código puro e normaliza para maiúsculas', () => {
        expect(extrairCodigoTag('ntby6')).toBe('NTBY6')
        expect(extrairCodigoTag('  AS75I \n')).toBe('AS75I')
    })

    it('aceita o link da tag', () => {
        expect(extrairCodigoTag('https://sistema.emerdog.com.br/Ler.aspx?id=NTBY6')).toBe('NTBY6')
        expect(extrairCodigoTag('sistema.emerdog.com.br/Ler.aspx?id=as75i')).toBe('AS75I')
    })

    it('recusa o que não é código de 5 caracteres', () => {
        expect(extrairCodigoTag('')).toBe('')
        expect(extrairCodigoTag(null)).toBe('')
        expect(extrairCodigoTag('NTBY')).toBe('')
        expect(extrairCodigoTag('NTBY67')).toBe('')
        expect(extrairCodigoTag('NT-Y6')).toBe('')
        expect(extrairCodigoTag('https://sistema.emerdog.com.br/Ler.aspx')).toBe('')
        expect(extrairCodigoTag('https://x.com/?id=<b>1')).toBe('')
    })

    it('monta a URL de teste da tag', () => {
        expect(urlTesteTag('ntby6')).toBe('https://sistema.emerdog.com.br/Ler.aspx?id=NTBY6')
        expect(urlTesteTag('xx')).toBe('')
    })
})
