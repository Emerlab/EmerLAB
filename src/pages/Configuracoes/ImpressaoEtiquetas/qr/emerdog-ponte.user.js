// ==UserScript==
// @name         EmerLAB ponte (etiquetas por QR)
// @namespace    emerlab
// @version      2.0.7
// @description  Lê o tutor na página da tag (Ler.aspx) e o endereço na ficha do cliente, e manda só para o EmerLAB. Nunca salva nada.
// @match        https://sistema.emerdog.com.br/*
// @grant        none
// @run-at       document-idle
// ==/UserScript==

// Contrato: docs/superpowers/specs/2026-12-03-etiquetas-por-qr-design.md (seção 5).
// Sucessor do userscript v1.2: em vez de postMessage(..., '*'), envia só para ORIGENS_OK.
// Este arquivo não é importado pelo app; é instalado à mão no Tampermonkey.

;(function () {
    'use strict'

    const ORIGENS_OK = [
        'https://emerlab.com.br',
        'https://www.emerlab.com.br',
        'http://localhost:5173',
    ]
    const JANELA_SISTEMA = 'emerlab_ponte_sistema'
    const VERSAO = 1
    const RE_CODIGO = /^[A-Z0-9]{5}$/
    const PROIBIDOS = /SALVAR|INCLUIR|EXCLU|PAGAR|EXPORTAR|ADICIONAR/i

    // Tudo que depende do layout do sistema fica aqui (ajustar no teste real).
    const SEL = {
        loginSenha: 'input[type="password"]',
        menuPessoa: 'Pessoa',
        linkClientes: 'a[href*="LCliente"]',
        fichaNome: '[name="atCliente.Nome"]',
        fichaTipoLogradouro: 'select[name="atCliente.IdTpLogradouro"]',
        fichaEndereco: '[name="atCliente.Endereco"]',
        fichaNumero: '[name="atCliente.Numero"]',
        fichaComplemento: '[name="atCliente.Complemento"]',
        fichaBairro: '[name="atCliente.DesBairro"]',
        botaoFiltrar: /PESQUISAR|FILTRAR|BUSCAR/i,
        botaoVoltar: /^\s*VOLTAR\s*$/i,
    }

    const txt = (v) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, 200)
    const norm = (v) => txt(v).normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase()
    const esperar = (ms) => new Promise((r) => setTimeout(r, ms))

    async function aguardar(fn, ms = 12000) {
        const fim = Date.now() + ms
        while (Date.now() < fim) {
            const v = fn()
            if (v) return v
            await esperar(200)
        }
        return null
    }

    function enviar(destino, origem, msg) {
        if (!destino || !ORIGENS_OK.includes(origem)) return
        destino.postMessage({ fonte: 'emerdog', versao: VERSAO, ...msg }, origem)
    }

    function clicar(el) {
        if (!el) return false
        if (PROIBIDOS.test(el.textContent || '') || PROIBIDOS.test(el.value || '') || PROIBIDOS.test(el.title || '')) {
            throw new Error('botao_proibido')
        }
        el.click()
        return true
    }

    const porTexto = (seletor, re) =>
        [...document.querySelectorAll(seletor)].find((el) => re.test(txt(el.textContent || el.value)))

    function definirValor(el, valor) {
        const proto = el instanceof HTMLSelectElement ? HTMLSelectElement.prototype : HTMLInputElement.prototype
        Object.getOwnPropertyDescriptor(proto, 'value').set.call(el, valor)
        el.dispatchEvent(new Event('input', { bubbles: true }))
        el.dispatchEvent(new Event('change', { bubbles: true }))
    }

    function valorDe(el) {
        if (!el) return ''
        if (el instanceof HTMLSelectElement) return txt(el.selectedOptions[0]?.textContent)
        return txt(el.value ?? el.textContent)
    }

    // Acha o campo pelo texto do rótulo (label ou célula/div vizinha). Aceita vários nomes.
    function campoPorRotulo(...rotulos) {
        const alvos = rotulos.map(norm)
        const bate = (t) => {
            const n = norm(t).replace(/[:*]/g, '').trim()
            return n && alvos.some((a) => n === a)
        }
        const labels = [...document.querySelectorAll('label, th, td, span, div, b, strong, p')].filter(
            (l) => l.children.length <= 1 && bate(l.textContent),
        )
        const CAMPOS = 'input:not([type="hidden"]):not([type="checkbox"]):not([type="password"]), select, textarea'
        const todos = [...document.querySelectorAll(CAMPOS)]
        let vazio = null
        for (const label of labels) {
            // 1º campo que vem depois do rótulo na página (rótulo em cima da caixa, como na ficha)
            const campo =
                (label.htmlFor && document.getElementById(label.htmlFor)) ||
                todos.find((c) => label.compareDocumentPosition(c) & Node.DOCUMENT_POSITION_FOLLOWING)
            if (!campo) continue
            if (valorDe(campo)) return campo
            vazio ??= campo
        }
        return vazio
    }

    // ---------- Página da tag (Ler.aspx): lê tutor e avisa quem abriu ----------
    function paginaTag() {
        const codigo = txt(new URLSearchParams(location.search).get('id')).toUpperCase()
        if (!RE_CODIGO.test(codigo) || !window.opener) return
        aguardar(() => {
            const m = /Tutor:\s*([^\n]+)/i.exec(document.body?.innerText || '')
            return m ? txt(m[1]) : null
        }, 20000).then((tutor) => {
            for (const origem of ORIGENS_OK) {
                try {
                    enviar(window.opener, origem, { tipo: 'tutor', codigo, tutor: tutor || '' })
                } catch {
                    /* origem diferente: o navegador descarta */
                }
            }
        })
    }

    // ---------- Janela "sistema": busca o endereço navegando por dentro do app ----------
    const logado = () => !document.querySelector(SEL.loginSenha)
    let ocupado = false

    async function abrirListaClientes() {
        let link = document.querySelector(SEL.linkClientes)
        if (!link) {
            clicar(porTexto('a, button, span', new RegExp(`^${SEL.menuPessoa}$`, 'i')))
            link = await aguardar(() => document.querySelector(SEL.linkClientes), 4000)
        }
        if (!link) throw new Error('menu_clientes')
        clicar(link)
        return aguardar(() => document.querySelector('table'))
    }

    // Lista de clientes: a linha de filtros fica no cabeçalho da tabela, uma caixa por coluna
    // (colunas Name, CPF / CNPJ, Cidade, Status). Acha a coluna "Name/Nome" e pega a caixa dela.
    function campoFiltroNome() {
        const tabela = document.querySelector('table')
        if (!tabela) return null
        const ths = [...tabela.querySelectorAll('thead tr:first-child th, thead tr:first-child td')]
        const col = ths.findIndex((th) => /^(NAME|NOME)\b/.test(norm(th.textContent)))
        const linhas = [...tabela.querySelectorAll('thead tr')]
        for (const tr of linhas.slice(1)) {
            const celula = tr.children[col >= 0 ? col : 0]
            const input = celula?.querySelector('input[type="text"], input:not([type])')
            if (input) return input
        }
        return tabela.querySelector('thead input[type="text"], thead input:not([type])')
    }

    function teclar(el, key) {
        for (const tipo of ['keydown', 'keypress', 'keyup']) {
            el.dispatchEvent(new KeyboardEvent(tipo, { key, code: key, keyCode: 13, which: 13, bubbles: true }))
        }
    }

    // Status: pode ser <select> ou um dropdown próprio do Blazor; tenta os dois, sem travar se não der.
    async function liberarFiltroStatus() {
        const sel = [...document.querySelectorAll('table thead select')].find((s) =>
            [...s.options].some((o) => /^ativo$/i.test(txt(o.textContent))),
        )
        if (sel) {
            const todos = [...sel.options].find((o) => /todos|inativo|^$|selecione/i.test(txt(o.textContent)))
            if (todos) definirValor(sel, todos.value)
            return
        }
        const botao = [...document.querySelectorAll('table thead button, table thead .dropdown-toggle, table thead [role="button"]')].find(
            (b) => /^ativo$/i.test(txt(b.textContent)),
        )
        if (!botao) return
        clicar(botao)
        const opcao = await aguardar(
            () =>
                [...document.querySelectorAll('.dropdown-menu a, .dropdown-menu button, [role="option"], li')].find((o) =>
                    /^(todos|inativo)$/i.test(txt(o.textContent)),
                ),
            2000,
        )
        if (opcao) clicar(opcao)
        await esperar(600)
    }

    async function filtrar(tutor, liberarStatus) {
        const input = await aguardar(campoFiltroNome)
        if (!input) throw new Error('filtro_nome')
        if (liberarStatus) await liberarFiltroStatus()
        input.focus()
        definirValor(input, tutor)
        teclar(input, 'Enter')
        input.blur()
        // espera a tabela refletir o filtro (o Blazor atualiza o corpo da tabela)
        await aguardar(() => {
            const linhas = [...document.querySelectorAll('table tbody tr')]
            return linhas.length && linhas.every((tr) => norm(tr.textContent).includes(norm(tutor)) || /nenhum|sem registro/i.test(tr.textContent))
        }, 6000)
        await esperar(300)
    }

    const linhasDoTutor = (tutor) =>
        [...document.querySelectorAll('table tbody tr')].filter((tr) => norm(tr.textContent).includes(norm(tutor)))

    function abrirLinha(tr) {
        const alvo =
            [...tr.querySelectorAll('a, button')].find((b) => /editar|abrir|visualizar|ver/i.test(`${b.title} ${b.textContent}`)) ||
            tr.cells[0] ||
            tr
        clicar(alvo)
        // algumas grades abrem com duplo clique na linha
        setTimeout(() => {
            if (!document.querySelector(SEL.fichaNome)) tr.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }))
        }, 1500)
    }

    function fichaTemTag(codigo) {
        return [...document.querySelectorAll('table td')].some((td) => txt(td.textContent).toUpperCase() === codigo)
    }

    // Lê o valor mostrado logo abaixo de um rótulo, seja <select>, <input> ou dropdown próprio (div/botão).
    function textoAbaixoDoRotulo(...rotulos) {
        const alvos = rotulos.map(norm)
        const labels = [...document.querySelectorAll('label, span, div, b, strong, p')].filter(
            (l) => !l.querySelector('input, select, textarea') && alvos.includes(norm(l.textContent).replace(/[:*]/g, '').trim()),
        )
        for (const label of labels) {
            let col = label.parentElement
            for (let i = 0; i < 3 && col; i++) {
                const resto = [...col.children].filter((c) => c !== label && !c.contains(label))
                if (resto.length) {
                    const sel = col.querySelector('select')
                    if (sel && !sel.contains(label)) {
                        const v = valorDe(sel)
                        if (v) return { valor: v, html: col.outerHTML }
                    }
                    const inp = col.querySelector('input:not([type="hidden"]):not([type="password"])')
                    if (inp?.value) return { valor: txt(inp.value), html: col.outerHTML }
                    const visivel = resto
                        .map((c) => txt(c.innerText || c.textContent))
                        .find((t) => t && !/^(selecione|escolha)/i.test(t))
                    if (visivel) return { valor: txt(visivel.split('\n')[0]), html: col.outerHTML }
                    break
                }
                col = col.parentElement
            }
        }
        return { valor: '', html: '' }
    }

    const UFS = 'AC AL AP AM BA CE DF ES GO MA MT MS MG PA PB PR PE PI RJ RN RS RO RR SC SP SE TO'.split(' ')

    // Estado/Cidade são selects sem name: o do estado mostra uma sigla de UF; o da cidade vem logo depois.
    function estadoECidadePelosMenus() {
        const selects = [...document.querySelectorAll('select')]
        const i = selects.findIndex((s) => UFS.includes(valorDe(s).toUpperCase()))
        if (i < 0) return null
        const cidade = valorDe(selects[i + 1])
        return { uf: valorDe(selects[i]).toUpperCase(), cidade: /^(selecione|escolha)/i.test(cidade) ? '' : cidade }
    }

    function lerFicha() {
        const q = (seletor, ...rotulos) => valorDe(document.querySelector(seletor)) || valorDe(campoPorRotulo(...rotulos))
        const dados = {
            nome: q(SEL.fichaNome, 'Nome', 'Name'),
            tipoLogradouro: q(SEL.fichaTipoLogradouro, 'Tipo Logradouro', 'Tipo de Logradouro', 'Logradouro'),
            logradouro: q(SEL.fichaEndereco, 'Endereço', 'Endereco', 'Rua'),
            numero: q(SEL.fichaNumero, 'Número', 'Numero', 'Nº', 'N°'),
            complemento: q(`${SEL.fichaComplemento}, [name*="omplemento" i], [id*="omplemento" i]`, 'Complemento', 'Compl', 'Compl.'),
            bairro: q(SEL.fichaBairro, 'Bairro'),
            cidade: q('[name*="cidade" i], [name*="munic" i]', 'Cidade', 'Município', 'Municipio'),
            uf: q('[name$="IdEstado" i], [name$=".Estado" i], [name$="Uf" i], [name$="IdUF" i]', 'Estado', 'UF'),
            cep: q('[name*="cep" i], [id*="cep" i], [placeholder*="cep" i], [placeholder="_____-___"], [placeholder="00000-000"]', 'CEP', 'C.E.P.'),
        }
        // CEP sem name no formulário: reconhece pelo formato do valor (8 dígitos, com ou sem traço).
        if (!/\d{5}-?\d{3}/.test(dados.cep)) {
            const campo = [...document.querySelectorAll('input:not([type="hidden"]):not([type="password"])')].find((i) =>
                /^\s*\d{2}\.?\d{3}-?\d{3}\s*$/.test(i.value),
            )
            dados.cep = campo ? txt(campo.value) : ''
        }
        const menus = estadoECidadePelosMenus()
        if (menus?.uf) dados.uf = menus.uf
        if (menus?.cidade) dados.cidade = menus.cidade
        // Reserva: lê o que está visível abaixo do rótulo (dropdowns próprios do sistema).
        const estado = textoAbaixoDoRotulo('Estado', 'UF')
        const cidade = textoAbaixoDoRotulo('Cidade', 'Município', 'Municipio')
        if (!menus?.uf && estado.valor) dados.uf = estado.valor
        if (!menus?.cidade && cidade.valor) dados.cidade = cidade.valor
        if (!menus?.cidade && !cidade.valor && norm(dados.cidade) === norm(dados.bairro)) dados.cidade = ''
        if (!menus?.uf && !estado.valor && norm(dados.uf) === norm(dados.bairro)) dados.uf = ''
        if (!dados.uf || !dados.cidade) {
            console.info('[EmerLAB ponte] menus da ficha (texto escolhido)', [...document.querySelectorAll('select')].map(valorDe))
        }
        if (/^(selecione|escolha)/i.test(dados.tipoLogradouro)) dados.tipoLogradouro = ''
        if (/^(selecione|escolha)/i.test(dados.uf)) dados.uf = ''
        if (/^(selecione|escolha)/i.test(dados.cidade)) dados.cidade = ''
        // Sem dump de campos: a ficha tem senha, CPF e telefone. Só o que vai para a etiqueta.
        console.info('[EmerLAB ponte] endereço lido', dados)
        return dados
    }

    async function voltar() {
        clicar(porTexto('button, a, input[type="button"]', SEL.botaoVoltar))
        await aguardar(() => !document.querySelector(SEL.fichaNome) && document.querySelector('table'))
    }

    async function procurar(codigo, tutor) {
        for (const liberarStatus of [false, true]) {
            await abrirListaClientes()
            await filtrar(tutor, liberarStatus)
            const total = linhasDoTutor(tutor).length
            for (let i = 0; i < total; i++) {
                const tr = linhasDoTutor(tutor)[i]
                if (!tr) break
                abrirLinha(tr)
                if (!(await aguardar(() => document.querySelector(SEL.fichaNome)))) throw new Error('ficha')
                await esperar(500)
                if (fichaTemTag(codigo)) {
                    await aguardar(() => estadoECidadePelosMenus()?.cidade, 5000)
                    const dados = lerFicha()
                    await voltar()
                    return dados
                }
                await voltar()
            }
        }
        return null
    }

    async function buscar(ev, d) {
        const responder = (msg) => enviar(ev.source, ev.origin, { id: d.id, codigo: d.codigo, ...msg })
        const codigo = txt(d.codigo).toUpperCase()
        const tutor = txt(d.tutor)
        if (!RE_CODIGO.test(codigo) || !tutor) return responder({ tipo: 'erro', motivo: 'qr_nao_encontrado' })
        if (!logado()) return responder({ tipo: 'erro', motivo: 'nao_logado' })
        if (ocupado) return
        ocupado = true
        try {
            const dados = await procurar(codigo, tutor)
            if (!dados) return responder({ tipo: 'erro', motivo: 'tutor_nao_encontrado' })
            if (!dados.nome || !dados.logradouro) return responder({ tipo: 'erro', motivo: 'tutor_nao_encontrado' })
            responder({ tipo: 'dados', tutor: dados })
        } catch (e) {
            console.warn('[EmerLAB ponte]', e)
            responder({ tipo: 'erro', motivo: logado() ? `erro_${txt(e?.message) || 'desconhecido'}` : 'nao_logado' })
        } finally {
            ocupado = false
        }
    }

    function janelaSistema() {
        window.addEventListener('message', (ev) => {
            if (!ORIGENS_OK.includes(ev.origin)) return
            const d = ev.data
            if (!d || d.fonte !== 'emerlab' || d.versao !== VERSAO) return
            if (d.tipo === 'ping') enviar(ev.source, ev.origin, { tipo: 'pronto', logado: logado() })
            else if (d.tipo === 'buscar') void buscar(ev, d)
        })
    }

    if (/\/Ler\.aspx$/i.test(location.pathname)) paginaTag()
    else if (window.name === JANELA_SISTEMA) janelaSistema()
})()
