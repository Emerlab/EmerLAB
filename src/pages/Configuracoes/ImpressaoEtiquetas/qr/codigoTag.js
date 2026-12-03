// Código da tag do pet: 5 caracteres (ex.: NTBY6). O QR aponta para
// https://sistema.emerdog.com.br/Ler.aspx?id=<CODIGO>.

export const ORIGEM_EMERDOG = 'https://sistema.emerdog.com.br'
export const RE_CODIGO_TAG = /^[A-Z0-9]{5}$/

/**
 * Aceita o link da tag (com ?id=) ou o código puro. Devolve o código em
 * maiúsculas, ou '' se não for um código válido.
 */
export function extrairCodigoTag(texto) {
    const bruto = String(texto ?? '').trim()
    if (!bruto) return ''
    let candidato = bruto
    if (/[/?=]/.test(bruto)) {
        try {
            const url = new URL(bruto, ORIGEM_EMERDOG)
            const id = url.searchParams.get('id') || url.searchParams.get('ID')
            if (!id) return ''
            candidato = id
        } catch {
            return ''
        }
    }
    const codigo = candidato.trim().toUpperCase()
    return RE_CODIGO_TAG.test(codigo) ? codigo : ''
}

export function urlTesteTag(codigo) {
    const c = extrairCodigoTag(codigo)
    return c ? `${ORIGEM_EMERDOG}/Ler.aspx?id=${c}` : ''
}
