import { duplicateKey, groupDuplicates, matches, mergePreview, pickDestination, pickKeeper, prepare, toWords, withoutScheme } from "./rules.js";

const toolbar = document.getElementById("toolbar");
const input = document.getElementById("query");
const list = document.getElementById("list");
const count = document.getElementById("count");
const duplicates = document.getElementById("duplicates");
const merge = document.getElementById("merge");
const statusMessage = document.getElementById("status");
const confirmPanel = document.getElementById("confirm");
const confirmTitle = document.getElementById("confirm-title");
const confirmNote = document.getElementById("confirm-note");
const confirmCancel = document.getElementById("confirm-cancel");
const confirmMerge = document.getElementById("confirm-merge");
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

const plural = (n, noun) => `${n.toLocaleString("en-US")} ${noun}${n === 1 ? "" : "s"}`;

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
  count.textContent = words.length ? `${shown.length} of ${total}` : String(total);

  const wanted = keep ? rows.length : 0;
  const { scrollTop } = list;
  rows = [];
  list.classList.toggle("duplicates", duplicateMode);
  list.replaceChildren();
  if (shown.length) {
    drawUntil(Math.max(PAGE, wanted, selected + 1));
  } else {
    const empty = el("li", { className: "empty", textContent: duplicateMode && !words.length ? "No duplicate tabs." : "No matching tabs." });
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
  const copies = shown.filter(other => duplicateKey(other) === key);
  const keeper = pickKeeper(copies, currentWindow.id);
  const extra = plural(copies.length - 1, "duplicate");
  const address = withoutScheme(tab.url);
  const header = el("li", { className: "group" });
  header.setAttribute("role", "presentation");
  const keepOne = el("button", {
    className: "pill",
    type: "button",
    title: `Close ${extra} and keep one tab`,
    textContent: "Keep one",
  });
  keepOne.setAttribute("aria-label", `Keep one tab of ${address} and close ${extra}`);
  keepOne.addEventListener("click", () => closeDuplicateGroup(key));
  // Pointing at the button fades the tabs it would close.
  const preview = on => rows.forEach((row, i) =>
    row.classList.toggle("closing", on && shown[i].id !== keeper.id && duplicateKey(shown[i]) === key));
  for (const name of ["mouseenter", "focus"]) keepOne.addEventListener(name, () => preview(true));
  for (const name of ["mouseleave", "blur"]) keepOne.addEventListener(name, () => preview(false));
  header.append(el("span", { className: "group-url", textContent: address }), keepOne);
  return header;
}

function containerBadge(container) {
  const badge = el("span", { className: "container", textContent: container.name });
  badge.style.setProperty("--container-color", container.colorCode);
  return badge;
}

function tabRow(tab, i) {
  const title = withoutScheme(tab.title || tab.url);
  const container = containers.get(tab.cookieStoreId);
  const detail = duplicateMode
    ? [windowNames.get(tab.windowId), tab.incognito && "private", tab.pinned && "pinned"].filter(Boolean).join(" · ")
    : tab.display;
  const li = el("li", { id: `tab-${i}` });
  li.setAttribute("role", "option");
  li.setAttribute("aria-selected", "false");
  li.setAttribute("aria-label", [title, tab.active && "current", tab.audible && "playing sound", container && `${container.name} container`, detail].filter(Boolean).join(", "));
  li.classList.toggle("active", tab.active);
  const img = el("img", { src: tab.favIconUrl || BLANK, alt: "" });
  img.addEventListener("error", () => (img.src = BLANK), { once: true });
  const text = el("div", { className: "text" });
  const line = el("div", { className: "detail" });
  if (container) line.append(containerBadge(container));
  line.append(el("span", { className: "url", textContent: detail }));
  text.append(el("div", { className: "title", textContent: title }), line);
  li.append(img, text);
  if (tab.audible) li.append(AUDIBLE.cloneNode(true));
  const close = el("button", { className: "close", type: "button", title: "Close tab (Shift+Delete)", textContent: "×" });
  close.setAttribute("aria-label", `Close ${title}`);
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
        statusMessage.textContent = "These tabs changed. Check the updated list.";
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
      statusMessage.textContent = "These tabs changed. Check the updated list.";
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
  merge.disabled = true;
  list.setAttribute("aria-busy", "true");
  statusMessage.textContent = "";
  try {
    await action();
  } catch {
    statusMessage.textContent = "Couldn’t complete the action.";
  } finally {
    try {
      await refresh();
    } catch {
      statusMessage.textContent = "Couldn’t refresh the tab list.";
    }
    busy = false;
    duplicates.disabled = false;
    merge.disabled = false;
    list.removeAttribute("aria-busy");
    if (confirmPanel.hidden) input.focus();
  }
}

