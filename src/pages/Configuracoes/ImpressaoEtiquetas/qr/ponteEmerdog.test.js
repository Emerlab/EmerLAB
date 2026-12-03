import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { JANELA_SISTEMA, JANELA_TESTE, criarPonteEmerdog } from './ponteEmerdog.js'

const ORIGEM = 'https://sistema.emerdog.com.br'

function montar({ bloquear = false } = {}) {
    const ouvintes = new Set()
    const janela = {
        addEventListener: (_t, fn) => ouvintes.add(fn),
        removeEventListener: (_t, fn) => ouvintes.delete(fn),
    }
    const abertas = {}
    const abrir = vi.fn((url, nome) => {
        if (bloquear) return null
        const w = { closed: false, enviadas: [], location: { href: url } }
        w.postMessage = (msg, alvo) => w.enviadas.push({ msg, alvo })
        abertas[nome] = w
        return w
    })
    const estados = []
    const dados = []
    const ponte = criarPonteEmerdog({
        janela,
        abrir,
        onMudanca: (e) => estados.push(e),
        onDados: (i) => dados.push(i),
        timeoutMs: 1000,
    })
    const receber = (data, origin = ORIGEM, source) => {
        for (const fn of ouvintes) fn({ origin, data, source })
    }
    const ultimo = () => estados[estados.length - 1]
    return { ponte, abrir, abertas, receber, ultimo, dados }
}

const em = (d) => ({ fonte: 'emerdog', versao: 1, ...d })

describe('ponteEmerdog', () => {
    beforeEach(() => vi.useFakeTimers())
    afterEach(() => vi.useRealTimers())

    it('faz o fluxo completo: teste da tag, busca e dados', () => {
        const t = montar()
        t.ponte.conectar()
        expect(t.abrir).toHaveBeenCalledWith(`${ORIGEM}/`, JANELA_SISTEMA)
        const sis = t.abertas[JANELA_SISTEMA]
        expect(sis.enviadas[0]).toEqual({ msg: { fonte: 'emerlab', versao: 1, tipo: 'ping' }, alvo: ORIGEM })

        t.receber(em({ tipo: 'pronto', logado: true }))
        expect(t.ultimo().logado).toBe(true)

        expect(t.ponte.adicionar('https://sistema.emerdog.com.br/Ler.aspx?id=ntby6')).toEqual({ ok: true, codigo: 'NTBY6' })
        expect(t.abrir).toHaveBeenLastCalledWith(`${ORIGEM}/Ler.aspx?id=NTBY6`, JANELA_TESTE)
        expect(t.ultimo().fila[0].status).toBe('testando')

        t.receber(em({ tipo: 'tutor', codigo: 'NTBY6', tutor: 'MARIA' }))
        const buscar = sis.enviadas.at(-1).msg
        expect(buscar).toMatchObject({ tipo: 'buscar', codigo: 'NTBY6', tutor: 'MARIA' })

        t.receber(em({ tipo: 'dados', id: buscar.id, codigo: 'NTBY6', tutor: { nome: 'MARIA', cep: '95020000', cpf: 'x' } }))
        expect(t.ultimo().fila[0].status).toBe('ok')
        expect(t.dados).toHaveLength(1)
        expect(t.dados[0].tutor.nome).toBe('MARIA')
        expect(t.dados[0].tutor).not.toHaveProperty('cpf')
    })

    it('ignora origem e fonte erradas', () => {
        const t = montar()
        t.ponte.conectar()
        t.receber(em({ tipo: 'pronto', logado: true }), 'https://evil.example')
        t.receber({ fonte: 'outro', versao: 1, tipo: 'pronto', logado: true })
        expect(t.ultimo().logado).toBe(false)
    })

    it('não enfileira a mesma tag duas vezes (cada abertura avisa o tutor)', () => {
        const t = montar()
        t.ponte.conectar()
        t.receber(em({ tipo: 'pronto', logado: true }))
        t.ponte.adicionar('NTBY6')
        expect(t.ponte.adicionar('ntby6')).toEqual({ ok: false, motivo: 'repetido', codigo: 'NTBY6' })
        expect(t.ponte.adicionar('lixo')).toEqual({ ok: false, motivo: 'codigo_invalido' })
    })

    it('timeout marca erro e passa para o próximo; tentar de novo não reabre o teste', () => {
        const t = montar()
        t.ponte.conectar()
        t.receber(em({ tipo: 'pronto', logado: true }))
        t.ponte.adicionar('AAAAA')
        t.ponte.adicionar('BBBBB')
        t.receber(em({ tipo: 'tutor', codigo: 'AAAAA', tutor: 'ANA' }))
        vi.advanceTimersByTime(1001)
        const fila = t.ultimo().fila
        expect(fila[0]).toMatchObject({ status: 'erro', motivo: 'timeout' })
        expect(fila[1].status).toBe('testando')

        t.receber(em({ tipo: 'tutor', codigo: 'BBBBB', tutor: 'BIA' }))
        const idB = t.abertas[JANELA_SISTEMA].enviadas.at(-1).msg.id
        t.receber(em({ tipo: 'erro', id: idB, motivo: 'tutor_nao_encontrado' }))

        const aberturasAntes = t.abertas[JANELA_TESTE].location.href
        t.ponte.tentarDeNovo(fila[0].id)
        expect(t.ultimo().fila[0].status).toBe('buscando')
        expect(t.abertas[JANELA_TESTE].location.href).toBe(aberturasAntes)
    })

    it('sessão expirada pausa a fila até logar de novo', () => {
        const t = montar()
        t.ponte.conectar()
        t.receber(em({ tipo: 'pronto', logado: true }))
        t.ponte.adicionar('AAAAA')
        t.receber(em({ tipo: 'tutor', codigo: 'AAAAA', tutor: 'ANA' }))
        const id = t.abertas[JANELA_SISTEMA].enviadas.at(-1).msg.id
        t.receber(em({ tipo: 'erro', id, motivo: 'nao_logado' }))
        expect(t.ultimo()).toMatchObject({ logado: false })
        expect(t.ultimo().fila[0]).toMatchObject({ status: 'aguardando', motivo: 'nao_logado' })

        t.receber(em({ tipo: 'pronto', logado: true }))
        expect(t.ultimo().fila[0].status).toBe('buscando')
    })

    it('pop-up bloqueado vira erro visível', () => {
        const t = montar({ bloquear: true })
        expect(t.ponte.conectar()).toBe(false)
        t.ponte.adicionar('AAAAA')
        expect(t.ultimo().fila[0]).toMatchObject({ status: 'erro', motivo: 'janela_bloqueada' })
    })
})
