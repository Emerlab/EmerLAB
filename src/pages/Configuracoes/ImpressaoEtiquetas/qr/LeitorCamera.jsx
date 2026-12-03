import React, { useCallback, useEffect, useRef, useState } from 'react'
import { buttonClassName } from '../../../../components/ui'

const LARGURA_MAX = 960
const INTERVALO_MS = 200
const ESPERA_REPETIDO_MS = 4000

let jsQRPromessa = null
const carregarJsQR = () => (jsQRPromessa ??= import('jsqr').then((m) => m.default))

const temBarcodeDetector = () => typeof window !== 'undefined' && 'BarcodeDetector' in window

/** Lê QR de um vídeo ou imagem: BarcodeDetector quando existe, senão jsQR num canvas. */
async function decodificar(fonte, canvas, detectorRef) {
    if (temBarcodeDetector()) {
        try {
            detectorRef.current ??= new window.BarcodeDetector({ formats: ['qr_code'] })
            const r = await detectorRef.current.detect(fonte)
            if (r.length) {
                return r.map((c) => ({ texto: c.rawValue, pontos: c.cornerPoints?.map((p) => ({ x: p.x, y: p.y })) }))
            }
            return []
        } catch {
            /* cai para o jsQR */
        }
    }
    const jsQR = await carregarJsQR()
    const w0 = fonte.videoWidth || fonte.naturalWidth || fonte.width
    const h0 = fonte.videoHeight || fonte.naturalHeight || fonte.height
    if (!w0 || !h0) return []
    const escala = Math.min(1, LARGURA_MAX / w0)
    const w = Math.round(w0 * escala)
    const h = Math.round(h0 * escala)
    canvas.width = w
    canvas.height = h
    const ctx = canvas.getContext('2d', { willReadFrequently: true })
    ctx.drawImage(fonte, 0, 0, w, h)
    const r = jsQR(ctx.getImageData(0, 0, w, h).data, w, h, { inversionAttempts: 'attemptBoth' })
    if (!r) return []
    const l = r.location
    const pts = [l.topLeftCorner, l.topRightCorner, l.bottomRightCorner, l.bottomLeftCorner].map((p) => ({
        x: p.x / escala,
        y: p.y / escala,
    }))
    return [{ texto: r.data, pontos: pts }]
}

function bipe() {
    try {
        const Ctx = window.AudioContext || window.webkitAudioContext
        const ac = new Ctx()
        const o = ac.createOscillator()
        const g = ac.createGain()
        o.frequency.value = 1200
        g.gain.value = 0.08
        o.connect(g).connect(ac.destination)
        o.start()
        o.stop(ac.currentTime + 0.09)
        o.onended = () => ac.close()
    } catch {
        /* sem áudio */
    }
}

const ler = (k, padrao) => {
    try {
        const v = localStorage.getItem(`emerlab_qr_${k}`)
        return v == null ? padrao : JSON.parse(v)
    } catch {
        return padrao
    }
}
const gravar = (k, v) => {
    try {
        localStorage.setItem(`emerlab_qr_${k}`, JSON.stringify(v))
    } catch {
        /* modo privado */
    }
}

/**
 * Leitor de QR com câmera, tela compartilhada ou imagem.
 * onLido(texto) recebe cada QR (repetidos em 4 s são ignorados);
 * onAntesDeIniciar() roda no clique (gesto do usuário), antes de pedir a câmera.
 */
