import { duplicateKey, gatherPreview, groupDuplicates, matches, pickKeeper, prepare, toWords } from "./rules.js";

const input = document.getElementById("q");
const list = document.getElementById("list");
const count = document.getElementById("count");
const duplicates = document.getElementById("duplicates");
const gather = document.getElementById("gather");
const statusMessage = document.getElementById("status");
const confirmPanel = document.getElementById("confirm");
const confirmTitle = document.getElementById("confirm-title");
const confirmNote = document.getElementById("confirm-note");
const confirmCancel = document.getElementById("confirm-cancel");
const confirmGather = document.getElementById("confirm-gather");
const isMac = navigator.platform.startsWith("Mac");

let tabs = [];
let shown = [];
let selected = 0;
let currentWindow;
let duplicateMode = false;
let duplicateGroups = [];
let windowNames = new Map();
let containers = new Map();
let busy = false;

const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;

// ---- Rendering ----

const el = (tag, props = {}) => Object.assign(document.createElement(tag), props);
const AUDIBLE = document.getElementById("audible").content;
const BLANK = "data:image/svg+xml," + encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16"><rect x="2" y="2" width="12" height="12" rx="3" fill="#888" opacity=".35"/></svg>`);

// Only the first rows are drawn; the rest come as the list scrolls. With
// thousands of tabs, drawing them all on every key would make typing lag.
const PAGE = 100;
let rows = [];

// `keep` redraws at least as many rows as before, so the list doesn't jump when
// a tab is closed halfway down.
function render({ keep = false } = {}) {
  const words = toWords(input.value);
  if (duplicateMode) {
    shown = duplicateGroups.filter(group => group.some(tab => matches(tab, words))).flat();
  } else {
    shown = words.length ? tabs.filter(tab => matches(tab, words)) : tabs;
  }
  selected = Math.min(selected, Math.max(0, shown.length - 1));
  const total = duplicateMode ? duplicateGroups.flat().length : tabs.length;
  count.textContent = words.length ? `${shown.length} de ${total}` : String(total);

  const wanted = keep ? rows.length : 0;
  const { scrollTop } = list;
  rows = [];
  list.classList.toggle("duplicates", duplicateMode);
  list.replaceChildren();
  if (shown.length) {
    drawUntil(Math.max(PAGE, wanted, selected + 1));
  } else {
    const empty = el("li", { className: "empty", textContent: duplicateMode && !words.length ? "Nenhuma aba duplicada." : "Nenhuma aba com isso." });
    empty.setAttribute("role", "presentation");
    list.append(empty);
  }
  list.scrollTop = keep ? scrollTop : 0;
  markSelected();
}

function drawUntil(end) {
  const fragment = document.createDocumentFragment();
  for (let i = rows.length; i < Math.min(end, shown.length); i++) {
    const tab = shown[i];
    if (duplicateMode && (i === 0 || duplicateKey(tab) !== duplicateKey(shown[i - 1]))) fragment.append(groupHeader(tab));
    rows.push(tabRow(tab, i));
    fragment.append(rows[i]);
  }
  list.append(fragment);
}

list.addEventListener("scroll", () => {
  if (list.scrollTop + 2 * list.clientHeight > list.scrollHeight) drawUntil(rows.length + PAGE);
});

function groupHeader(tab) {
  const key = duplicateKey(tab);
  const copies = plural(shown.filter(other => duplicateKey(other) === key).length - 1, "cópia", "cópias");
  const header = el("li", { className: "group" });
  header.setAttribute("role", "presentation");
  const close = el("button", {
    className: "pill",
    type: "button",
    title: "Mantém uma aba e fecha as outras deste endereço",
    textContent: `Fechar ${copies}`,
  });
  close.setAttribute("aria-label", `Fechar ${copies} de ${tab.url} e manter uma aba`);
  close.addEventListener("click", () => closeDuplicateGroup(key));
  header.append(el("span", { className: "group-url", textContent: tab.url }));
  const container = containers.get(tab.cookieStoreId);
  if (container) {
    const badge = el("span", { className: "container", textContent: container.name });
    badge.style.setProperty("--container-color", container.colorCode);
    header.append(badge);
  }
  header.append(close);
  return header;
}

