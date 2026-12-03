# Etiquetas por QR code (leitor no EmerLAB + ponte com o sistema Emerdog): desenho

Data: 2026-12-03 · Estado: **investigação concluída em 03/12/2026; próxima etapa: userscript da ponte (seção 9, item 2)** · Autor: Pedro Bossle (EmerLAB) com Claude

## 1. Intenção

Hoje a etiqueta de endereço do tutor sai do sistema Emerdog (`sistema.emerdog.com.br` → Relatório Gerencial → Etiqueta). Depois ela é importada em PDF na tela **Configurações → Impressão de Etiquetas** do EmerLAB, que gera a folha Colacril CA4263. Para montar a lista, alguém precisa descobrir de quem é cada tag, cliente por cliente.

O objetivo é **ler o QR da tag do pet e ter a etiqueta pronta**. Lido o QR, o EmerLAB busca no sistema Emerdog o nome e o endereço completo do tutor. Os dados entram direto na prévia de etiquetas, que já existe.

## 2. O que já existe (e vamos reaproveitar)

| Peça | Onde | O que faz hoje |
| --- | --- | --- |
| Leitor QR em HTML | `Leitor_QR_Code.html` (fora do repo) | Câmera ou tela, com BarcodeDetector nativo, depois ZXing-wasm, depois jsQR. Faz realce de contraste, zoom, cooldown de repetidos e digitação manual do código. Abre o link da tag numa janela mini e recebe o **nome do tutor** por `postMessage` de um script do Tampermonkey que roda no sistema Emerdog (origem conferida, `fonte: 'emerdog'`). |
| Script Tampermonkey | navegador do Pedro (fora do repo) | Na página da tag, lê o tutor e manda para quem abriu a janela. |
| Impressão de Etiquetas | `src/pages/Configuracoes/ImpressaoEtiquetas/ConfigImpressaoEtiquetas.jsx` + `src/lib/configuracoes/etiquetasEndereco.js` | Importa PDF, Excel ou CSV, mostra a prévia editável com avisos (`avisosEtiqueta`) e gera o PDF (`gerarPdfEtiquetasEndereco`). Cada registro tem `{ nome, endereco, localidade, cep }`. |
| Permissão | `configuracoes.impressao_etiquetas` em `src/lib/permissionCatalog.js` | Controla o acesso à tela. |

## 3. Restrições do sistema Emerdog (verificadas em 03/12/2026)

- É **Blazor Server** (`_framework/blazor.web.js` + SignalR em `/_blazor`). **Não há API JSON.** Os dados chegam como diferenças de tela pelo WebSocket, então engenharia reversa de API não se aplica.
- **A sessão vive no circuito Blazor.** Carregar uma URL interna direto (por exemplo, abrir `/Pessoa/LCliente` na barra de endereço) caiu na tela de login. Ou seja, a automação precisa navegar **por dentro do app** (clicando no menu e nas linhas), não por `location.href`.
- A ficha do animal (`/Pessoa/CAnimal`) tem o nome, o tutor (um select com o nome), a espécie, a raça, o QR Code (5 caracteres, ex.: `NTBY6`), o porte, o sexo e a tabela de planos com a coluna "Situação" (ATIVO). Os campos têm ids estáveis do tipo `atAnimal.Nome`, `atAnimal.Qrcode`, `atAnimal.Porte`. Alguns usam ids gerados (`AR14RB7…`), que **não** servem de seletor.
- A lista de clientes (`/Pessoa/LCliente`, cerca de 1.399 registros) mostra nome, CPF/CNPJ, cidade e status. O filtro do nome é "contém" (`*a*`). **O filtro de status vem em "Ativo" por padrão**, então um tutor inativo não aparece até trocar esse filtro.
- **Ficha do cliente (`/Pessoa/CCliente`, mapeada em 03/12/2026):**

  | Campo | Seletor |
  | --- | --- |
  | Nome | `[name="atCliente.Nome"]` |
  | Tipo de logradouro (RUA, AV…) | `select[name="atCliente.IdTpLogradouro"]` |
  | Endereço | `[name="atCliente.Endereco"]` |
  | Número | `[name="atCliente.Numero"]` |
  | Complemento | `[name="atCliente.Complemento"]` |
  | Bairro | `[name="atCliente.DesBairro"]` (há também `select[name="atCliente.IdBairro"]`) |
  | CEP, País, Estado, Cidade | sem `name` estável (ids gerados). Localizar **pelo rótulo** do campo dentro do bloco "ENDEREÇO". |

  A ficha também tem a **tabela PETS** (Nome, **Qrcode**, Raça, Situação Plano). Isso permite **confirmar o tutor certo pelo QR lido**, o que resolve homônimos melhor que o telefone.
