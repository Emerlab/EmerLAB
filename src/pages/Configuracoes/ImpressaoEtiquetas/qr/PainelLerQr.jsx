import React, { useEffect, useRef, useState } from 'react'
import { buttonClassName } from '../../../../components/ui'
import { criarPonteEmerdog } from './ponteEmerdog.js'
import { etiquetaDeDadosEmerdog } from './dadosEmerdog.js'
import LeitorCamera from './LeitorCamera.jsx'

const STATUS = {
    aguardando: 'Na fila',
    testando: 'Testando tag…',
    buscando: 'Buscando endereço…',
    ok: 'Pronto',
    erro: 'Falhou',
}

const MOTIVOS = {
    nao_logado: 'Faça login na janela do sistema Emerdog.',
    qr_nao_encontrado: 'A página da tag não mostrou o tutor.',
    tutor_nao_encontrado: 'Nenhuma ficha de cliente tem esta tag.',
    timeout: 'Sem resposta a tempo.',
    janela_bloqueada: 'O navegador bloqueou a janela. Libere pop-ups para este site.',
    erro_filtro_nome: 'Não achei a caixa de filtro do nome na lista de clientes.',
    erro_menu_clientes: 'Não achei o menu Pessoa → Cliente.',
    erro_ficha: 'A ficha do cliente não abriu ao clicar na linha.',
    erro_botao_proibido: 'Parei antes de clicar num botão que altera dados.',
}

/**
 * Painel "Ler QR": câmera (BarcodeDetector), leitor USB ou digitação.
 * Cada tag lida vira uma etiqueta via onEtiqueta({ ...etiqueta, _qr }).
 */
