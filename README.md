# Peneira

Extensão para Firefox que encontra uma aba pelo título ou endereço enquanto você digita.

- **Clique** no ícone da barra, ou **⌘.** (Ctrl+. no Windows e Linux): abre uma paleta com um campo de busca e a lista de abas da janela, na mesma ordem da barra de abas.
- Cada palavra digitada precisa aparecer no título ou no endereço. Maiúsculas e acentos não importam.
- O endereço é comparado sem `https://`, sem `www.` e sem a terminação do domínio (`.com`, `.com.br`…), então "goog" acha o Google, mas "com" não traz tudo. Quem digita ou cola o endereço completo (`github.com/mozilla`, `192.168.0.1`, `localhost:3000`) também encontra.
- **↑ ↓** navegam, **Enter** vai para a aba, **Shift+Delete** ou o **×** da linha fecham a aba sem sair da lista, **Esc** limpa a busca e, se já estiver vazia, fecha. Com a busca vazia, **⌘⌫** (Ctrl+⌫ no Windows e Linux) também fecha a aba; com texto, apaga o texto.
- **Abas duplicadas**: lista as abas de mesmo endereço em todas as janelas e fecha as cópias, mantendo uma. A mesma página em contêineres diferentes, ou em janela normal e privativa, não conta como duplicada.
- **Reunir abas**: depois de confirmar, traz para a janela atual as abas das outras janelas, com os grupos de abas inteiros. Janelas privativas e normais não se misturam. Janela com abas ocultas por outra extensão continua aberta.
- O atalho pode ser trocado em `about:addons` → engrenagem → **Gerenciar atalhos de extensões**.

## Desenvolvimento

```sh
npm ci --ignore-scripts   # instala o web-ext, na versão travada
npm test                  # testa as regras de rules.js
npm run lint              # valida
npm run build             # gera o .zip em web-ext-artifacts/
npx web-ext sign --channel=unlisted --api-key=… --api-secret=…   # assina e gera o .xpi
npx web-ext sign --channel=listed --api-key=… --api-secret=…     # submete à revisão da loja (addons.mozilla.org)
```

Toda alteração precisa de um novo `version` no `manifest.json` antes de assinar. Um push na `main` que mude o `manifest.json` roda os testes e publica na loja, com o resumo e a descrição de `loja/amo.json`.

Permissões: `tabs` (título e endereço das abas), `tabGroups` (mover grupos inteiros) e `contextualIdentities` (nome e cor dos contêineres; ela liga os contêineres do Firefox se estiverem desligados).

## Licença

[MPL 2.0](LICENSE)