function tabRow(tab, i) {
  const title = tab.title || tab.url;
  const detail = duplicateMode
    ? [windowNames.get(tab.windowId), tab.incognito && "privativa", tab.pinned && "fixada"].filter(Boolean).join(" · ")
    : tab.display;
  const li = el("li", { id: `tab-${i}` });
  li.setAttribute("role", "option");
  li.setAttribute("aria-selected", "false");
  li.setAttribute("aria-label", [title, tab.active && "atual", tab.audible && "tocando som", detail].filter(Boolean).join(", "));
  li.classList.toggle("active", tab.active);
  const img = el("img", { src: tab.favIconUrl || BLANK, alt: "" });
  img.addEventListener("error", () => (img.src = BLANK), { once: true });
  const text = el("div", { className: "text" });
  text.append(el("div", { className: "title", textContent: title }), el("div", { className: "url", textContent: detail }));
  li.append(img, text);
  if (tab.audible) li.append(AUDIBLE.cloneNode(true));
  const close = el("button", { className: "close", type: "button", title: "Fechar aba (Shift+Delete)", textContent: "×" });
  close.setAttribute("aria-label", `Fechar ${title}`);
  close.addEventListener("click", event => {
    event.stopPropagation();
    closeTab(tab);
  });
  li.append(close);
  li.addEventListener("mousemove", () => select(i));
  li.addEventListener("click", () => go(tab));
  return li;
}

function select(i) {
  if (i === selected || !shown.length) return;
  rows[selected]?.classList.remove("selected");
  rows[selected]?.setAttribute("aria-selected", "false");
  selected = (i + shown.length) % shown.length;
  drawUntil(selected + 1);
  markSelected();
  rows[selected].scrollIntoView({ block: "nearest" });
}

// Focus stays in the search field; aria-activedescendant is what tells screen
// readers which tab Enter would open.
function markSelected() {
  const row = rows[selected];
  if (!row) return input.removeAttribute("aria-activedescendant");
  row.classList.add("selected");
  row.setAttribute("aria-selected", "true");
  input.setAttribute("aria-activedescendant", row.id);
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
      const copies = all.filter(candidate => duplicateKey(candidate) === duplicateKey(tab));
      if (copies.length < 2 || !copies.some(copy => copy.id === tab.id)) {
        statusMessage.textContent = "As cópias mudaram. Confira a lista atualizada.";
        return;
      }
    }
    await browser.tabs.remove(tab.id);
  });
}

async function closeDuplicateGroup(key) {
  await runAction(async () => {
    const all = await browser.tabs.query({});
    const copies = all.filter(tab => duplicateKey(tab) === key);
    if (copies.length < 2) {
      statusMessage.textContent = "As cópias mudaram. Confira a lista atualizada.";
      return;
    }
    const keep = pickKeeper(copies, currentWindow.id);
    await browser.tabs.remove(copies.filter(tab => tab.id !== keep.id).map(tab => tab.id));
  });
}

async function runAction(action) {
  if (busy || !currentWindow) return;
  busy = true;
  duplicates.disabled = true;
  gather.disabled = true;
  list.setAttribute("aria-busy", "true");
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
    list.removeAttribute("aria-busy");
    if (confirmPanel.hidden) input.focus();
  }
}

duplicates.addEventListener("click", () => {
  closeConfirm();
  runAction(() => {
    duplicateMode = !duplicateMode;
    duplicates.setAttribute("aria-pressed", String(duplicateMode));
    selected = 0;
    rows = [];
    list.scrollTop = 0;
  });
});

// ---- Gather, with confirmation ----

function closeConfirm() {
  if (confirmPanel.hidden) return;
  confirmPanel.hidden = true;
  list.hidden = false;
  input.setAttribute("aria-expanded", "true");
  input.focus();
}

