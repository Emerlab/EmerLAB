/** Converte texto pt-BR/en-US em número (valor monetário). */
export function normalizarValorMonetarioEntrada(valorTexto) {
    const texto = String(valorTexto || '').trim().replace(/\s/g, '').replace(/^R\$/i, '')
    if (!texto) return null

    const temPonto = texto.includes('.')
    const temVirgula = texto.includes(',')
    if (temPonto && temVirgula) {
        const n = Number(texto.replace(/\./g, '').replace(',', '.'))
        return Number.isFinite(n) ? n : null
    }
    if (temVirgula) {
        const n = Number(texto.replace(',', '.'))
        return Number.isFinite(n) ? n : null
    }
    const n = Number(texto)
    return Number.isFinite(n) ? n : null
}

export function formatarValorMonetarioBr(valor) {
    if (valor == null || valor === '') return ''
    const n = typeof valor === 'number' ? valor : Number(valor)
    if (!Number.isFinite(n)) return ''
    return n.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })
}

/** Desconto retido nos repasses do tipo RPA. */
export const DESCONTO_RPA = 0.11

export const ehTipoRpa = (tipoRepasse) => String(tipoRepasse || '').toLowerCase() === 'rpa'

/** Valor com o desconto do RPA (11%), arredondado em centavos. `null` se o valor não for numérico. */
export function valorLiquidoRpa(valor) {
    const v = Number(valor)
    if (valor == null || valor === '' || !Number.isFinite(v)) return null
    return Math.round(v * (1 - DESCONTO_RPA) * 100) / 100
}

/** Valor que o prestador recebe de um mês: RPA com o desconto de 11% aplicado em cada mês (não sobre o total). */
export function valorAReceber(tipoRepasse, bruto) {
    return ehTipoRpa(tipoRepasse) ? valorLiquidoRpa(bruto) ?? Number(bruto || 0) : Number(bruto || 0)
}

const centavos = (n) => Math.round((Number(n) || 0) * 100)

/**
 * Somatórias da lista de registros, em centavos inteiros para não acumular erro de ponto flutuante.
 * `bruto` soma o valor lançado; `liquido` soma o que o prestador recebe (RPA com 11% retido por mês);
 * `pago`/`aberto` separam o líquido pelo status de pagamento. Registros sem valor contam em `semValor`.
 */
export function resumirTotaisPagamentos(registros) {
    const t = { qtd: 0, semValor: 0, bruto: 0, liquido: 0, pago: 0, aberto: 0, qtdPago: 0, qtdAberto: 0, retidoRpa: 0 }
    for (const r of registros || []) {
        t.qtd += 1
        if (r.pago) t.qtdPago += 1
        else t.qtdAberto += 1
        const v = Number(r.valor)
        if (r.valor == null || r.valor === '' || !Number.isFinite(v)) {
            t.semValor += 1
            continue
        }
        const bruto = centavos(v)
        const liquido = centavos(valorAReceber(r.tipoRepasse, v))
        t.bruto += bruto
        t.liquido += liquido
        t.retidoRpa += bruto - liquido
        if (r.pago) t.pago += liquido
        else t.aberto += liquido
    }
    for (const k of ['bruto', 'liquido', 'pago', 'aberto', 'retidoRpa']) t[k] /= 100
    return t
}
