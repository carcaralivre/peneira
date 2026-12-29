# Peneira — ficha para addons.mozilla.org

- Nome: **Peneira** (livre na AMO)
- Resumo (≤ 250): Encontra uma aba pelo título ou endereço enquanto você digita. ⌘. (Ctrl+.) abre uma paleta com as abas da janela e Enter vai para a aba. Também fecha abas duplicadas e reúne as abas de todas as janelas em uma só.
- Categorias: Abas · Produtividade
- Tags: abas, busca, paleta, atalho
- Licença: Mozilla Public License 2.0
- Site: (repositório, se criar) · Suporte: (seu e-mail)
- Ícone: `icons/peneira.png` (o mesmo ícone da extensão instalada)
- Capturas: 1) paleta aberta com busca filtrando abas (você tira)

## Descrição

Extensão para Firefox que encontra uma aba pelo título ou endereço enquanto você digita.

- Clique no ícone da barra, ou ⌘. (Ctrl+. no Windows e Linux): abre uma paleta com um campo de busca e a lista de abas da janela, na mesma ordem da barra de abas.
- Cada palavra digitada precisa aparecer no título ou no endereço. Maiúsculas e acentos não importam.
- O endereço é comparado sem https://, sem www. e sem a terminação do domínio (.com, .com.br…), então "goog" acha o Google, mas "com" não traz tudo. Quem digita ou cola o endereço completo (github.com/mozilla, 192.168.0.1, localhost:3000) também encontra.
- ↑ ↓ navegam, Enter vai para a aba, Shift+Delete ou o × da linha fecham a aba sem sair da lista, Esc limpa a busca e, se já estiver vazia, fecha. Com a busca vazia, ⌘⌫ (Ctrl+⌫ no Windows e Linux) também fecha a aba; com texto, apaga o texto.
- Abas duplicadas: lista as abas de mesmo endereço em todas as janelas e fecha as cópias, mantendo uma. A mesma página em contêineres diferentes, ou em janela normal e privativa, não conta como duplicada.
- Reunir abas: depois de confirmar, traz para a janela atual as abas das outras janelas, com os grupos de abas inteiros. Janelas privativas e normais não se misturam. Janela com abas ocultas por outra extensão continua aberta.
- O atalho pode ser trocado em about:addons → engrenagem → Gerenciar atalhos de extensões.

Nenhum dado sai do navegador.

## Notas ao revisor (English)

A tab switcher popup. No network, no storage, no content scripts, no build step.

- Popup (`popup.js`, `rules.js`): lists, activates and closes tabs (`tabs.query`, `update`, `remove`), and finds duplicates across windows. Favicons come from `tab.favIconUrl`.
- Background (`gather.js`): on request and after an in-popup confirmation, moves the tabs of the other windows into the current one (`tabs.move`, `tabs.group`, `tabs.ungroup`, `tabGroups.move`). It runs in the background so that it survives the popup closing.
- Background (`icon.js`): paints the toolbar icon with the theme's icon color (`theme.getCurrent`, `action.setIcon`).

Permissions: `tabs` for title and address; `tabGroups` to move groups whole; `contextualIdentities` only to show container names and colors, so that the same page in two containers is not treated as a duplicate.