- **Botões perigosos na ficha do cliente:** SALVAR, EXCLUIR ASSINATURA, ADICIONAR ANIMAL, INCLUIR, PAGAR, EXCLUIR DADOS CONTA e EXPORTAR DADOS. Saída segura: **VOLTAR**, que leva de volta à lista sem salvar (testado).
- As fichas são **telas de edição com botão SALVAR**. A automação só lê e sai pelo VOLTAR ou pelo menu.

### 3.1 Página da tag (`Ler.aspx`)

- O QR da tag aponta para `https://sistema.emerdog.com.br/Ler.aspx?id=<CODIGO>`. Essa página mostra o rótulo `Tutor:` seguido do nome, e é de lá que o userscript atual (v1.2) tira o tutor.
- **A página pede a localização do navegador**, não login (corrigido pelo Pedro em 03/12/2026). Sem a permissão, ela fica em branco.
- Cada abertura registra uma leitura (relatório Gerencial → "Leitura Qrcode") e **avisa o tutor**. **Confirmado pelo Pedro (03/12/2026):** isso é o procedimento padrão. Toda tag é testada manualmente antes do envio, e o aviso ao tutor é esperado.
- **Conteúdo verificado (tag `AS75I`, 03/12/2026):** card "LOCALIZAÇÃO DE ANIMAIS" com `Animal:`, `Tutor:` e `Contato:` (telefone). **Não traz endereço.** O endereço só existe na ficha do cliente, que exige login.
- Portanto **a leitura para etiqueta é o próprio teste da tag**: a ponte abre o `Ler.aspx` (com a localização liberada para `sistema.emerdog.com.br`) e lê o tutor ali, como o userscript v1.2.
- Regra decorrente: **uma abertura por tag**. O cooldown de repetidos e a fila do EmerLAB evitam abrir a mesma tag duas vezes (cada abertura extra = um aviso extra ao tutor).
- **Correção de segurança no userscript atual:** ele envia com `postMessage(..., '*')`. Qualquer página que abra a tag recebe o nome do tutor. A versão nova envia só para as origens permitidas (EmerLAB e o leitor local).

## 4. Abordagem escolhida (proposta)

**Ponte no navegador, sem servidor e sem senha guardada.**

```
EmerLAB (Vercel)                         sistema.emerdog.com.br (sessão do usuário)
┌──────────────────────────┐   postMessage   ┌─────────────────────────────────┐
│ Impressão de Etiquetas   │ ─ {buscar:QR} ─▶│ janela "ponte" (popup reaprov.) │
│  └ painel "Ler QR"       │                 │  + userscript Tampermonkey      │
│     câmera / leitor USB  │ ◀─ {dados} ──── │    navega Animal → Cliente,     │
│  └ prévia + PDF (já tem) │                 │    lê campos, volta à lista     │
└──────────────────────────┘                 └─────────────────────────────────┘
```

1. O usuário abre o painel "Ler QR" na tela de etiquetas e clica em **Conectar ao sistema Emerdog**. O EmerLAB abre uma única janela popup no sistema (nome fixo, reaproveitada, como a "janela mini" do leitor atual). Se o usuário não estiver logado, ele loga ali uma vez.
2. A cada QR lido (câmera, leitor USB ou digitação), o EmerLAB extrai o código e manda `{ fonte: 'emerlab', tipo: 'buscar', id, codigo }` para a janela ponte.
3. A ponte abre `Ler.aspx?id=<CODIGO>` (o teste da tag, ver 3.1) e lê o tutor e o contato. Como o endereço não está nessa página, ela segue logada **por dentro da SPA**: menu Pessoa → Cliente → filtro do nome com o tutor lido (status "Ativo"; se não achar, repete com status liberado) → abre cada resultado até achar a ficha **cuja tabela PETS contém o QR lido** → lê o endereço → **VOLTAR**.
4. O userscript responde `{ fonte: 'emerdog', tipo: 'dados', id, tutor:{…} }` **só** para a origem do EmerLAB.
5. O EmerLAB converte o resultado para `{ nome, endereco, localidade, cep }`, adiciona à prévia (os avisos de `avisosEtiqueta` já apontam campos faltando) e o PDF sai pelo fluxo atual.