export default function PainelLerQr({ onEtiqueta, disabled }) {
    const [estado, setEstado] = useState({ sistemaPronto: false, logado: false, fila: [] })
    const [entrada, setEntrada] = useState('')
    const [aviso, setAviso] = useState('')
    const [repetidas, setRepetidas] = useState({})
    const ponteRef = useRef(null)
    const onEtiquetaRef = useRef(onEtiqueta)
    useEffect(() => {
        onEtiquetaRef.current = onEtiqueta
    }, [onEtiqueta])

    useEffect(() => {
        const ponte = criarPonteEmerdog({
            janela: window,
            abrir: (url, nome) => window.open(url, nome, 'width=520,height=720'),
            onMudanca: setEstado,
            onDados: (item) => {
                const r = onEtiquetaRef.current?.({ ...etiquetaDeDadosEmerdog(item.tutor), _qr: item.codigo })
                if (r === 'repetida') setRepetidas((m) => ({ ...m, [item.id]: true }))
            },
        })
        ponteRef.current = ponte
        return () => ponte.destruir()
    }, [])

    const adicionar = (texto) => {
        const r = ponteRef.current?.adicionar(texto)
        if (!r) return
        if (r.ok) setAviso('')
        else if (r.motivo === 'repetido') setAviso(`A tag ${r.codigo} já está na lista.`)
        else setAviso('Código não reconhecido. Use o link da tag ou os 5 caracteres (ex.: NTBY6).')
    }

    const { fila } = estado
    const conexao = !estado.sistemaPronto
        ? 'Não conectado'
        : estado.logado
          ? 'Conectado ao sistema Emerdog'
          : 'Janela aberta: faça login no sistema Emerdog'

    const contagem = fila.reduce((c, i) => ({ ...c, [i.status]: (c[i.status] || 0) + 1 }), {})
    const estadoConexao = !estado.sistemaPronto ? 'off' : estado.logado ? 'ok' : 'aviso'

    return (
        <section className="config_etiquetas_card config_etiquetas_qr">
            <header className="qr_topo">
                <div>
                    <h2 className="config_etiquetas_h2 qr_titulo">Ler QR das tags</h2>
                    <p className="qr_sub">
                        Leia pela câmera, pela tela, por imagem, pelo leitor USB ou digitando. Cada tag abre a
                        página de teste uma vez (o tutor recebe o aviso) e o endereço entra na prévia abaixo.
                    </p>
                </div>
                <div className="qr_conexao">
                    <span className={`qr_pilula is-${estadoConexao}`}>
                        <i aria-hidden="true" />
                        {conexao}
                    </span>
                    <button
                        type="button"
                        className={buttonClassName(estado.logado ? { variant: 'secondary', size: 'sm' } : { size: 'sm' })}
                        disabled={disabled}
                        onClick={() => {
                            if (!ponteRef.current?.conectar()) setAviso(MOTIVOS.janela_bloqueada)
                        }}
                    >
                        {estado.sistemaPronto ? 'Reconectar' : 'Conectar'}
                    </button>
                </div>
            </header>

            {aviso ? <p className="config_etiquetas_alerta qr_aviso" role="status">{aviso}</p> : null}

            <div className="qr_grade">
                <LeitorCamera
                    onLido={adicionar}
                    onAntesDeIniciar={() => ponteRef.current?.abrirJanelaTeste()}
                    disabled={disabled}
                />

                <div className="qr_lado">
                    <form
                        className="qr_digitar"
                        onSubmit={(e) => {
                            e.preventDefault()
                            adicionar(entrada)
                            setEntrada('')
                        }}
                    >
                        <label className="qr_rotulo" htmlFor="qr_entrada">
                            Leitor USB ou código
                        </label>
                        <div className="qr_digitar_linha">
                            <input
                                id="qr_entrada"
                                className="config_etiquetas_qr_input qr_entrada"
                                value={entrada}
                                onChange={(e) => setEntrada(e.target.value)}
                                placeholder="NTBY6"
                                disabled={disabled}
                                autoComplete="off"
                                spellCheck={false}
                            />
                            <button type="submit" className={buttonClassName()} disabled={disabled || !entrada.trim()}>
                                Adicionar
                            </button>
                        </div>
                    </form>

                    <div className="qr_lista_topo">
                        <span className="qr_rotulo">Tags lidas</span>
                        <span className="qr_contagem">
                            {fila.length ? (
                                <>
                                    {contagem.ok ? <b className="is-ok">{contagem.ok} prontas</b> : null}
                                    {contagem.erro ? <b className="is-erro">{contagem.erro} com erro</b> : null}
                                    {fila.length - (contagem.ok || 0) - (contagem.erro || 0) ? (
                                        <b>{fila.length - (contagem.ok || 0) - (contagem.erro || 0)} em andamento</b>
                                    ) : null}
                                </>
                            ) : null}
                        </span>
                    </div>

                    {fila.length ? (
                        <ul className="qr_fila" aria-label="Tags lidas">
                            {fila.map((i) => (
                                <li key={i.id} className={`qr_item is-${i.status}`}>
                                    <code className="qr_codigo">{i.codigo}</code>
                                    <div className="qr_item_meio">
                                        <strong>{i.tutorNome || 'Tutor ainda não lido'}</strong>
                                        <span className={`qr_selo is-${i.status}`}>
                                            {STATUS[i.status]}
                                            {i.status === 'ok' && repetidas[i.id] ? ' · etiqueta igual já na prévia (não duplicou)' : ''}
                                            {i.motivo ? ` · ${MOTIVOS[i.motivo] || i.motivo}` : ''}
                                        </span>
                                    </div>
                                    <div className="qr_item_acoes">
                                        {i.status === 'erro' ? (
                                            <button
                                                type="button"
                                                className={buttonClassName({ variant: 'secondary', size: 'sm' })}
                                                onClick={() => ponteRef.current?.tentarDeNovo(i.id)}
                                                title={i.tutorNome ? 'Repete só a busca do endereço' : 'Abre a página da tag de novo (novo aviso ao tutor)'}
                                            >
                                                Tentar de novo
                                            </button>
                                        ) : null}
                                        {i.status === 'erro' || i.status === 'ok' ? (
                                            <button
                                                type="button"
                                                className="qr_tirar"
                                                onClick={() => ponteRef.current?.remover(i.id)}
                                                aria-label={`Tirar ${i.codigo} da lista`}
                                                title="Tirar da lista"
                                            >
                                                ×
                                            </button>
                                        ) : null}
                                    </div>
                                </li>
                            ))}
                        </ul>
                    ) : (
                        <div className="qr_vazio">
                            Nenhuma tag lida ainda.
                            <br />
                            Aponte uma tag para a câmera ou digite o código.
                        </div>
                    )}
                </div>
            </div>
        </section>
    )
}
