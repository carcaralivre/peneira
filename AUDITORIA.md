# Auditoria da Peneira 2.0

Base: commit `e084d29`. A auditoria não alterou código; os números de linha se referem a esse commit. As correções vieram depois, na versão 2.1 (ver "O que foi feito").

## O que o app é

Extensão para Firefox (Manifest V3, JavaScript puro, sem build e sem dependências). Três peças:

- `popup.html` + `popup.js`: a paleta. Busca, troca e fecha abas, e lista duplicadas.
- `gather.js` (fundo): move as abas das outras janelas para a atual.
- `icon.js` (fundo): pinta o ícone da barra com a cor do tema.

A publicação é automática: um push na `main` que mude o `manifest.json` envia a versão ao AMO (addons.mozilla.org).

**Não existem** backend, banco de dados, login, armazenamento local nem chamadas de rede. Essas áreas foram verificadas e não se aplicam.

## Como foi testado

Firefox 162.0.2 real, com a extensão instalada de forma temporária em perfis descartáveis: várias janelas, contêineres, aba privativa, grupos de abas, abas suspensas (até 2.000) e páginas lentas. Nada foi enviado ao AMO.

- **Confirmado (teste)**: reproduzido no Firefox.
- **Confirmado (código)**: a leitura do código basta para provar.
- **Não confirmado**: está só na seção final.

## Resumo

| # | Severidade | Problema | Onde |
|---|---|---|---|
| 1 | Crítica | Abas diferentes ainda carregando viram "duplicadas" e são fechadas | `popup.js:242-245`, `:144` |
| 2 | Alta | Contêineres diferentes contam como duplicadas (seu pedido) | `popup.js:244`, `:144`, `:131`, `:71` |
| 3 | Alta | Aba privativa e aba normal contam como duplicadas | os mesmos |
| 4 | Alta | Reunir não pede confirmação e não tem como desfazer (seu pedido) | `popup.js:187-199` |
| 5 | Alta | Reunir destrói os grupos de abas | `gather.js:41-61`, `:78` |
| 6 | Média | Ícones confusos e dois "×" iguais com efeitos diferentes (seu pedido) | `popup.html:79`, `:156-167`; `popup.js:73-78`, `:96` |
| 7 | Média | Buscar `github.com`, um IP ou uma porta não acha a aba | `popup.js:25-36` |
| 8 | Média | Ctrl+⌫ fecha a aba enquanto a pessoa edita a busca | `popup.js:220-222` |
| 9 | Média | Leitor de tela não sabe qual aba está selecionada | `popup.js:84-113`, `popup.html:171` |
| 10 | Média | Envio do ícone ao AMO fica verde mesmo quando falha | `amo-icone.yml:37-40` |
| 11 | Média | Publicação na loja sem nenhum teste e com a `main` desprotegida | `amo.yml:6-27` |
| 12 | Baixa | "Janela 53": número interno que não ajuda a achar a janela | `popup.js:92`, `:97` |
| 13 | Baixa | A cópia mantida pode ser a pior delas | `popup.js:150-152` |
| 14 | Baixa | Durante o reunir, clicar numa aba não faz nada | `popup.js:119`, `:159` |
| 15 | Baixa | Pedido de reunir em outra janela recebe o resultado errado | `gather.js:15-22` |
| 16 | Baixa | Ícone da barra perde a cor do tema ao reativar a extensão | `icon.js:27-29` |
| 17 | Baixa | Lista inteira redesenhada a cada tecla | `popup.js:65-106`, `:112` |
| 18 | Baixa | Contraste abaixo do mínimo na linha selecionada | `popup.html:10`, `:20`, `:23` |
| 19 | Baixa | Largura fixa corta os botões em tela estreita | `popup.html:29` |
| 20 | Baixa | Chaves do AMO expostas a dependências sem versão travada | `amo.yml:24-27` |
| 21 | Baixa | Textos da loja e do revisor desatualizados; `amo.json` sem uso | `loja/ficha.md:26`, `loja/amo.json` |
| 22 | Baixa | Arquivos de documentação vão dentro do pacote publicado | `web-ext-config.mjs:2` |

## Crítica

### 1. Abas diferentes ainda carregando são tratadas como duplicadas e fechadas