**Duas janelas, não uma:** um carregamento de página inteira derruba a sessão do Blazor. Por isso o `Ler.aspx` abre numa janela própria ("teste"), e a busca do endereço acontece numa janela "sistema" que fica logada e nunca é recarregada. O detalhamento vai para o plano `docs/superpowers/plans/2026-12-03-etiquetas-por-qr.md` (ainda não escrito).

Uma fila no EmerLAB processa um QR por vez, porque a janela ponte só faz uma navegação de cada vez. Com timeout de cerca de 20 s por item, o QR que falhar fica marcado "não encontrado / tentar de novo".

**Descartadas:**
- *Engenharia reversa da API.* Não existe API (Blazor Server).
- *Robô no servidor* (o `puppeteer-core` + `@sparticuz/chromium` já existem no `api/rc-pdf.js`). Exigiria guardar login e senha do sistema, o Blazor é lento para o limite de tempo da função na Vercel e haveria um login automatizado em nome de alguém. Fica como alternativa só se a Emerdog criar um usuário de serviço somente leitura.
- *Espelhar a base inteira no Supabase.* São cerca de 1.400 tutores com telefone e endereço duplicados fora do sistema de origem, sem necessidade para imprimir etiqueta (ver a seção 7).

## 5. Contrato da ponte (mensagens)

Do EmerLAB para a ponte (`targetOrigin = 'https://sistema.emerdog.com.br'`):

```js
{ fonte: 'emerlab', versao: 1, tipo: 'ping' }
{ fonte: 'emerlab', versao: 1, tipo: 'buscar', id: '<uuid>', codigo: 'NTBY6' }
```

Da ponte para o EmerLAB (`targetOrigin` = a origem do EmerLAB, que fica fixa no userscript):

```js
{ fonte: 'emerdog', versao: 1, tipo: 'pronto', logado: true }
{ fonte: 'emerdog', versao: 1, tipo: 'dados', id, codigo,
  tutor: { nome, logradouro, numero, complemento, bairro, cidade, uf, cep } }
{ fonte: 'emerdog', versao: 1, tipo: 'erro', id, codigo, motivo: 'nao_logado' | 'qr_nao_encontrado' | 'tutor_nao_encontrado' | 'timeout' }
```

Regras:
- Os dois lados conferem `event.origin` numa lista fixa e ignoram qualquer outra coisa. Esse padrão já existe no leitor atual (`ORIGENS_OK`).
- O código do QR é validado com `/^[A-Z0-9]{5}$/` antes de ser enviado e antes de ser digitado no filtro.
- Os textos são cortados em 200 caracteres, como o leitor já faz, e renderizados como texto, nunca como HTML.
- CPF e telefone não trafegam: a etiqueta só usa nome e endereço.

## 6. Mudanças no EmerLAB

> **Implementado em 03/12/2026 com outra organização:** tudo foi para a pasta da tela, `src/pages/Configuracoes/ImpressaoEtiquetas/qr/` (`codigoTag.js`, `dadosEmerdog.js`, `ponteEmerdog.js` com testes, `PainelLerQr.jsx` e `emerdog-ponte.user.js`). A câmera usa só o BarcodeDetector nativo (Chrome/Edge). ZXing e jsQR ficaram de fora por enquanto; sem câmera, a leitura é pelo leitor USB ou digitando. A tabela abaixo é o desenho original.

| Arquivo | Mudança |
| --- | --- |
| `src/lib/configuracoes/leitorQr.js` (novo) | Decodificação portada do leitor HTML: BarcodeDetector, depois `zxing-wasm` (pacote npm, carregado sob demanda, **sem** o wasm em base64 de 1,2 MB embutido), depois `jsqr`. Inclui o realce de contraste e o cooldown. Testes com imagens de exemplo. |
| `src/lib/configuracoes/codigoTag.js` (novo) | `extrairCodigoTag(texto)`: aceita o link da tag (`?id=`) ou o código puro e normaliza para maiúsculas. Testes. |
| `src/lib/configuracoes/ponteEmerdog.js` (novo) | Abre e reaproveita a janela ponte, faz o handshake `ping`/`pronto`, mantém a fila, aplica timeout e confere a origem. Testável com `window` falso. |
| `src/lib/configuracoes/etiquetasEndereco.js` | `etiquetaDeDadosEmerdog(tutor)`: converte para `{ nome, endereco, localidade, cep }` reaproveitando `montarEnderecoLinha` e `montarLinhaLocalidade`. Testes. |
| `ConfigImpressaoEtiquetas.jsx` | Novo bloco "Ler QR" (câmera + campo para leitor USB/digitação + status da ponte + lista da fila). Na prévia, cada etiqueta mostra o QR de origem (só na tela, não sai impresso). |
| `userscripts/emerdog-ponte.user.js` (novo, versionado no repo) | Evolução do script Tampermonkey atual: `@match https://sistema.emerdog.com.br/*`, ouvinte de `buscar` e navegação pela SPA. **Nunca** clica em SALVAR, INCLUIR ou excluir. O README explica como instalar. |
| `docs/` | Guia curto "Como usar o leitor de etiquetas" para a equipe. |

