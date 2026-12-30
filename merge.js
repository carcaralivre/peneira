// Merge windows: brings the tabs of every other normal window of the same privacy
// into one. It runs in the background rather than in the popup, because the popup
// closes when it loses focus and the job would die halfway.
//
// Built for thousands of tabs, most of them unloaded:
// - Tabs move in batches (one tabs.move call per batch, not per tab).
// - Tab groups move whole, with tabGroups.move; tab by tab, Firefox would
//   dissolve the group.
// - The active tab of each source window leaves last, and leaves its group before
//   the group goes. If it left first, Firefox would activate its neighbor, which
//   loads it; that neighbor would move next, another one would be activated, and
//   so on: every tab of the window would end up loaded.
// - Nothing is activated in the destination window while tabs are moving.
// - A window with tabs hidden by another extension is not emptied (mergePlan).

import { mergePlan, NO_GROUP } from "./rules.js";

const BATCH = 100;
let merging = null;

browser.runtime.onMessage.addListener(message => {
  if (message?.type !== "merge") return;
  const { destinationId, currentId } = message;
  // A second request from the same window gets the same result. One from another
  // window is refused: it would get the count of a job that isn't its own.
  if (merging && merging.currentId !== currentId) return Promise.resolve({ error: "busy" });
  merging ??= { currentId, promise: mergeInto(destinationId, currentId).finally(() => (merging = null)) };
  return merging.promise;
});

async function mergeInto(destinationId, currentId) {
  const destination = await browser.windows.get(destinationId);
  const windows = await browser.windows.getAll({ windowTypes: ["normal"] });
  const [viewed] = await browser.tabs.query({ windowId: currentId, active: true });
  const result = { moved: 0, failed: 0, hidden: 0 };
  for (const source of windows) {
    if (source.id === destinationId || source.incognito !== destination.incognito) continue;
    try {
      const { moving, hidden } = mergePlan(await browser.tabs.query({ windowId: source.id }));
      result.hidden += hidden;
      await mergeWindow(moving, destinationId, result);
    } catch {
      // The window may have been closed in the meantime; go on to the next one.
    }
  }
  if (currentId !== destinationId && viewed) await follow(viewed.id, destinationId).catch(() => {});
  return result;
}

// The window the person was in is gone: show the same tab in its new place.
async function follow(tabId, destinationId) {
  const tab = await browser.tabs.get(tabId);
  if (tab.windowId !== destinationId) return;
  await browser.tabs.update(tabId, { active: true });
  await browser.windows.update(destinationId, { focused: true });
}

async function mergeWindow(tabs, destinationId, result) {
  const active = tabs.find(tab => tab.active);
  const pinned = tabs.filter(tab => tab.pinned && tab !== active);
  const unpinned = tabs.filter(tab => !tab.pinned && tab !== active);
  const before = await browser.tabs.query({ windowId: destinationId });
  const pinnedStart = before.filter(tab => tab.pinned).length;

  // Firefox keeps pinned tabs in a block at the start of the strip. There are few
  // of them, so they go one by one, each right after the last pinned one.
  const movedPinned = [];
  for (const tab of pinned) {
    if (await movePinned(tab.id, destinationId, pinnedStart + movedPinned.length)) movedPinned.push(tab);
  }

  // Alone in its group, the active tab has no neighbor to wake: the group goes whole.
  const alone = active && active.groupId !== NO_GROUP && !unpinned.some(tab => tab.groupId === active.groupId);
  if (active && active.groupId !== NO_GROUP && !alone) await browser.tabs.ungroup(active.id);

  const unpinnedStart = before.length + movedPinned.length;
  const movedUnpinned = [];
  const groups = new Map(); // group id at the source → id at the destination
  for (const unit of splitUnits(unpinned)) movedUnpinned.push(...await moveUnit(unit, destinationId, -1, groups));

  result.moved += movedPinned.length + movedUnpinned.length;
  result.failed += pinned.length - movedPinned.length + unpinned.length - movedUnpinned.length;
  if (!active) return;

  // The active tab goes back to the relative position it had in its window.
  const comesBefore = tab => tab.index < active.index;
  const index = unpinnedStart + movedUnpinned.filter(comesBefore).length;
  let ok;
  if (active.pinned) ok = await movePinned(active.id, destinationId, pinnedStart + movedPinned.filter(comesBefore).length);
  else if (alone) ok = (await moveUnit([active], destinationId, index, groups)).length === 1;
  else ok = (await moveBatch([active.id], destinationId, index)).has(active.id);
  if (ok) result.moved++;
  else result.failed++;
  if (ok && !active.pinned && !alone) await settleActive(active, index, groups.get(active.groupId)).catch(() => {});
}