export default function LeitorCamera({ onLido, onAntesDeIniciar, disabled }) {
    const [cameras, setCameras] = useState([])
    const [cameraId, setCameraId] = useState(() => ler('camera', ''))
    const [fonte, setFonte] = useState(null) // 'camera' | 'tela' | null
    const [espelhar, setEspelhar] = useState(() => ler('espelhar', false))
    const [comBipe, setComBipe] = useState(() => ler('bipe', true))
    const [status, setStatus] = useState('')
    const [ultimo, setUltimo] = useState('')
    const [flash, setFlash] = useState(0)
    const [arrastando, setArrastando] = useState(false)

    const videoRef = useRef(null)
    const overlayRef = useRef(null)
    const canvasRef = useRef(null)
    const streamRef = useRef(null)
    const detectorRef = useRef(null)
    const recentesRef = useRef(new Map())
    const onLidoRef = useRef(onLido)
    const bipeRef = useRef(comBipe)
    useEffect(() => {
        onLidoRef.current = onLido
        bipeRef.current = comBipe
    }, [onLido, comBipe])

    const motor = temBarcodeDetector() ? 'leitor do navegador' : 'jsQR'

    const listarCameras = useCallback(async () => {
        try {
            const todos = await navigator.mediaDevices.enumerateDevices()
            setCameras(todos.filter((d) => d.kind === 'videoinput'))
        } catch {
            setCameras([])
        }
    }, [])

    useEffect(() => {
        if (navigator.mediaDevices?.enumerateDevices) void listarCameras()
    }, [listarCameras])

    const entregar = useCallback((resultados) => {
        const agora = Date.now()
        let algum = false
        for (const { texto } of resultados) {
            if (!texto) continue
            if (agora - (recentesRef.current.get(texto) || 0) < ESPERA_REPETIDO_MS) continue
            recentesRef.current.set(texto, agora)
            algum = true
            setUltimo(texto)
            onLidoRef.current?.(texto)
        }
        if (algum) {
            setFlash((n) => n + 1)
            if (bipeRef.current) bipe()
        }
    }, [])

    const parar = useCallback(() => {
        streamRef.current?.getTracks().forEach((t) => t.stop())
        streamRef.current = null
        setFonte(null)
        setStatus('')
    }, [])

    useEffect(() => () => streamRef.current?.getTracks().forEach((t) => t.stop()), [])

    const iniciar = async (tipo, id = cameraId) => {
        onAntesDeIniciar?.()
        streamRef.current?.getTracks().forEach((t) => t.stop())
        try {
            const stream =
                tipo === 'tela'
                    ? await navigator.mediaDevices.getDisplayMedia({ video: true, audio: false })
                    : await navigator.mediaDevices.getUserMedia({
                          video: id
                              ? { deviceId: { exact: id }, width: { ideal: 1280 }, height: { ideal: 720 } }
                              : { facingMode: 'environment', width: { ideal: 1280 }, height: { ideal: 720 } },
                          audio: false,
                      })
            streamRef.current = stream
            stream.getVideoTracks()[0]?.addEventListener('ended', parar)
            setFonte(tipo)
            setStatus(tipo === 'tela' ? 'Lendo a tela compartilhada…' : 'Aponte a tag para a câmera.')
            if (tipo === 'camera') void listarCameras() // nomes só aparecem depois da permissão
        } catch (e) {
            setFonte(null)
            setStatus(
                e?.name === 'NotAllowedError'
                    ? 'Permissão negada. Libere a câmera no cadeado da barra de endereço.'
                    : `Não foi possível iniciar: ${e?.message || e}`,
            )
        }
    }

    // Laço de leitura enquanto há vídeo
    useEffect(() => {
        if (!fonte) return undefined
        const video = videoRef.current
        const overlay = overlayRef.current
        video.srcObject = streamRef.current
        void video.play().catch(() => {})
        let vivo = true
        let limparEm = 0
        const ciclo = async () => {
            if (!vivo) return
            if (video.readyState >= 2) {
                let r = []
                try {
                    r = await decodificar(video, canvasRef.current, detectorRef)
                } catch {
                    r = []
                }
                if (!vivo) return
                overlay.width = video.videoWidth
                overlay.height = video.videoHeight
                const ctx = overlay.getContext('2d')
                if (r.length) {
                    ctx.clearRect(0, 0, overlay.width, overlay.height)
                    ctx.lineWidth = Math.max(3, overlay.width / 160)
                    ctx.strokeStyle = '#34c759'
                    for (const { pontos } of r) {
                        if (!pontos?.length) continue
                        ctx.beginPath()
                        pontos.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)))
                        ctx.closePath()
                        ctx.stroke()
                    }
                    limparEm = Date.now() + 600
                    entregar(r)
                } else if (Date.now() > limparEm) {
                    ctx.clearRect(0, 0, overlay.width, overlay.height)
                }
            }
            if (vivo) setTimeout(ciclo, INTERVALO_MS)
        }
        void ciclo()
        return () => {
            vivo = false
        }
    }, [fonte, entregar])

    const lerImagem = async (arquivo) => {
        if (!arquivo || !arquivo.type.startsWith('image/')) return
        onAntesDeIniciar?.()
        const url = URL.createObjectURL(arquivo)
        try {
            const img = new Image()
            img.src = url
            await img.decode()
            const r = await decodificar(img, canvasRef.current, detectorRef)
            if (r.length) {
                recentesRef.current.clear()
                entregar(r)
                setStatus(`QR lido da imagem ${arquivo.name}.`)
            } else setStatus(`Nenhum QR encontrado em ${arquivo.name}.`)
        } catch {
            setStatus('Não consegui abrir a imagem.')
        } finally {
            URL.revokeObjectURL(url)
        }
    }

    const semCamera = !navigator.mediaDevices?.getUserMedia

    return (
        <div
            className={`config_etiquetas_leitor${arrastando ? ' is-arrastando' : ''}`}
            onDragOver={(e) => {
                e.preventDefault()
                setArrastando(true)
            }}
            onDragLeave={() => setArrastando(false)}
            onDrop={(e) => {
                e.preventDefault()
                setArrastando(false)
                void lerImagem(e.dataTransfer.files?.[0])
            }}
        >
            <div className={`config_etiquetas_leitor_video${fonte ? ' is-ativo' : ' is-parado'}`}>
                <video ref={videoRef} muted playsInline className={espelhar && fonte === 'camera' ? 'is-espelhado' : ''} />
                <canvas ref={overlayRef} className={espelhar && fonte === 'camera' ? 'is-espelhado' : ''} />
                {fonte === 'camera' ? <div className="config_etiquetas_leitor_mira" aria-hidden="true" /> : null}
                <div key={flash} className={flash ? 'config_etiquetas_leitor_flash' : ''} aria-hidden="true" />
                {!fonte ? (
                    <button
                        type="button"
                        className="config_etiquetas_leitor_vazio"
                        disabled={disabled || semCamera}
                        onClick={() => void iniciar('camera')}
                    >
                        <svg viewBox="0 0 24 24" width="40" height="40" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
                            <path d="M4 8V5a1 1 0 0 1 1-1h3M16 4h3a1 1 0 0 1 1 1v3M20 16v3a1 1 0 0 1-1 1h-3M8 20H5a1 1 0 0 1-1-1v-3" />
                            <rect x="8" y="8" width="8" height="8" rx="1" />
                        </svg>
                        <span>{semCamera ? 'Este navegador não dá acesso à câmera' : 'Clique para iniciar a câmera'}</span>
                        <small>ou solte uma imagem com QR aqui</small>
                    </button>
                ) : null}
                {fonte ? <span className="config_etiquetas_leitor_aovivo">{fonte === 'tela' ? 'Lendo a tela' : 'Ao vivo'}</span> : null}
                {ultimo ? (
                    <span className="config_etiquetas_leitor_ultimo" title="Último QR lido">
                        {ultimo}
                    </span>
                ) : null}
            </div>
            <canvas ref={canvasRef} hidden />

            <div className="config_etiquetas_leitor_barra">
                <select
                    className="config_etiquetas_qr_input config_etiquetas_leitor_select"
                    value={cameraId}
                    aria-label="Câmera"
                    disabled={disabled || semCamera}
                    onChange={(e) => {
                        setCameraId(e.target.value)
                        gravar('camera', e.target.value)
                        if (fonte === 'camera') void iniciar('camera', e.target.value)
                    }}
                >
                    <option value="">Câmera padrão (traseira, se houver)</option>
                    {cameras.map((c, i) => (
                        <option key={c.deviceId || i} value={c.deviceId}>
                            {c.label || `Câmera ${i + 1}`}
                        </option>
                    ))}
                </select>
                {fonte === 'camera' ? (
                    <button type="button" className={buttonClassName({ variant: 'secondary' })} onClick={parar}>
                        Parar câmera
                    </button>
                ) : (
                    <button type="button" className={buttonClassName()} disabled={disabled || semCamera} onClick={() => void iniciar('camera')}>
                        Iniciar câmera
                    </button>
                )}
                {fonte === 'tela' ? (
                    <button type="button" className={buttonClassName({ variant: 'secondary' })} onClick={parar}>
                        Parar leitura da tela
                    </button>
                ) : (
                    <button
                        type="button"
                        className={buttonClassName({ variant: 'secondary' })}
                        disabled={disabled || !navigator.mediaDevices?.getDisplayMedia}
                        onClick={() => void iniciar('tela')}
                        title="Lê QR codes que estão na sua tela (outra janela, PDF, imagem)"
                    >
                        Ler da tela
                    </button>
                )}
                <label className={buttonClassName({ variant: 'secondary' })}>
                    Imagem…
                    <input
                        type="file"
                        accept="image/*"
                        hidden
                        disabled={disabled}
                        onChange={(e) => {
                            void lerImagem(e.target.files?.[0])
                            e.target.value = ''
                        }}
                    />
                </label>
            </div>

            <div className="config_etiquetas_leitor_opcoes">
                <label>
                    <input
                        type="checkbox"
                        checked={comBipe}
                        onChange={(e) => {
                            setComBipe(e.target.checked)
                            gravar('bipe', e.target.checked)
                        }}
                    />{' '}
                    Bipe
                </label>
                <label>
                    <input
                        type="checkbox"
                        checked={espelhar}
                        onChange={(e) => {
                            setEspelhar(e.target.checked)
                            gravar('espelhar', e.target.checked)
                        }}
                    />{' '}
                    Espelhar
                </label>
                <span className="config_etiquetas_leitor_motor">Leitor: {motor}</span>
            </div>
            {status ? <p className="config_etiquetas_leitor_status" role="status">{status}</p> : null}
        </div>
    )
}
