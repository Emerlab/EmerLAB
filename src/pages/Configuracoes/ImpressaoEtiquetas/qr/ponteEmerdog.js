// Ponte entre a tela de etiquetas e o sistema Emerdog, por postMessage.
//
// Duas janelas (ver docs/superpowers/specs/2026-12-03-etiquetas-por-qr-design.md):
//  - "teste": abre Ler.aspx?id=<CODIGO> (o teste da tag; avisa o tutor). O
//    userscript lê o tutor ali e responde { tipo: 'tutor' }.
//  - "sistema": fica logada e nunca é recarregada. Recebe { tipo: 'buscar' }
//    e navega por dentro do app até a ficha do cliente, respondendo
//    { tipo: 'dados' } ou { tipo: 'erro' }.
//
// Uma tag por vez. Cada tag abre o Ler.aspx uma única vez: "tentar de novo"
// repete só a busca do endereço quando o tutor já foi lido.

import { ORIGEM_EMERDOG, extrairCodigoTag, urlTesteTag } from './codigoTag.js'

export const JANELA_SISTEMA = 'emerlab_ponte_sistema'
export const JANELA_TESTE = 'emerlab_ponte_teste'
const VERSAO = 1
const LIMITE = 200

const txt = (v) => String(v ?? '').slice(0, LIMITE)

function limparTutor(t = {}) {
    const campos = ['nome', 'tipoLogradouro', 'logradouro', 'numero', 'complemento', 'bairro', 'cidade', 'uf', 'cep']
    const out = {}
    for (const c of campos) out[c] = txt(t[c]).trim()
    return out
}

let seq = 0
const novoId = () => `q${Date.now().toString(36)}${(seq++).toString(36)}`

/**
 * @param {object} deps
 * @param {Window} deps.janela            janela do EmerLAB (escuta 'message')
 * @param {(url:string, nome:string) => Window|null} deps.abrir
 * @param {(estado:object) => void} deps.onMudanca
 * @param {(item:object) => void} deps.onDados   chamado quando um endereço chega
 * @param {number} [deps.timeoutMs]
 */