// The question replaces the list instead of joining it: the popup is already
// close to Firefox’s 600px limit.
gather.addEventListener("click", () => {
  if (!confirmPanel.hidden) return closeConfirm();
  runAction(async () => {
    if (currentWindow.type !== "normal") {
      statusMessage.textContent = "Abra a Peneira em uma janela normal do Firefox para reunir abas.";
      return;
    }
    const preview = gatherPreview(await browser.windows.getAll({ populate: true }), currentWindow);
    if (!preview.tabs) {
      statusMessage.textContent = "Nenhuma aba em outra janela compatível.";
      return;
    }
    const one = preview.windows === 1;
    confirmTitle.textContent = `Trazer ${plural(preview.tabs, "aba", "abas")} de ${one ? "outra janela" : `${preview.windows} janelas`} para esta?`;
    confirmNote.textContent = [
      preview.staying === preview.windows ? "" : one ? "A outra janela será fechada." : preview.staying ? "As janelas que ficarem vazias serão fechadas." : "As outras janelas serão fechadas.",
      preview.staying ? "Janelas com abas ocultas por outra extensão continuam abertas, com a aba atual delas." : "",
      "Não dá para desfazer.",
    ].filter(Boolean).join(" ");
    confirmGather.textContent = `Reunir ${plural(preview.tabs, "aba", "abas")}`;
    confirmPanel.hidden = false;
    list.hidden = true;
    input.setAttribute("aria-expanded", "false");
    confirmCancel.focus();
  });
});

confirmCancel.addEventListener("click", closeConfirm);

confirmGather.addEventListener("click", () => {
  closeConfirm();
  runAction(async () => {
    // O trabalho roda no fundo (gather.js): continua mesmo se o popup fechar.
    statusMessage.textContent = "Reunindo abas…";
    const { moved = 0, failed = 0, hidden = 0, error } = await browser.runtime.sendMessage({ type: "gather", windowId: currentWindow.id }) ?? {};
    if (error === "busy") {
      statusMessage.textContent = "Outra janela já está reunindo abas. Tente de novo em instantes.";
      return;
    }
    if (error) throw new Error(error);
    statusMessage.textContent = [
      moved || failed ? `Abas reunidas: ${moved}.` : "Nenhuma aba em outra janela compatível.",
      failed && `O Firefox não conseguiu mover: ${failed}.`,
      hidden && `Ocultas, deixadas onde estavam: ${hidden}.`,
    ].filter(Boolean).join(" ");
  });
});

// ---- Keyboard ----

input.addEventListener("input", () => {
  closeConfirm();
  selected = 0;
  render();
});

document.addEventListener("keydown", event => {
  if (event.key === "Escape" && !confirmPanel.hidden) {
    event.preventDefault();
    closeConfirm();
    return;
  }
  if (event.target.closest("button") && event.key !== "Escape") return;
  // With the question on screen the list is hidden: no key may act on it.
  if (!confirmPanel.hidden) return;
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
  } else if ((event.key === "Delete" && event.shiftKey) || (event.key === "Backspace" && mod && !input.value)) {
    // With text in the field, ⌘⌫ / Ctrl+⌫ is left to edit the text.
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

// ---- Loading ----

async function refresh() {
  if (duplicateMode) {
    const [all, identities] = await Promise.all([
      browser.tabs.query({}),
      // Rejects when containers are turned off in Firefox; the list works without names.
      browser.contextualIdentities.query({}).catch(() => []),
    ]);
    duplicateGroups = groupDuplicates(all).map(group => group.map(prepare));
    containers = new Map(identities.map(identity => [identity.cookieStoreId, identity]));
    // A window has no name of its own; the active tab is what its title bar shows.
    windowNames = new Map(all.filter(tab => tab.active).map(tab => [tab.windowId, `Janela de “${tab.title || tab.url}”`]));
    windowNames.set(currentWindow.id, "Esta janela");
  } else {
    const all = await browser.tabs.query({ windowId: currentWindow.id });
    tabs = all.sort((a, b) => a.index - b.index).map(prepare);
  }
  render({ keep: true });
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
