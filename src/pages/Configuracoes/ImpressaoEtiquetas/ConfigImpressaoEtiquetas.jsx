import React, { useEffect, useMemo, useRef, useState } from 'react'
import { confirmarAcao } from '../../../lib/dialogos.js'
import CredenciamentoMainAlert from '../../../components/Toast/CredenciamentoMainAlert.jsx'
import { PageHeader, buttonClassName } from '../../../components/ui'
import {
    ETIQUETAS_POR_PAGINA,
    MODELO_ETIQUETA,
    baixarBlob,
    avisosEtiqueta,
    baixarModeloEtiquetasExcel,
    gerarPdfEtiquetasEndereco,
    normalizarEtiquetaRegistro,
    parseArquivoEtiquetas,
} from '../../../lib/configuracoes/etiquetasEndereco.js'
import '../../Credenciamento/Credenciamento_main/Credenciamento_main.css'
import './ConfigImpressaoEtiquetas.css'
import PainelLerQr from './qr/PainelLerQr.jsx'

const VAZIA = () => ({ nome: '', endereco: '', localidade: '', cep: '' })

const ConfigImpressaoEtiquetas = () => {
    const [itens, setItens] = useState(() => Array.from({ length: ETIQUETAS_POR_PAGINA }, VAZIA))
    const [arquivoNome, setArquivoNome] = useState('')
    const [erro, setErro] = useState('')
    const [feedback, setFeedback] = useState('')
    const [busy, setBusy] = useState('')

    const preenchidos = useMemo(
        () => itens.filter((e) => normalizarEtiquetaRegistro(e).nome || e.endereco || e.cep).length,
        [itens],
    )

    const avisosPorItem = useMemo(() => itens.map((e) => avisosEtiqueta(e)), [itens])
    const comAviso = useMemo(() => avisosPorItem.filter((a) => a.length).length, [avisosPorItem])

    const setCampo = (idx, campo, valor) => {
        setItens((prev) => {
            const next = [...prev]
            next[idx] = { ...next[idx], [campo]: valor }
            return next
        })
    }

    const excluirEtiqueta = (idx) => {
        setItens((prev) => {
            const next = prev.filter((_, i) => i !== idx)
            while (next.length < ETIQUETAS_POR_PAGINA) next.push(VAZIA())
            return next
        })
    }

    // Etiqueta vinda do leitor de QR: ocupa a primeira linha vazia ou entra no fim.
    // Chave de igualdade: os 4 campos impressos, sem acento/caixa/espaços/pontuação.
    const chaveEtiqueta = (e) =>
        ['nome', 'endereco', 'localidade', 'cep']
            .map((k) =>
                String(e[k] ?? '')
                    .normalize('NFD')
                    .replace(/[\u0300-\u036f]/g, '')
                    .toUpperCase()
                    .replace(/[^A-Z0-9]/g, ''),
            )
            .join('|')

    const itensRef = useRef(itens)
    useEffect(() => {
        itensRef.current = itens
    }, [itens])

    /** Adiciona a etiqueta lida por QR; se já existe uma igual, só anota a tag nela. Devolve 'nova' | 'repetida'. */
    const adicionarDoQr = (et) => {
        const chave = chaveEtiqueta(et)
        const atual = itensRef.current
        const igual = atual.findIndex((e) => (e.nome || e.endereco || e.localidade || e.cep) && chaveEtiqueta(e) === chave)
        const next = [...atual]
        if (igual >= 0) {
            const tags = new Set(String(next[igual]._qr || '').split(', ').filter(Boolean))
            if (et._qr) tags.add(et._qr)
            next[igual] = { ...next[igual], _qr: [...tags].join(', ') }
        } else {
            const vazia = next.findIndex((e) => !e.nome && !e.endereco && !e.localidade && !e.cep)
            if (vazia >= 0) next[vazia] = et
            else next.push(et)
        }
        itensRef.current = next
        setItens(next)
        return igual >= 0 ? 'repetida' : 'nova'
    }

    const limpar = () => {
        setItens(Array.from({ length: ETIQUETAS_POR_PAGINA }, VAZIA))
        setArquivoNome('')
        setErro('')
        setFeedback('')
    }

    const onArquivos = async (fileListOrArray) => {
        const files = Array.isArray(fileListOrArray)
            ? fileListOrArray.filter(Boolean)
            : Array.from(fileListOrArray || []).filter(Boolean)
        if (!files.length) return
        setBusy('parse')
        setErro('')
        setFeedback('')
        try {
            const todos = []
            const okNomes = []
            const falhas = []
            const limiteTotal = 2000

            for (const file of files) {
                if (todos.length >= limiteTotal) break
                try {
                    const buf = await file.arrayBuffer()
                    const r = await parseArquivoEtiquetas(buf, {
                        nomeArquivo: file.name,
                        limite: limiteTotal - todos.length,
                    })
                    if (!r.ok) {
                        falhas.push(`${file.name}: ${r.erro || 'falha'}`)
                        continue
                    }
                    for (const e of r.itens || []) todos.push({ ...e })
                    okNomes.push(file.name)
                } catch (e) {
                    falhas.push(`${file.name}: ${e?.message || String(e)}`)
                }
            }

            if (!todos.length) {
                setErro(
                    falhas.length
                        ? `Nenhum destinatário importado.\n${falhas.join('\n')}`
                        : 'Nenhum destinatário importado.',
                )
                return
            }

            const lista = todos.map((e) => ({ ...e }))
            while (lista.length < ETIQUETAS_POR_PAGINA) lista.push(VAZIA())
            setItens(lista)
            setArquivoNome(
                okNomes.length === 1
                    ? okNomes[0]
                    : `${okNomes.length} arquivos (${okNomes.slice(0, 3).join(', ')}${okNomes.length > 3 ? '…' : ''})`,
            )
            const pags = Math.ceil(todos.length / ETIQUETAS_POR_PAGINA) || 1
            let msg = `${todos.length} destinatário(s) de ${okNomes.length} arquivo(s) · ${pags} folha(s) ${MODELO_ETIQUETA}.`
            if (falhas.length) msg += ` ${falhas.length} arquivo(s) com erro.`
            setFeedback(msg)
            if (falhas.length) setErro(falhas.join('\n'))
        } catch (e) {
            setErro(e?.message || String(e))
        } finally {
            setBusy('')
        }
    }

    const gerar = async () => {
        if (comAviso > 0) {
            const seguir = await confirmarAcao({
                titulo: 'Há etiquetas para conferir',
                mensagem: `${comAviso} etiqueta(s) estão marcadas com aviso (dados faltando ou fora do lugar). Gerar o PDF mesmo assim?`,
                confirmar: 'Gerar mesmo assim',
                cancelar: 'Voltar e conferir',
            })
            if (!seguir) return
        }
        setBusy('pdf')
        setErro('')
        setFeedback('')
        try {
            const r = await gerarPdfEtiquetasEndereco(itens)
            if (!r.ok) {
                setErro(r.erro || 'Falha ao gerar PDF.')
                return
            }
            baixarBlob(r.blob, r.nomeArquivo)
            setFeedback(`PDF gerado: ${r.total} etiqueta(s) em ${r.paginas} página(s).`)
        } catch (e) {
            setErro(e?.message || String(e))
        } finally {
            setBusy('')
        }
    }

    return (
        <div className="el-page credenciamento_main config_etiquetas">
            <PageHeader
                kicker="Configurações"
                title="Impressão de Etiquetas"
                description={`Folha A4 ${MODELO_ETIQUETA}: 14 etiquetas de 99,1×38,1 mm. Importe um ou vários PDFs, Excel ou CSV.`}
            />

            {erro ? (
                <CredenciamentoMainAlert message={erro} onClose={() => setErro('')} role="alert" />
            ) : null}
            {feedback ? (
                <CredenciamentoMainAlert
                    message={feedback}
                    onClose={() => setFeedback('')}
                    role="status"
                />
            ) : null}

            <section className="config_etiquetas_card">
                <h2 className="config_etiquetas_h2">Arquivo</h2>
                <p className="config_etiquetas_hint">
                    Aceita um ou vários <strong>PDFs</strong> (exportação do outro sistema, com texto
                    selecionável), Excel (.xlsx) ou CSV. Os arquivos são unidos na ordem selecionada. Cada
                    folha A4 {MODELO_ETIQUETA} (99,1×38,1 mm) leva até 14 etiquetas.
                </p>
                <div className="config_etiquetas_acoes">
                    <label className={`config_etiquetas_file ${busy === 'parse' ? 'is-busy' : ''}`}>
                        <input
                            type="file"
                            multiple
                            accept=".pdf,.xlsx,.xls,.csv,application/pdf,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,text/csv"
                            disabled={Boolean(busy)}
                            onChange={(e) => {
                                // Copiar antes de limpar: FileList é live e zera ao resetar o input
                                const arquivos = Array.from(e.target.files || [])
                                e.target.value = ''
                                void onArquivos(arquivos)
                            }}
                        />
                        {busy === 'parse' ? 'Lendo…' : 'Selecionar PDF(s) / Excel / CSV'}
                    </label>
                    <button
                        type="button"
                        className={buttonClassName({ variant: 'secondary' })}
                        disabled={Boolean(busy)}
                        onClick={() => void baixarModeloEtiquetasExcel()}
                    >
                        Baixar modelo Excel
                    </button>
                    <button
                        type="button"
                        className={buttonClassName({ variant: 'secondary' })}
                        disabled={Boolean(busy)}
                        onClick={limpar}
                    >
                        Limpar
                    </button>
                    <button
                        type="button"
                        className={buttonClassName()}
                        disabled={Boolean(busy) || preenchidos === 0}
                        onClick={() => void gerar()}
                    >
                        {busy === 'pdf' ? 'Gerando…' : 'Gerar PDF para impressão'}
                    </button>
                </div>
                {arquivoNome ? (
                    <p className="config_etiquetas_arquivo">Arquivo: {arquivoNome}</p>
                ) : null}
                <p className="config_etiquetas_meta">
                    {preenchidos} etiqueta(s) com dados ·{' '}
                    {Math.max(1, Math.ceil(preenchidos / ETIQUETAS_POR_PAGINA))} folha(s)
                </p>
            </section>

            <PainelLerQr onEtiqueta={adicionarDoQr} disabled={Boolean(busy)} />

            <section className="config_etiquetas_card">
                <h2 className="config_etiquetas_h2">Prévia / edição</h2>
                {comAviso > 0 ? (
                    <p className="config_etiquetas_alerta" role="alert">
                        {comAviso} etiqueta(s) com aviso. Confira o nome e o endereço de cada uma contra o arquivo original antes de imprimir.
                    </p>
                ) : null}
                <div className="config_etiquetas_grid" aria-label="Etiquetas">
                    {itens.map((et, idx) => (
                        <article key={idx} className={`config_etiquetas_item${avisosPorItem[idx].length ? ' tem-aviso' : ''}`}>
                            <header className="config_etiquetas_item_head">
                                <span className="config_etiquetas_item_num">
                                    #{idx + 1}
                                    {et._qr ? (
                                        <code className="config_etiquetas_item_qr" title="Tag de origem (não sai impresso)">
                                            {et._qr}
                                        </code>
                                    ) : null}
                                </span>
                                <button
                                    type="button"
                                    className={buttonClassName({
                                        variant: 'danger',
                                        size: 'sm',
                                        className: 'config_etiquetas_item_excluir',
                                    })}
                                    disabled={Boolean(busy)}
                                    onClick={() => excluirEtiqueta(idx)}
                                    aria-label={`Excluir etiqueta ${idx + 1}`}
                                    title="Excluir esta etiqueta"
                                >
                                    Excluir
                                </button>
                            </header>
                            {avisosPorItem[idx].length ? (
                                <ul className="config_etiquetas_item_avisos">
                                    {avisosPorItem[idx].map((a) => (
                                        <li key={a}>{a}</li>
                                    ))}
                                </ul>
                            ) : null}
                            <div
                                className={`config_etiquetas_papel${et.nome || et.endereco || et.localidade || et.cep ? '' : ' is-vazio'}`}
                                aria-hidden="true"
                            >
                                <strong>{et.nome || 'NOME COMPLETO'}</strong>
                                <span>{et.endereco || 'RUA, NÚMERO'}</span>
                                <span>{et.localidade || 'BAIRRO - CIDADE - UF'}</span>
                                <span>{et.cep || '00000-000'}</span>
                            </div>
                            <div className="config_etiquetas_campos">
                            <label className="is-largo">
                                Nome
                                <input
                                    value={et.nome}
                                    onChange={(e) => setCampo(idx, 'nome', e.target.value)}
                                    placeholder="NOME COMPLETO"
                                />
                            </label>
                            <label className="is-largo">
                                Endereço
                                <input
                                    value={et.endereco}
                                    onChange={(e) => setCampo(idx, 'endereco', e.target.value)}
                                    placeholder="RUA, NÚMERO"
                                />
                            </label>
                            <label>
                                Bairro — Cidade — UF
                                <input
                                    value={et.localidade}
                                    onChange={(e) => setCampo(idx, 'localidade', e.target.value)}
                                    placeholder="CENTRO - CAXIAS DO SUL - RS"
                                />
                            </label>
                            <label>
                                CEP
                                <input
                                    value={et.cep}
                                    onChange={(e) => setCampo(idx, 'cep', e.target.value)}
                                    placeholder="95000-000"
                                />
                            </label>
                            </div>
                        </article>
                    ))}
                </div>
                {itens.length > ETIQUETAS_POR_PAGINA ? (
                    <p className="config_etiquetas_hint">
                        Há mais de 14 linhas: o PDF usará várias folhas automaticamente.
                    </p>
                ) : null}
                <div className="config_etiquetas_acoes config_etiquetas_acoes_bottom">
                    <button
                        type="button"
                        className={buttonClassName({ variant: 'secondary' })}
                        disabled={Boolean(busy)}
                        onClick={() => setItens((prev) => [...prev, VAZIA()])}
                    >
                        + Linha
                    </button>
                    <button
                        type="button"
                        className={buttonClassName()}
                        disabled={Boolean(busy) || preenchidos === 0}
                        onClick={() => void gerar()}
                    >
                        {busy === 'pdf' ? 'Gerando…' : 'Gerar PDF para impressão'}
                    </button>
                </div>
            </section>
        </div>
    )
}

export default ConfigImpressaoEtiquetas