export function criarPonteEmerdog({ janela, abrir, onMudanca, onDados, timeoutMs = 20000 }) {
    const st = { sistemaPronto: false, logado: false, fila: [], ativo: null }
    let winSistema = null
    let winTeste = null
    let timer = null
    let pingTimer = null

    const emitir = () => onMudanca?.({ ...st, fila: st.fila.map((i) => ({ ...i })) })
    const vivo = (w) => Boolean(w && !w.closed)

    function enviarSistema(msg) {
        if (!vivo(winSistema)) return false
        winSistema.postMessage({ fonte: 'emerlab', versao: VERSAO, ...msg }, ORIGEM_EMERDOG)
        return true
    }

    function armarTimeout(item) {
        clearTimeout(timer)
        timer = setTimeout(() => falhar(item, 'timeout'), timeoutMs)
    }

    function falhar(item, motivo) {
        clearTimeout(timer)
        st.ativo = null
        if (motivo === 'nao_logado') {
            // Pausa a fila: o item volta a esperar e o ping recomeça até o usuário logar.
            item.status = 'aguardando'
            item.motivo = motivo
            st.logado = false
            iniciarPing()
            emitir()
            return
        }
        item.status = 'erro'
        item.motivo = motivo
        emitir()
        proximo()
    }

    function iniciarPing() {
        clearInterval(pingTimer)
        enviarSistema({ tipo: 'ping' })
        pingTimer = setInterval(() => enviarSistema({ tipo: 'ping' }), 1500)
    }

    function proximo() {
        if (st.ativo) return
        const item = st.fila.find((i) => i.status === 'aguardando')
        if (!item) return
        st.ativo = item.id
        if (item.tutorNome) return buscarEndereco(item)
        item.status = 'testando'
        emitir()
        const url = urlTesteTag(item.codigo)
        try {
            if (vivo(winTeste)) winTeste.location.href = url
            else winTeste = abrir(url, JANELA_TESTE)
        } catch {
            winTeste = null
        }
        if (!vivo(winTeste)) return falhar(item, 'janela_bloqueada')
        armarTimeout(item)
    }

    function buscarEndereco(item) {
        if (!st.sistemaPronto || !st.logado) {
            item.status = 'aguardando'
            st.ativo = null
            emitir()
            return
        }
        item.status = 'buscando'
        emitir()
        enviarSistema({ tipo: 'buscar', id: item.id, codigo: item.codigo, tutor: item.tutorNome })
        armarTimeout(item)
    }

    function onMessage(ev) {
        if (ev.origin !== ORIGEM_EMERDOG) return
        const d = ev.data
        if (!d || typeof d !== 'object' || d.fonte !== 'emerdog' || d.versao !== VERSAO) return

        if (d.tipo === 'pronto') {
            if (ev.source && ev.source !== winSistema && vivo(winSistema)) return
            clearInterval(pingTimer)
            st.sistemaPronto = true
            st.logado = Boolean(d.logado)
            emitir()
            if (st.logado) proximo()
            return
        }

        const item = st.fila.find((i) => i.id === st.ativo)
        if (!item) return

        if (d.tipo === 'tutor' && item.status === 'testando') {
            if (extrairCodigoTag(d.codigo) !== item.codigo) return
            clearTimeout(timer)
            const nome = txt(d.tutor).trim()
            if (!nome) return falhar(item, 'qr_nao_encontrado')
            item.tutorNome = nome
            return buscarEndereco(item)
        }

        if (d.id !== item.id) return
        if (d.tipo === 'dados' && item.status === 'buscando') {
            clearTimeout(timer)
            item.status = 'ok'
            item.tutor = limparTutor(d.tutor)
            st.ativo = null
            emitir()
            onDados?.({ ...item })
            proximo()
        } else if (d.tipo === 'erro') {
            falhar(item, txt(d.motivo) || 'erro')
        }
    }

    janela.addEventListener('message', onMessage)

    return {
        /** Precisa ser chamado num clique (gesto do usuário) por causa do bloqueio de pop-up. */
        conectar() {
            if (!vivo(winSistema)) {
                winSistema = abrir(`${ORIGEM_EMERDOG}/`, JANELA_SISTEMA)
                st.sistemaPronto = false
            }
            if (!vivo(winSistema)) return false
            iniciarPing()
            emitir()
            return true
        },
        /** Também num clique: prepara a janela de teste para leituras pela câmera. */
        abrirJanelaTeste() {
            if (!vivo(winTeste)) winTeste = abrir('about:blank', JANELA_TESTE)
            return vivo(winTeste)
        },
        adicionar(texto) {
            const codigo = extrairCodigoTag(texto)
            if (!codigo) return { ok: false, motivo: 'codigo_invalido' }
            if (st.fila.some((i) => i.codigo === codigo)) return { ok: false, motivo: 'repetido', codigo }
            st.fila.push({ id: novoId(), codigo, status: 'aguardando', motivo: '', tutorNome: '', tutor: null })
            emitir()
            proximo()
            return { ok: true, codigo }
        },
        /** Repete só a etapa que falhou. Sem tutor lido, o Ler.aspx abre de novo (novo aviso ao tutor). */
        tentarDeNovo(id) {
            const item = st.fila.find((i) => i.id === id)
            if (!item || item.status !== 'erro') return
            item.status = 'aguardando'
            item.motivo = ''
            emitir()
            proximo()
        },
        remover(id) {
            if (st.ativo === id) return
            st.fila = st.fila.filter((i) => i.id !== id)
            emitir()
        },
        limpar() {
            clearTimeout(timer)
            st.fila = []
            st.ativo = null
            emitir()
        },
        destruir() {
            clearTimeout(timer)
            clearInterval(pingTimer)
            janela.removeEventListener('message', onMessage)
        },
    }
}