// A tab that lands next to a group is absorbed by it. This puts the active tab
// back in the group it had, or in none, and in the right position.
async function settleActive(active, index, groupId = NO_GROUP) {
  let tab = await browser.tabs.get(active.id);
  if (tab.groupId !== groupId) {
    if (groupId === NO_GROUP) await browser.tabs.ungroup(tab.id);
    else await browser.tabs.group({ tabIds: tab.id, groupId });
    tab = await browser.tabs.get(tab.id);
  }
  if (groupId !== NO_GROUP && tab.index !== index) await browser.tabs.move(tab.id, { index });
}

// Splits the tabs, in order, into units that move together: a whole group or a
// batch of neighboring ungrouped tabs.
function splitUnits(tabs) {
  const units = [];
  for (const tab of tabs) {
    const unit = units.at(-1);
    if (unit && unit[0].groupId === tab.groupId && (tab.groupId !== NO_GROUP || unit.length < BATCH)) unit.push(tab);
    else units.push([tab]);
  }
  return units;
}

// Returns the tabs of the unit that did reach the destination window.
async function moveUnit(tabs, windowId, index, groups) {
  if (tabs[0].groupId === NO_GROUP) {
    const moved = await moveBatch(tabs.map(tab => tab.id), windowId, index);
    return tabs.filter(tab => moved.has(tab.id));
  }
  try {
    const { collapsed } = await browser.tabGroups.get(tabs[0].groupId);
    const group = await browser.tabGroups.move(tabs[0].groupId, { windowId, index });
    groups.set(tabs[0].groupId, group.id);
    // A collapsed group arrives expanded.
    if (collapsed) await browser.tabGroups.update(group.id, { collapsed }).catch(() => {});
    const arrived = new Set((await browser.tabs.query({ windowId, groupId: group.id })).map(tab => tab.id));
    return tabs.filter(tab => arrived.has(tab.id));
  } catch {
    return [];
  }
}

// Returns the ids that did reach the destination window.
async function moveBatch(ids, windowId, index) {
  try {
    return movedIds(await browser.tabs.move(ids, { windowId, index }), windowId);
  } catch {
    // A tab closed midway makes Firefox refuse the whole batch; the remaining
    // ones then go one by one.
    if (ids.length === 1) return new Set();
    const moved = new Set();
    for (const id of ids) {
      try {
        for (const movedId of movedIds(await browser.tabs.move(id, { windowId, index }), windowId)) moved.add(movedId);
        if (index !== -1) index++;
      } catch {}
    }
    return moved;
  }
}

async function movePinned(id, windowId, index) {
  try {
    const [tab] = await browser.tabs.move([id], { windowId, index });
    if (tab?.windowId !== windowId) return false;
    if (!tab.pinned) await browser.tabs.update(id, { pinned: true });
    return true;
  } catch {
    return false;
  }
}

function movedIds(tabs, windowId) {
  const list = Array.isArray(tabs) ? tabs : [tabs];
  return new Set(list.filter(tab => tab?.windowId === windowId).map(tab => tab.id));
}