duplicates.addEventListener("click", () => runAction(() => {
  duplicateMode = !duplicateMode;
  duplicates.setAttribute("aria-pressed", String(duplicateMode));
  selected = 0;
  rows = [];
  list.scrollTop = 0;
}));

// ---- Merge windows, with confirmation ----

let destination;

// The question takes the place of everything else in the popup.
function showConfirm(asking) {
  confirmPanel.hidden = !asking;
  toolbar.hidden = asking;
  list.hidden = asking;
  (asking ? confirmCancel : input).focus();
}

merge.addEventListener("click", () => runAction(async () => {
  const windows = await browser.windows.getAll({ populate: true });
  destination = pickDestination(windows, currentWindow);
  const preview = destination && mergePreview(windows, destination);
  if (!preview?.tabs) {
    statusMessage.textContent = "No other windows to merge.";
    return;
  }
  const here = destination.id === currentWindow.id;
  const one = preview.windows === 1;
  const target = destination.tabs.find(tab => tab.active);
  confirmTitle.textContent = `Move ${plural(preview.tabs, "tab")} to ${here ? "this window" : "the window with the most tabs"}?`;
  confirmNote.textContent = [
    !here && target && `It’s the one showing “${withoutScheme(target.title || target.url)}”.`,
    preview.staying < preview.windows && (preview.staying ? "Windows left empty will close." : one ? `${here ? "The other" : "This"} window will close.` : "The other windows will close."),
    preview.staying && "Windows with tabs hidden by another extension stay open.",
    "This can’t be undone.",
  ].filter(Boolean).join(" ");
  showConfirm(true);
}));

confirmCancel.addEventListener("click", () => showConfirm(false));

confirmMerge.addEventListener("click", () => {
  showConfirm(false);
  runAction(async () => {
    // The work happens in the background (merge.js): it goes on if the popup closes.
    statusMessage.textContent = "Merging windows…";
    const { moved = 0, failed = 0, hidden = 0, error } =
      await browser.runtime.sendMessage({ type: "merge", destinationId: destination.id, currentId: currentWindow.id }) ?? {};
    if (error === "busy") {
      statusMessage.textContent = "Another merge is in progress. Try again in a moment.";
      return;
    }
    if (error) throw new Error(error);
    statusMessage.textContent = [
      moved || failed ? `Moved ${plural(moved, "tab")}.` : "No other windows to merge.",
      failed && `Couldn’t move ${plural(failed, "tab")}.`,
      hidden && `Left ${plural(hidden, "hidden tab")} in place.`,
    ].filter(Boolean).join(" ");
  });
});

// ---- Keyboard ----

input.addEventListener("input", () => {
  selected = 0;
  render();
});

document.addEventListener("keydown", event => {
  if (event.key === "Escape" && !confirmPanel.hidden) {
    event.preventDefault();
    showConfirm(false);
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
  const [all, identities] = await Promise.all([
    browser.tabs.query(duplicateMode ? {} : { windowId: currentWindow.id }),
    // Rejects when containers are turned off in Firefox; the list works without names.
    browser.contextualIdentities.query({}).catch(() => []),
  ]);
  containers = new Map(identities.map(identity => [identity.cookieStoreId, identity]));
  if (duplicateMode) {
    duplicateGroups = groupDuplicates(all).map(group => group.map(prepare));
    // A window has no name of its own; the active tab is what its title bar shows.
    windowNames = new Map(all.filter(tab => tab.active).map(tab => [tab.windowId, `Window showing “${withoutScheme(tab.title || tab.url)}”`]));
    windowNames.set(currentWindow.id, "This window");
  } else {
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
    statusMessage.textContent = "Couldn’t load the tabs.";
  }
}
load();