- **Onde:** `popup.js:242-245` (agrupa por `tab.url`), `popup.js:143-154` (fecha as cópias).
- **O que acontece:** enquanto uma página nova não responde, o Firefox informa o endereço dela como `about:blank`. Todas as abas nesse estado caem no mesmo grupo.
- **Impacto:** perda de abas. Afeta quem abre vários links de uma vez ou está com a internet lenta. No teste, `/slow0`, `/slow1` e `/slow2` apareceram num grupo `about:blank` com a aba em branco. Um clique no × do grupo fechou as três e deixou só a vazia. A nova consulta feita antes de fechar não protege, porque o endereço continua `about:blank`.
- **Correção:** deixar `about:blank` fora das duplicadas, tanto na listagem quanto na conferência antes de fechar. Usar uma única função de chave (ver item 2).
- **Status:** Confirmado (teste).

## Alta

### 2. Abas iguais em contêineres diferentes contam como duplicadas

- **Onde:** `popup.js:244-245` (agrupamento), `:144` (fechar grupo), `:131` (fechar uma aba) e `:71` (cabeçalho do grupo).
- **Impacto:** quem usa contêineres para ter duas contas no mesmo site perde uma sessão aberta. No teste, `/mail` sem contêiner, em "Trabalho" e em "Banco" formaram um grupo só; o × fechou as duas dos contêineres.
- **Correção:** agrupar por endereço **e** contêiner:

  ```js
  const duplicateKey = tab =>
    !tab.url || tab.url === "about:blank" ? null : `${tab.cookieStoreId}\n${tab.url}`;
  ```

  Usar essa chave nos quatro pontos. O `:71` é fácil de esquecer: sem ele, dois grupos do mesmo endereço em contêineres diferentes ficariam sob um só cabeçalho.
- **Permissões:** o Firefox já entrega `cookieStoreId` com a permissão `tabs` atual. Para **mostrar** nome e cor do contêiner é preciso `contextualIdentities`, que não gera aviso na instalação (conferido no código do Firefox 162).
- **Status:** Confirmado (teste). A disponibilidade de `cookieStoreId` e a leitura dos nomes também foram testadas.

### 3. Aba privativa e aba normal contam como duplicadas

- **Onde:** os mesmos pontos do item 2.
- **Impacto:** com a extensão autorizada em janelas privativas, `/noticias` aberta nas duas formou um grupo, e o × fechou a privativa. A sessão privativa dessa página se perde.
- **Correção:** a chave do item 2 já resolve, porque abas privativas têm `cookieStoreId` próprio.
- **Status:** Confirmado (teste).

### 4. Reunir abas age no primeiro clique e não tem como desfazer

- **Onde:** `popup.js:187-199`.
- **Impacto:** o botão fica ao lado de "duplicadas". Um clique errado mistura todas as janelas em uma. No teste, as janelas de origem não entraram na lista de janelas fechadas do Firefox (0 registros), então não há como reabri-las; seria preciso separar tudo à mão.
- **Correção:** o primeiro clique mostra uma confirmação dentro do próprio popup, no lugar da lista, e só o segundo executa:

  > **Trazer 37 abas de 3 janelas para esta?**
  > As outras janelas serão fechadas. Não dá para desfazer.
  > [Cancelar] [Reunir 37 abas]

  Foco inicial em Cancelar, Esc cancela. Contar só as janelas que serão de fato afetadas (normais e de mesma privacidade); se não houver nenhuma, avisar sem perguntar. Não somar a confirmação à lista: o popup já ocupa 593 dos 600 px permitidos quando mostra uma mensagem.
- **Status:** Confirmado (teste).

### 5. Reunir destrói os grupos de abas

- **Onde:** `gather.js:41-61` (lotes) e `:78` (`tabs.move`).
- **Impacto:** o grupo "Viagem", com duas abas, chegou desfeito: nome, cor e agrupamento sumiram, sem aviso e sem volta. Abas ocultas por outras extensões também chegaram visíveis.
- **Correção:** pedir a permissão `tabGroups` (sem aviso na instalação) e mover cada grupo inteiro com `browser.tabGroups.move(groupId, { windowId, index: -1 })`; as abas soltas seguem em lotes. Tratar a aba ativa que esteja dentro de um grupo, para manter o cuidado de não acordar abas suspensas. Para as ocultas, o mais simples é não movê-las e informar quantas ficaram.
- **Status:** Confirmado (teste). `tabGroups.move` foi testado numa cópia: preservou nome, contêiner e agrupamento.

