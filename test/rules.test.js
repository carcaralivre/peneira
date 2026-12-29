import test from "node:test";
import assert from "node:assert/strict";
import { cleanUrl, duplicateKey, gatherPlan, gatherPreview, groupDuplicates, matches, pickKeeper, prepare, toWords } from "../rules.js";

const finds = (query, url, title = "Título") => matches(prepare({ url, title }), toWords(query));
const tab = (id, props = {}) => ({ id, url: "https://a.com/", cookieStoreId: "firefox-default", windowId: 1, pinned: false, active: false, audible: false, discarded: false, lastAccessed: 0, ...props });

test("endereço exibido sem as partes que ninguém digita", () => {
  for (const [url, expected] of [
    ["https://www.uol.com.br/", "uol"],
    ["https://bbc.co.uk/news", "bbc/news"],
    ["https://x.com/home", "x/home"],
    ["https://developer.ibm.com/x", "developer.ibm/x"],
    ["https://news.bbc.com/", "news.bbc"],
    ["http://192.168.0.1/admin", "192.168.0.1/admin"],
    ["http://[::1]:8080/a", "[::1]:8080/a"],
    ["http://localhost:3000/painel", "localhost:3000/painel"],
    ["https://loja.com/busca?q=100%", "loja/busca?q=100%"],
    ["about:config", "config"],
  ]) assert.equal(cleanUrl(url), expected, url);
});

test("busca por endereço completo, IP e porta", () => {
  const repo = "https://www.github.com/carcaralivre/peneira";
  for (const query of ["github", "github.com", "github.com/carcaralivre", "https://github.com", "www.github.com", repo])
    assert.ok(finds(query, repo), query);
  assert.ok(finds("192.168.0.1", "http://192.168.0.1/admin"));
  assert.ok(finds("localhost:3000", "http://localhost:3000/painel"));
  assert.ok(finds("ibm", "https://developer.ibm.com/x"));
  assert.ok(finds("site.com/#/entrada", "https://site.com/#/entrada"));
});

test("\"com\" não traz tudo; acentos e maiúsculas não importam", () => {
  assert.ok(!finds("com", "https://loja.com/busca?q=100%"));
  assert.ok(!finds("gitlab.com", "https://github.com/"));
  assert.ok(finds("noticias SAO", "https://a.com/", "Notícias de São Paulo"));
});

test("contêiner e janela privativa separam as duplicadas", () => {
  const groups = groupDuplicates([
    tab(1), tab(2, { cookieStoreId: "firefox-container-1" }), tab(3, { cookieStoreId: "firefox-private" }),
    tab(4), tab(5, { cookieStoreId: "firefox-container-1" }), tab(6, { url: "https://b.com/" }),
  ]);
  assert.deepEqual(groups.map(group => group.map(t => t.id)), [[1, 4], [2, 5]]);
});

test("abas ainda carregando (about:blank) nunca são duplicadas", () => {
  assert.equal(duplicateKey(tab(1, { url: "about:blank" })), null);
  assert.deepEqual(groupDuplicates([tab(1, { url: "about:blank" }), tab(2, { url: "about:blank" }), tab(3, { url: undefined })]), []);
});

test("qual cópia manter", () => {
  const keep = (...copies) => pickKeeper(copies, 1).id;
  assert.equal(keep(tab(1, { active: true }), tab(2, { pinned: true, windowId: 2 })), 2);
  assert.equal(keep(tab(1), tab(2, { audible: true, windowId: 2 })), 2);
  assert.equal(keep(tab(1, { windowId: 2, lastAccessed: 9 }), tab(2)), 2);
  assert.equal(keep(tab(1, { discarded: true, lastAccessed: 9 }), tab(2)), 2);
  assert.equal(keep(tab(1, { lastAccessed: 1 }), tab(2, { lastAccessed: 2 })), 2);
  assert.equal(keep(tab(1), tab(2)), 1);
});

const strip = (...tabs) => tabs.map((props, index) => ({ id: index, index, active: false, hidden: false, groupId: -1, ...props }));
const win = (id, tabs, props = {}) => ({ id, type: "normal", incognito: false, tabs, ...props });

test("reunir: janela com abas ocultas continua aberta com a aba ativa", () => {
  const ids = tabs => gatherPlan(tabs).moving.map(t => t.id);
  assert.deepEqual(ids(strip({}, { active: true }, {})), [0, 1, 2]);
  assert.deepEqual(ids(strip({}, { active: true }, { hidden: true })), [0]);
  assert.deepEqual(ids(strip({}, { active: true, groupId: 7 }, { groupId: 7 }, { hidden: true })), [0]);
  assert.deepEqual(ids(strip({ active: true }, { hidden: true })), []);
  assert.deepEqual(ids(strip({ active: true }, { groupId: 7 }, { groupId: 7, hidden: true }, {})), [3]);
});

test("prévia do reunir conta só o que será movido", () => {
  const here = win(1, strip({ active: true }));
  const others = [
    win(2, strip({ active: true }, {}, {})),
    win(3, strip({ active: true }, {}, { hidden: true })),
    win(4, strip({ active: true }), { incognito: true }),
    win(5, strip({ active: true }), { type: "popup" }),
  ];
  assert.deepEqual(gatherPreview([here, ...others], here), { windows: 2, tabs: 4, staying: 1 });
  assert.deepEqual(gatherPreview([here], here), { windows: 0, tabs: 0, staying: 0 });
});
