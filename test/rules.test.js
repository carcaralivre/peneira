import test from "node:test";
import assert from "node:assert/strict";
import { cleanUrl, duplicateKey, groupDuplicates, matches, mergePlan, mergePreview, pickDestination, pickKeeper, prepare, toWords, withoutScheme } from "../rules.js";

const finds = (query, url, title = "Title") => matches(prepare({ url, title }), toWords(query));
const tab = (id, props = {}) => ({ id, url: "https://a.com/", cookieStoreId: "firefox-default", windowId: 1, pinned: false, active: false, audible: false, discarded: false, lastAccessed: 0, ...props });

test("addresses show without the parts nobody types", () => {
  for (const [url, expected] of [
    ["https://www.uol.com.br/", "uol"],
    ["https://bbc.co.uk/news", "bbc/news"],
    ["https://x.com/home", "x/home"],
    ["https://developer.ibm.com/x", "developer.ibm/x"],
    ["https://news.bbc.com/", "news.bbc"],
    ["http://192.168.0.1/admin", "192.168.0.1/admin"],
    ["http://[::1]:8080/a", "[::1]:8080/a"],
    ["http://localhost:3000/panel", "localhost:3000/panel"],
    ["https://shop.com/search?q=100%", "shop/search?q=100%"],
    ["about:config", "config"],
  ]) assert.equal(cleanUrl(url), expected, url);
});

test("search by full address, IP and port", () => {
  const repo = "https://www.github.com/carcaralivre/peneira";
  for (const query of ["github", "github.com", "github.com/carcaralivre", "https://github.com", "www.github.com", repo])
    assert.ok(finds(query, repo), query);
  assert.ok(finds("192.168.0.1", "http://192.168.0.1/admin"));
  assert.ok(finds("localhost:3000", "http://localhost:3000/panel"));
  assert.ok(finds("ibm", "https://developer.ibm.com/x"));
  assert.ok(finds("site.com/#/inbox", "https://site.com/#/inbox"));
});

test("\"com\" does not match everything; accents and case do not matter", () => {
  assert.ok(!finds("com", "https://shop.com/search?q=100%"));
  assert.ok(!finds("gitlab.com", "https://github.com/"));
  assert.ok(finds("noticias SAO", "https://a.com/", "Notícias de São Paulo"));
});

test("containers and private windows keep duplicates apart", () => {
  const groups = groupDuplicates([
    tab(1), tab(2, { cookieStoreId: "firefox-container-1" }), tab(3, { cookieStoreId: "firefox-private" }),
    tab(4), tab(5, { cookieStoreId: "firefox-container-1" }), tab(6, { url: "https://b.com/" }),
  ]);
  assert.deepEqual(groups.map(group => group.map(t => t.id)), [[1, 4], [2, 5]]);
});

test("tabs still loading (about:blank) are never duplicates", () => {
  assert.equal(duplicateKey(tab(1, { url: "about:blank" })), null);
  assert.deepEqual(groupDuplicates([tab(1, { url: "about:blank" }), tab(2, { url: "about:blank" }), tab(3, { url: undefined })]), []);
});

test("which copy to keep", () => {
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

test("merge: a window with hidden tabs stays open with its active tab", () => {
  const ids = tabs => mergePlan(tabs).moving.map(t => t.id);
  assert.deepEqual(ids(strip({}, { active: true }, {})), [0, 1, 2]);
  assert.deepEqual(ids(strip({}, { active: true }, { hidden: true })), [0]);
  assert.deepEqual(ids(strip({}, { active: true, groupId: 7 }, { groupId: 7 }, { hidden: true })), [0]);
  assert.deepEqual(ids(strip({ active: true }, { hidden: true })), []);
  assert.deepEqual(ids(strip({ active: true }, { groupId: 7 }, { groupId: 7, hidden: true }, {})), [3]);
});

test("merge: the preview counts only what will move", () => {
  const here = win(1, strip({ active: true }));
  const others = [
    win(2, strip({ active: true }, {}, {})),
    win(3, strip({ active: true }, {}, { hidden: true })),
    win(4, strip({ active: true }), { incognito: true }),
    win(5, strip({ active: true }), { type: "popup" }),
  ];
  assert.deepEqual(mergePreview([here, ...others], here), { windows: 2, tabs: 4, staying: 1 });
  assert.deepEqual(mergePreview([here], here), { windows: 0, tabs: 0, staying: 0 });
});

test("merge: the window with the most tabs to move stays put", () => {
  const tabs = n => strip({ active: true }, ...Array.from({ length: n - 1 }, () => ({})));
  const destination = (current, ...others) => pickDestination([current, ...others], current)?.id;
  assert.equal(destination(win(1, tabs(2)), win(2, tabs(5)), win(3, tabs(3))), 2);
  assert.equal(destination(win(1, tabs(3)), win(2, tabs(3))), 1);
  assert.equal(pickDestination([win(2, tabs(3)), win(1, tabs(3))], win(1, tabs(3))).id, 1);
  assert.equal(destination(win(1, tabs(2)), win(2, tabs(9), { incognito: true }), win(3, tabs(9), { type: "popup" })), 1);
  // From a popup window, the tabs still go to a normal one.
  assert.equal(destination(win(1, tabs(1), { type: "popup" }), win(2, tabs(2))), 2);
  assert.equal(destination(win(1, tabs(1), { type: "popup" })), undefined);
});

test("exact addresses drop only the scheme", () => {
  assert.equal(withoutScheme("https://www.a.com/b?c=1#d"), "www.a.com/b?c=1#d");
  assert.equal(withoutScheme("http://a.com/"), "a.com/");
  assert.equal(withoutScheme("about:config"), "about:config");
  assert.equal(withoutScheme(undefined), "");
});