## Média

### 6. Ícones confusos e dois "×" iguais com efeitos diferentes

- **Onde:** `popup.html:156-162` (duplicadas), `:163-167` e `:79` (reunir, girado 90° por CSS); `popup.js:73-78` e `:96` (os ×).
- **Impacto:**
  - Duplicadas: o desenho parece "restaurar janela" e não sugere cópia nem limpeza.
  - Reunir: vira um "Y" com seta para baixo, o símbolo de merge do Git. Não lembra janelas.
  - No modo duplicadas, o × do cabeçalho fecha **todas as cópias menos uma** e o × da linha fecha **uma aba**. São idênticos e alinhados na mesma coluna; só o texto ao parar o mouse os diferencia.
- **Correção:** trocar os desenhos (remover também a rotação de `popup.html:79`) e trocar o × do cabeçalho por um botão com texto, como "Fechar 2 cópias".

  Duplicadas, duas folhas com × na da frente:

  ```html
  <path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2"/>
  <rect x="8" y="8" width="12" height="12" rx="2"/>
  <path d="m12 12 4 4m0-4-4 4"/>
  ```

  Reunir, setas convergindo para uma janela:

  ```html
  <rect x="6.5" y="5" width="11" height="14" rx="2"/>
  <path d="M6.5 9.5h11M1.5 9.5 4 12l-2.5 2.5M22.5 9.5 20 12l2.5 2.5"/>
  ```
- **Status:** Confirmado nas telas, claro e escuro. As propostas foram desenhadas em 20 px nos dois temas; a escolha final é sua.

### 7. Buscar pelo endereço completo não encontra a aba

- **Onde:** `popup.js:25-36`, usado na linha 39.
- **Impacto:** a terminação do domínio é retirada da aba, mas não do que a pessoa digita. Resultados no teste:

  | Busca | Aba aberta | Resultado |
  |---|---|---|
  | `github.com` | github.com/carcaralivre/peneira | nenhuma |
  | `192.168.0.1` | 192.168.0.1/admin (aparece como `192.168/admin`) | nenhuma |
  | `localhost:3000` | localhost:3000/painel (a porta some) | nenhuma |
  | `ibm` | developer.ibm.com (aparece como `developer`) | nenhuma |
  | `bbc` | news.bbc.com (aparece como `news`) | nenhuma |

  Um `%` solto no endereço (`?q=100%`) faz `decodeURIComponent` falhar, e a aba passa a ser comparada com o endereço inteiro. No modo duplicadas a busca já usa o endereço inteiro (`popup.js:249`), então a mesma busca se comporta de dois jeitos.
- **Correção:** palavras com `.`, `:` ou `/` comparam com o endereço completo sem `https://` e `www.`; as demais seguem a regra atual, e "com" continua sem trazer tudo. Não cortar IPs, manter a porta e só remover a segunda parte quando a terminação for de país (`com.br`, `co.uk`). Isolar o `decodeURIComponent` num `try` próprio.
- **Status:** Confirmado (teste).

### 8. Ctrl+⌫ fecha a aba enquanto a pessoa edita a busca

- **Onde:** `popup.js:220-222`.
- **Impacto:** no Windows e no Linux, Ctrl+⌫ apaga a última palavra; no Mac, ⌘⌫ apaga a linha. Quem corrige a busca por reflexo fecha a aba selecionada. O atalho está documentado, mas o efeito é destrutivo.
- **Correção:** com texto no campo, deixar o atalho editar o texto; fechar a aba só com o campo vazio. Oferecer outro atalho para fechar durante a busca, por exemplo Shift+Delete. Atualizar README, ficha e o texto do ×.
- **Status:** Confirmado (teste): com "127" digitado, a aba foi fechada.

### 9. Leitor de tela não sabe qual aba está selecionada

