// Peneira's pure rules: no DOM and no browser.*, so `npm test` can cover them.

// ---- Search ----

// Lowercase, no accents: "Notícias" and "noticias" match each other.
export const fold = s => (s ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

// A lone "%" in the address is legal and makes decodeURIComponent throw.
function decode(s) {
  try {
    return decodeURIComponent(s);
  } catch {
    return s;
  }
}

// "com" in "loja.com.br", "co" in "bbc.co.uk": second-level names that say
// nothing about the site. Only dropped in front of a country ending.
const SECOND_LEVEL = new Set(["ac", "co", "com", "edu", "go", "gob", "gov", "gouv", "jus", "leg", "mil", "ne", "net", "or", "org"]);

function cleanHost(hostname) {
  // IP addresses have no ending to drop.
  if (hostname.startsWith("[") || /^[\d.]+$/.test(hostname)) return hostname;
  const labels = hostname.replace(/^www\./, "").split(".");
  if (labels.length > 1) {
    const ending = labels.pop();
    if (labels.length > 1 && ending.length === 2 && SECOND_LEVEL.has(labels.at(-1))) labels.pop();
  }
  return labels.join(".");
}

const withoutPrefix = address => address.replace(/^https?:\/\//, "").replace(/^www\./, "");

// The address without the parts nobody types: scheme, "www." and the domain's
// ending (".com", ".com.br"…), so "com" doesn't match every tab.
export function cleanUrl(url) {
  let u;
  try {
    u = new URL(url);
  } catch {
    return url ?? "";
  }
  if (!/^https?:$/.test(u.protocol)) return url.replace(/^[a-z-]+:\/*/, "");
  return cleanHost(u.hostname) + (u.port && ":" + u.port) + decode(u.pathname + u.search).replace(/\/$/, "");
}

// The address as shown when it has to be exact: only the scheme is dropped.
export const withoutScheme = url => (url ?? "").replace(/^https?:\/\//, "");

export function prepare(tab) {
  const display = cleanUrl(tab.url);
  return {
    ...tab,
    display,
    haystack: fold(tab.title) + " " + fold(display),
    address: withoutPrefix(fold(decode(tab.url ?? ""))),
  };
}

export const toWords = query => fold(query).split(/\s+/).filter(Boolean);

// Every word typed has to appear somewhere in the title or address. A word with
// ".", ":" or "/" looks like a typed or pasted address ("github.com/mozilla"),
// so it is also compared with the full one, ending included.
export function matches(tab, words) {
  return words.every(word => tab.haystack.includes(word)
    || (/[.:/]/.test(word) && tab.address.includes(withoutPrefix(word))));
}

// ---- Duplicates ----

// Tabs are duplicates when they share address and cookie store, so the same page
// in two containers, or in a normal and a private window, is not a duplicate.
// A tab still waiting for its page reports about:blank whatever its real address
// is, so about:blank is never a duplicate (null).
export const duplicateKey = tab =>
  !tab.url || tab.url === "about:blank" ? null : `${tab.cookieStoreId}\n${tab.url}`;

export function groupDuplicates(tabs) {
  const groups = new Map();
  for (const tab of tabs) {
    const key = duplicateKey(tab);
    if (!key) continue;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(tab);
  }
  return [...groups.values()].filter(group => group.length > 1);
}

// The copy worth keeping: pinned, then playing sound, in this window, active,
// loaded, and last the most recently used. The first criterion that differs decides.
export function pickKeeper(copies, currentWindowId) {
  const rank = tab => [tab.pinned, tab.audible, tab.windowId === currentWindowId, tab.active, !tab.discarded, tab.lastAccessed ?? 0].map(Number);
  return copies.reduce((best, tab) => {
    const a = rank(tab);
    const b = rank(best);
    const i = a.findIndex((value, j) => value !== b[j]);
    return i !== -1 && a[i] > b[i] ? tab : best;
  });
}

// ---- Merge windows ----

export const NO_GROUP = -1;

// What leaves a window when it is merged into another. A window with tabs hidden
// by another extension stays open, because closing it would take them along;
// what is on screen (the active tab, or its whole group) stays to keep it open.
// A group with a hidden tab stays too, since groups only move whole.
export function mergePlan(tabs) {
  const sorted = [...tabs].sort((a, b) => a.index - b.index);
  const visible = sorted.filter(tab => !tab.hidden);
  const active = visible.find(tab => tab.active);
  const hidden = sorted.length - visible.length;
  const staying = new Set(sorted.filter(tab => tab.hidden || tab === active).map(tab => tab.groupId));
  staying.delete(NO_GROUP);
  const stays = tab => hidden > 0 && (tab === active || staying.has(tab.groupId));
  return { moving: visible.filter(tab => !stays(tab)), hidden };
}

const canMerge = (a, b) => a.type === "normal" && a.incognito === b.incognito;

// The window that would have the most tabs to move is the one that stays put, so
// as few tabs as possible move. On a tie, the current window wins.
export function pickDestination(windows, current) {
  const cost = candidate => mergePlan(candidate.tabs).moving.length;
  return windows
    .filter(candidate => canMerge(candidate, current))
    .reduce((best, candidate) => {
      const difference = best ? cost(candidate) - cost(best) : 1;
      return difference > 0 || (difference === 0 && candidate.id === current.id) ? candidate : best;
    }, null);
}

export function mergePreview(windows, destination) {
  const plans = windows
    .filter(source => source.id !== destination.id && canMerge(source, destination))
    .map(source => mergePlan(source.tabs));
  const leaving = plans.filter(plan => plan.moving.length);
  return {
    windows: leaving.length,
    tabs: leaving.reduce((sum, plan) => sum + plan.moving.length, 0),
    staying: leaving.filter(plan => plan.hidden).length,
  };
}
