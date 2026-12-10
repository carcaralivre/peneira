const input = document.getElementById("q");
const list = document.getElementById("list");
const count = document.getElementById("count");
const duplicates = document.getElementById("duplicates");
const gather = document.getElementById("gather");
const statusMessage = document.getElementById("status");
const isMac = navigator.platform.startsWith("Mac");
const MOD = isMac ? "⌘" : "Ctrl+";

let tabs = [];
let shown = [];
let selected = 0;
let currentWindow;
let duplicateMode = false;
let duplicateGroups = [];
let busy = false;

// ---- Matching ----

// Lowercase, no accents: "Notícias" and "noticias" match each other.
const fold = s => (s ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

// The address without the parts nobody types: scheme, "www." and the domain's
// ending (".com", ".com.br"…), so "com" doesn't match every tab.
function cleanUrl(url) {
  try {
    const u = new URL(url);
    if (!/^https?:$/.test(u.protocol)) return url.replace(/^[a-z-]+:\/*/, "");
    const labels = u.hostname.replace(/^www\./, "").split(".");
    if (labels.length > 1) labels.pop();
    if (labels.length > 1 && labels.at(-1).length <= 3) labels.pop();
    return labels.join(".") + decodeURIComponent(u.pathname + u.search).replace(/\/$/, "");
  } catch {
    return url;
  }
}

function prepare(tab) {
  return { ...tab, display: cleanUrl(tab.url), haystack: fold(tab.title) + " " + fold(cleanUrl(tab.url)) };
}

// Every word typed has to appear somewhere in the title or address.
function matches(tab, words) {
  return words.every(w => tab.haystack.includes(w));
}

// ---- Rendering ----

const el = (tag, props = {}) => Object.assign(document.createElement(tag), props);
const AUDIBLE = document.getElementById("audible").content;
const BLANK = "data:image/svg+xml," + encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16"><rect x="2" y="2" width="12" height="12" rx="3" fill="#888" opacity=".35"/></svg>`);

function render() {
  const words = fold(input.value).split(/\s+/).filter(Boolean);
  if (duplicateMode) {
    shown = duplicateGroups.filter(group => group.some(tab => matches(tab, words))).flat();
  } else {
    shown = words.length ? tabs.filter(tab => matches(tab, words)) : tabs;
  }
  selected = Math.min(selected, Math.max(0, shown.length - 1));
  const total = duplicateMode ? duplicateGroups.flat().length : tabs.length;
  count.textContent = words.length ? `${shown.length} de ${total}` : String(total);

  list.classList.toggle("duplicates", duplicateMode);
  list.replaceChildren();
  if (!shown.length) {
    list.append(el("li", { className: "empty", textContent: duplicateMode && !words.length ? "Nenhuma aba duplicada." : "Nenhuma aba com isso." }));
    return;
  }
  shown.forEach((tab, i) => {
    if (duplicateMode && tab.url !== shown[i - 1]?.url) {
      const group = el("li", { className: "group" });
      const closeCopies = el("button", {
        className: "close",
        type: "button",
        title: "Fechar as cópias desta URL e manter uma aba",
        textContent: "×",
      });
      closeCopies.setAttribute("aria-label", `Fechar as cópias de ${tab.url} e manter uma aba`);
      closeCopies.addEventListener("click", () => closeDuplicateGroup(tab.url));
      group.append(el("span", { className: "group-url", textContent: tab.url }), closeCopies);
      list.append(group);
    }
    const li = el("li");
    li.dataset.index = i;
    li.classList.toggle("selected", i === selected);
    li.classList.toggle("active", tab.active);
    const img = el("img", { src: tab.favIconUrl || BLANK, alt: "" });
    img.addEventListener("error", () => (img.src = BLANK));
    const text = el("div", { className: "text" });
    text.append(el("div", { className: "title", textContent: tab.title || tab.url }), el("div", { className: "url", textContent: duplicateMode
      ? `Janela ${tab.windowId}${tab.windowId === currentWindow.id ? " (esta)" : ""}${tab.incognito ? " · privativa" : ""}${tab.pinned ? " · fixada" : ""}`
      : tab.display }));
    li.append(img, text);
    if (tab.audible) li.append(AUDIBLE.cloneNode(true));
    const close = el("button", { className: "close", title: `Fechar aba (${MOD}⌫)`, textContent: "×" });
    close.setAttribute("aria-label", `Fechar ${tab.title || tab.url} (janela ${tab.windowId})`);
    close.addEventListener("click", event => {
      event.stopPropagation();
      closeTab(tab);
    });
    li.append(close);
    li.addEventListener("mousemove", () => select(i));
    li.addEventListener("click", () => go(tab));
    list.append(li);
  });
}

function select(i) {
  if (i === selected || !shown.length) return;
  selected = (i + shown.length) % shown.length;
  list.querySelectorAll("[data-index]").forEach((li, j) => li.classList.toggle("selected", j === selected));
  list.querySelector(`[data-index="${selected}"]`)?.scrollIntoView({ block: "nearest" });
}

// ---- Actions ----

async function go(tab) {
  if (busy) return;
  await browser.tabs.update(tab.id, { active: true });
  if (tab.windowId !== currentWindow.id) {
    await browser.windows.update(tab.windowId, { focused: true });
  }
  window.close();
}

async function closeTab(tab) {
  await runAction(async () => {
    if (duplicateMode) {
      const all = await browser.tabs.query({});
      const copies = all.filter(candidate => candidate.url === tab.url);
      if (copies.length < 2 || !copies.some(copy => copy.id === tab.id)) {
        statusMessage.textContent = "As cópias mudaram. Confira a lista atualizada.";
        return;
      }
    }
    await browser.tabs.remove(tab.id);
  });
}

async function closeDuplicateGroup(url) {
  await runAction(async () => {
    const all = await browser.tabs.query({});
    const copies = all.filter(tab => tab.url === url);
    if (copies.length < 2) {
      statusMessage.textContent = "As cópias mudaram. Confira a lista atualizada.";
      return;
    }
    // Prefer pinned tabs, then the current window and its active tab.
    const preference = tab => 4 * Number(tab.pinned)
      + (tab.windowId === currentWindow.id ? 2 + Number(tab.active) : 0);
    const keep = copies.reduce((best, tab) => preference(tab) > preference(best) ? tab : best);
    const ids = copies.filter(tab => tab.id !== keep.id).map(tab => tab.id);
    await browser.tabs.remove(ids);
    statusMessage.textContent = ids.length === 1 ? "1 cópia fechada." : `${ids.length} cópias fechadas.`;
  });
}

async function runAction(action) {
  if (busy || !currentWindow) return;
  busy = true;
  duplicates.disabled = true;
  gather.disabled = true;
  statusMessage.textContent = "";
  try {
    await action();
  } catch {
    statusMessage.textContent = "O Firefox não concluiu a ação.";
  } finally {
    try {
      await refresh();
    } catch {
      statusMessage.textContent = "Não foi possível atualizar a lista de abas.";
    }
    busy = false;
    duplicates.disabled = false;
    gather.disabled = false;
    input.focus();
  }
}

duplicates.addEventListener("click", () => runAction(() => {
  duplicateMode = !duplicateMode;
  duplicates.setAttribute("aria-pressed", String(duplicateMode));
  selected = 0;
}));

gather.addEventListener("click", () => runAction(async () => {
  if (currentWindow.type !== "normal") {
    statusMessage.textContent = "Abra a Peneira em uma janela normal do Firefox para reunir abas.";
    return;
  }
  const windows = await browser.windows.getAll({ populate: true, windowTypes: ["normal"] });
  const destination = windows.find(win => win.id === currentWindow.id);
  let pinnedCount = destination.tabs.filter(tab => tab.pinned).length;
  let moved = 0;
  let failed = 0;
  for (const source of windows) {
    if (source.id === destination.id || source.incognito !== destination.incognito) continue;
    for (const tab of source.tabs.sort((a, b) => a.index - b.index)) {
      try {
        // Firefox keeps pinned tabs in a separate prefix of the tab strip.
        const [result] = await browser.tabs.move(tab.id, {
          windowId: destination.id,
          index: tab.pinned ? pinnedCount : -1,
        });
        if (result?.windowId !== destination.id) {
          failed++;
          continue;
        }
        if (tab.pinned) {
          if (!result.pinned) {
            await browser.tabs.update(tab.id, { pinned: true });
          }
          pinnedCount++;
        }
        moved++;
      } catch {
        failed++;
      }
    }
  }
  statusMessage.textContent = failed
    ? `Abas reunidas: ${moved}. Abas que o Firefox não conseguiu mover: ${failed}.`
    : moved ? `Abas reunidas: ${moved}.` : "Nenhuma aba em outra janela compatível.";
}));

// ---- Keyboard ----

input.addEventListener("input", () => {
  selected = 0;
  render();
});

document.addEventListener("keydown", event => {
  if (event.target.closest("button") && event.key !== "Escape") return;
  const mod = isMac ? event.metaKey : event.ctrlKey;
  if (event.key === "ArrowDown" || (event.key === "n" && event.ctrlKey)) {
    event.preventDefault();
    select(selected + 1);
  } else if (event.key === "ArrowUp" || (event.key === "p" && event.ctrlKey)) {
    event.preventDefault();
    select(selected - 1);
  } else if (event.key === "Enter") {
    event.preventDefault();
    if (shown[selected]) go(shown[selected]);
  } else if (mod && event.key === "Backspace") {
    event.preventDefault();
    if (shown[selected]) closeTab(shown[selected]);
  } else if (event.key === "Escape") {
    if (input.value) {
      event.preventDefault();
      input.value = "";
      selected = 0;
      render();
    } else if (duplicateMode) {
      event.preventDefault();
      duplicates.click();
    } else {
      window.close();
    }
  }
});

async function refresh() {
  if (duplicateMode) {
    const all = await browser.tabs.query({});
    const groups = new Map();
    for (const tab of all) {
      if (!tab.url) continue;
      if (!groups.has(tab.url)) groups.set(tab.url, []);
      groups.get(tab.url).push(tab);
    }
    duplicateGroups = [...groups.values()]
      .filter(group => group.length > 1)
      .map(group => group.map(tab => ({ ...tab, haystack: fold(tab.title) + " " + fold(tab.url) })));
  } else {
    const all = await browser.tabs.query({ windowId: currentWindow.id });
    tabs = all.sort((a, b) => a.index - b.index).map(prepare);
  }
  render();
}

async function load() {
  try {
    currentWindow = await browser.windows.getCurrent();
    await refresh();
    input.focus();
  } catch {
    statusMessage.textContent = "Não foi possível carregar as abas.";
  }
}
load();