- **Onde:** `popup.html:152` e `:171`; `popup.js:84-113`.
- **Impacto:** as setas só trocam uma classe CSS. O foco fica no campo e nada anuncia a aba escolhida. As linhas são `<li>` com clique, sem papel de item selecionável. Quem depende de leitor de tela pressiona Enter ou fecha uma aba sem saber qual.
- **Correção:** campo com `role="combobox"`, `aria-controls` e `aria-activedescendant`; lista com `role="listbox"`; linhas com `role="option"`, `id` e `aria-selected`. Como o × fica dentro da linha, manter o fechamento também por teclado.
- **Status:** Confirmado (código). Não testado com leitor de tela.

### 10. O envio do ícone ao AMO fica verde mesmo quando falha

- **Onde:** `.github/workflows/amo-icone.yml:37-40`.
- **Impacto:** o resultado do `curl` passa pelo `jq`, e o shell padrão do Actions não usa `pipefail`. O passo termina com o resultado do `jq`. Simulando uma recusa 401 num servidor local, a saída foi `{"icon_url": null}` e código 0. Uma chave vencida passaria despercebida.
- **Correção:** `shell: bash` no passo (o Actions liga `pipefail`) e `jq -e .icon_url`.
- **Status:** Confirmado (teste local).

### 11. Publicação automática sem testes e com a `main` desprotegida

- **Onde:** `.github/workflows/amo.yml:6-27`.
- **Impacto:** o repositório não tem testes. O único filtro antes da loja é o `web-ext lint`, que passa com 0 erros apesar dos itens 1 a 5. A `main` não tem proteção no GitHub, então um push direto que mude o manifesto é enviado aos usuários.
- **Correção:** separar as regras puras (chave de duplicada, qual cópia manter, limpeza do endereço) em um arquivo testável, com `node --test`, e exigir os testes antes do `sign`. Rodar lint e testes também em pull requests. Proteger a `main`.
- **Status:** Confirmado (código e API do GitHub).

## Baixa

### 12. "Janela 53" não identifica a janela

- **Onde:** `popup.js:92` e `:97`.
- **Impacto:** é o número interno do Firefox, invisível em qualquer outro lugar. Com duas janelas, o teste mostrou "Janela 1" e "Janela 53". Não dá para decidir qual cópia fechar.
- **Correção:** "Esta janela" e "Outra janela · 12 abas", ou numerar 1, 2, 3. Incluir o contêiner.
- **Status:** Confirmado (teste).

### 13. A cópia mantida pode ser a pior delas

- **Onde:** `popup.js:150-152`.
- **Impacto:** a preferência é fixada, depois janela atual, depois ativa. Nos empates fica a primeira. Uma cópia suspensa pode sobreviver enquanto se fecha a que está tocando som ou a usada há um minuto.
- **Correção:** desempatar por som, não suspensa e uso mais recente (`audible`, `discarded`, `lastAccessed`, já disponíveis).
- **Status:** Confirmado (código).

### 14. Durante o reunir, clicar numa aba não faz nada

- **Onde:** `popup.js:119` e `:159`.
- **Impacto:** a lista segue visível e normal, mas cliques e Enter são ignorados em silêncio. Com 1.500 abas a operação levou entre 4 e 9 segundos.
- **Correção:** esmaecer a lista e marcá-la com `aria-busy` enquanto trabalha.
- **Status:** Confirmado (código); duração medida no teste.

### 15. Pedido de reunir em outra janela recebe o resultado errado

- **Onde:** `gather.js:15-22`.
- **Impacto:** se duas janelas pedem ao mesmo tempo, a segunda recebe "4 abas reunidas" do pedido da primeira, sendo que as abas dela foram levadas embora. É raro.
- **Correção:** guardar o destino em curso. Se for outro, responder que já há uma reunião em andamento.
- **Status:** Confirmado (teste).

### 16. Ícone da barra perde a cor do tema ao reativar a extensão

- **Onde:** `icon.js:27-29`.
- **Impacto:** a pintura só roda na instalação, na abertura do Firefox e na troca de tema. Ao desativar e reativar, o ícone volta à cor padrão e fica assim até um desses eventos. No teste, com tema laranja, só ele ficou lilás.
- **Correção:** chamar `paintIcon()` também ao carregar o script, mantendo os três eventos. O custo é uma pintura a cada despertar do fundo.
- **Status:** Confirmado (teste).

### 17. Lista inteira redesenhada a cada tecla