Não muda: a permissão (reaproveita `configuracoes.impressao_etiquetas`), o banco, a API `/v1` e o gerador de PDF.

## 7. Dados pessoais (LGPD)

- **Nada é gravado no Supabase.** Os dados lidos ficam só na memória da tela, como as etiquetas importadas hoje. O botão "Limpar" apaga tudo.
- Se o usuário quiser retomar uma sessão de leitura, o rascunho fica no `sessionStorage`, que morre ao fechar a aba, e não no `localStorage`.
- Telefone, plano e raça só aparecem na prévia. Na etiqueta impressa entram apenas os campos que a equipe decidir (seção 10).
- O acesso segue a permissão de quem já pode imprimir etiquetas.
- *Extensão opcional (perfis persistentes):* se o EmerLAB precisar de "perfis" persistentes (por exemplo, atendimento por QR), a proposta vira outra: uma tabela `tutores_pets_cache` com RLS, gravação só sob demanda (no QR lido, nunca em carga total), expiração e registro em `audit-logs`. Isso só depois de alinhar com a direção.

## 8. Riscos

| Risco | Mitigação |
| --- | --- |
| A Emerdog muda o layout do sistema e o userscript quebra | Seletores concentrados num único objeto no topo do script. Cada leitura valida os campos obrigatórios e responde `erro` em vez de dados incompletos. |
| O userscript altera um registro por engano | Lista de botões proibidos (SALVAR, INCLUIR, EXCLUIR) recusada no código. Só lê `value` e texto. Sai sempre pelo menu. |
| Tutor homônimo | A ficha certa é a que tem o QR lido na tabela PETS. Se nenhuma tiver, responde `tutor_nao_encontrado`. |
| A sessão do sistema expira no meio da fila | A ponte detecta a tela de login, responde `nao_logado` e a fila pausa até o usuário logar na janela ponte. |
| Pop-up bloqueado | A janela é aberta no clique de "Conectar", que conta como gesto do usuário, com aviso igual ao do leitor atual. |
| Lentidão (Blazor + navegação real) | Estimativa de 3 a 6 s por QR. Aceitável para lotes de etiquetas. A fila mostra o progresso. |

## 9. Fases e entregas

1. **Investigação (cerca de 30 min, com o Pedro logado):** ~~Feita em 03/12/2026~~: `Ler.aspx` (animal, tutor, contato) e ficha do cliente (seção 3).
2. **Userscript da ponte:** busca por QR e leitura do nome e endereço do tutor, testada no navegador do Pedro com 5 tags reais.
3. **EmerLAB, bibliotecas puras + testes:** `codigoTag`, `etiquetaDeDadosEmerdog`, `ponteEmerdog` (Vitest, mesmo padrão dos `*.test.js` de `configuracoes`).
4. **EmerLAB, tela:** painel "Ler QR" integrado à prévia e ao PDF existentes.
5. **Piloto:** um lote real de etiquetas, conferido contra o relatório de Etiqueta do sistema.
6. **Opcional:** extensão de perfis persistentes (seção 7).

## 10. Perguntas abertas para o Pedro

1. ~~O que vai impresso na etiqueta?~~ **Respondido: só nome e endereço**, como hoje. Pet, raça e plano saem do escopo da etiqueta e não são lidos (menos dado pessoal trafegando).
2. **Como é a leitura na prática:** webcam, leitor USB ou os dois?
3. ~~O link do QR~~ **Respondido:** `Ler.aspx?id=<CODIGO>`, que pede localização (seção 3.1). Registra a leitura e avisa o tutor, o que é o procedimento padrão de teste da tag. Userscript v1.2 recebido. Conteúdo da página verificado com a tag `AS75I` (seção 3.1).
4. **Autorização:** a direção concorda com esse uso dos dados (só leitura, sem gravar fora do sistema)?
5. **Extensão opcional** (perfis persistentes no EmerLAB): tem um uso concreto além da etiqueta?
