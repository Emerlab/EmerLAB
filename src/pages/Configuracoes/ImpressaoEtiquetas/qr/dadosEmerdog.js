import { normalizarEtiquetaRegistro } from '../../../../lib/configuracoes/etiquetasEndereco.js'

const LIMITE = 200

const txt = (v) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, LIMITE)

/**
 * Converte o tutor lido na ficha do cliente do sistema Emerdog em uma
 * etiqueta { nome, endereco, localidade, cep }.
 * tutor: { nome, tipoLogradouro, logradouro, numero, complemento, bairro, cidade, uf, cep }
 */
export function etiquetaDeDadosEmerdog(tutor = {}) {
    const tipo = txt(tutor.tipoLogradouro)
    let logradouro = txt(tutor.logradouro)
    if (tipo && logradouro && !logradouro.toUpperCase().startsWith(tipo.toUpperCase())) {
        logradouro = `${tipo} ${logradouro}`
    }
    const numero = txt(tutor.numero)
    const endereco = [logradouro, numero].filter(Boolean).join(', ')
    const et = normalizarEtiquetaRegistro({
        nome: txt(tutor.nome).toUpperCase(),
        endereco: endereco.toUpperCase(),
        complemento: txt(tutor.complemento).toUpperCase(),
        bairro: txt(tutor.bairro),
        cidade: txt(tutor.cidade),
        uf: txt(tutor.uf),
        cep: txt(tutor.cep),
    })
    // montarEnderecoLinha descarta o complemento quando a base já tem número;
    // aqui o complemento vem separado, então ele entra sempre.
    const comp = txt(tutor.complemento).toUpperCase()
    if (comp && !et.endereco.includes(comp)) {
        et.endereco = et.endereco ? `${et.endereco} - ${comp}` : comp
    }
    return et
}