- **Onde:** `popup.js:65-106` (render) e `:112` (seleção percorre todas as linhas).
- **Impacto:** tempo por tecla nesta máquina: 15 ms com 300 abas e 71 ms com 2.000. Só incomoda com milhares de abas, caso que o próprio `gather.js` diz atender.
- **Correção:** desenhar as primeiras 100 a 200 linhas e completar ao rolar; em `select`, mexer só na linha antiga e na nova. `prepare` (`:39`) também chama `cleanUrl` duas vezes por aba; basta guardar o resultado.
- **Status:** Confirmado (teste).

### 18. Contraste abaixo do mínimo na linha selecionada

- **Onde:** `popup.html:10`, `:20`, `:23`, aplicados em `:127` e `:116`.
- **Impacto:** o texto de 12 px do endereço na linha selecionada tem contraste 3,76 no escuro e 4,44 no claro; o contador no campo escuro tem 4,46. O mínimo recomendado (WCAG AA) é 4,5. O do escuro é o que se nota.
- **Correção:** clarear `--muted` no escuro (por exemplo `#a9a8b3`) e escurecer um pouco no claro (`#63636b`).
- **Status:** Confirmado (cálculo).

### 19. Largura fixa corta os botões em tela estreita

- **Onde:** `popup.html:29` (`width: 520px`).
- **Impacto:** numa tela de 390 px, os botões e todos os × ficam fora da área visível. Hoje quase não afeta ninguém: a extensão não é oferecida no Firefox para Android (ver "Responsividade").
- **Correção:** só vale fazer se quiser suportar Android: `width: min(520px, 100vw)`, × sempre visível no toque e botões maiores que os 22 px atuais. O reunir não se aplica lá.
- **Status:** Confirmado (teste, com Firefox de computador em tela estreita).

### 20. Chaves do AMO expostas a dependências sem versão travada

- **Onde:** `.github/workflows/amo.yml:24-27`.
- **Impacto:** o `web-ext` está fixo em 10.9.0, mas as dezenas de pacotes que ele puxa não. Se um deles for comprometido, roda com acesso às chaves que publicam a extensão. O arquivo também não limita as permissões do token do GitHub, diferente do `amo-icone.yml:11`.
- **Correção:** `package.json` e `package-lock.json` com o `web-ext`, instalados com `npm ci --ignore-scripts`; adicionar `permissions: contents: read`; pôr as chaves num Environment restrito à `main`.
- **Status:** Confirmado (código). Não há sinal de comprometimento.

### 21. Textos da loja desatualizados e `amo.json` sem uso

- **Onde:** `loja/ficha.md:26`, `loja/amo.json`, `README.md:5-12`.
- **Impacto:** a nota ao revisor diz que a extensão usa só `query`, `update` e `remove`, a partir do popup. Desde então entraram `tabs.move`, `windows`, `theme` e um script de fundo. Uma nota incorreta pode atrasar a revisão. README e descrição não citam duplicadas nem reunir. O `amo.json` não é lido por nada: o workflow não passa `--amo-metadata`.
- **Correção:** atualizar os textos junto com a próxima versão. Passar `--amo-metadata=loja/amo.json` no `sign` ou apagar o arquivo.
- **Status:** Confirmado (código). Não vi a ficha publicada.

### 22. Documentação vai dentro do pacote publicado

- **Onde:** `web-ext-config.mjs:2`.
- **Impacto:** só `loja` e a própria configuração são ignoradas. O README já vai no pacote, e **este `AUDITORIA.md` também iria** na próxima publicação.
- **Correção:** adicionar `AUDITORIA.md` e `README.md` a `ignoreFiles` antes de publicar.
- **Status:** Confirmado (pacote gerado localmente).

## Segurança

- **Segredos:** nenhum no código nem no histórico do Git. As chaves do AMO são citadas por nome em `.github/workflows/amo.yml:26-27` e `amo-icone.yml:21-22`, vindas dos Secrets do GitHub.
- **Injeção:** títulos e endereços entram com `textContent`. Não há `innerHTML`, `eval` nem script externo.
- **Permissões:** só `tabs`, o mínimo para o que a extensão faz.
- **Privacidade:** abrir o popup não gerou nenhum pedido ao servidor de teste, e os ícones dos sites vieram embutidos. É compatível com "nenhum dado sai do navegador".

## Responsividade

| Tamanho | Resultado |
|---|---|
| Computador (1440×900, claro e escuro) | Sem cortes. Popup de 520×570 px |
| Tablet (820×1180) | Sem cortes |
| Celular (390×844) | Cortado à direita (item 19) |
| Computador com tela baixa (1280×560) | O fim da lista passa da borda da tela |
| Botão no painel de extensões | Sem cortes |

Tablet e celular foram simulados com o Firefox de computador em telas desses tamanhos. O `manifest.json:6-12` não declara `gecko_android`, então a extensão não é oferecida no Firefox para Android. No iPhone e no iPad o Firefox não aceita extensões.

## Verificado e descartado

- **Reunir ser interrompido quando o Firefox encerra o script de fundo:** com o limite reduzido a 1,5 s e o popup fechado, 1.500 abas foram movidas até o fim.
- **Reunir acordar abas suspensas:** só 2 das 1.502 estavam carregadas ao final.
- **Lista voltar ao topo ao fechar uma aba:** a posição se manteve.

## Plano de correção

Cada lote cabe em um pull request pequeno. Lotes 1 a 3 já podem sair como uma versão.

| Lote | Itens | Conteúdo |
|---|---|---|
| 1. Parar de fechar a aba errada | 1, 2, 3, 22 | Chave única por endereço e contêiner, sem `about:blank`; tirar este arquivo do pacote |
| 2. Reunir com segurança | 4, 14, 15 | Confirmação no popup, lista ocupada, pedido concorrente |
| 3. Ícones e clareza | 6, 12, 13 | Ícones novos, "Fechar N cópias", nome da janela e do contêiner, melhor cópia mantida |
| 4. Preservar grupos | 5 | Permissão `tabGroups`, mover grupos inteiros, abas ocultas |
| 5. Busca e teclado | 7, 8 | Endereço completo, IP e porta; Ctrl+⌫ |
| 6. Publicação | 10, 11, 20 | Falha visível, testes antes de publicar, dependências travadas |
| 7. Acabamento | 9, 16, 17, 18, 21 | Leitor de tela, ícone, desempenho, contraste, textos |
| Opcional | 19 | Só se for suportar Android |

Sugestão: criar no lote 1 o arquivo de regras puras e os primeiros testes, para os lotes seguintes já partirem cobertos.

## O que foi feito (versão 2.1)

Todos os lotes foram aplicados, exceto o opcional. Diferenças em relação ao proposto:

- **5 e abas ocultas:** a janela que tem abas ocultas por outra extensão continua aberta com a aba atual dela. Esvaziá-la fazia o Firefox fechá-la junto com as ocultas.
- **12:** a outra janela é identificada pela aba ativa, como na barra de título: Janela de “Agenda”.
- **16:** o ícone é pintado também a cada carga do script.
- **21:** o `amo.json` passou a ser enviado na publicação e substitui o resumo e a descrição da loja. Só será testado de fato na próxima publicação.
- **2:** mostrar nome e cor do contêiner usa `contextualIdentities`, que liga os contêineres do Firefox em quem os tinha desligado.

Verificado no Firefox 162 e no 142: duplicadas, reunir, busca e teclado.

**Falta, nas configurações do GitHub:** proteger a `main` (item 11), e criar o environment `amo` restrito à `main`, com as chaves do AMO dentro dele (item 20).

**Não feito:** 19. Só importa no Firefox para Android, onde a extensão não é oferecida.

## O que ficou sem analisar

- **Firefox no Mac e no Windows.** Os testes foram no Linux. Os atalhos do Mac foram só lidos no código.
- **Fechamento automático do popup.** Ele foi travado aberto nos testes, porque o ambiente não tem gerenciador de janelas. Falta conferir se fechar a aba **ativa** pela lista fecha o popup, contrariando o README.
- **Conflito do atalho Ctrl+.** com outras extensões ou com o sistema.
- **Leitor de tela real** (NVDA, VoiceOver, Orca).
- **Painel do AMO, ficha publicada e configuração dos Secrets.** Sem acesso.
- **Visualização dividida (split view) e abas em sites que pedem confirmação ao fechar.** Não testadas.
