// Reunir abas: traz para uma janela as abas de todas as outras janelas normais
// de mesma privacidade. Roda no fundo, e não no popup, porque o popup fecha
// quando perde o foco e a operação morreria pela metade.
//
// Pensado para milhares de abas, a maioria suspensa:
// - As abas vão em lotes (uma chamada a tabs.move por lote, não por aba).
// - Grupos de abas vão inteiros, com tabGroups.move; aba por aba, o Firefox
//   desfaz o grupo.
// - A aba ativa de cada janela de origem sai por último, e sai do grupo dela
//   antes de o grupo ir. Se saísse antes das outras, o Firefox ativaria a
//   vizinha, o que tira a aba da suspensão; essa vizinha seria movida em
//   seguida, a próxima seria ativada, e assim por diante: todas as abas da
//   janela acabariam carregadas.
// - Nada é ativado na janela de destino.
// - Janela com abas ocultas por outra extensão não é esvaziada (gatherPlan).

import { gatherPlan, NO_GROUP } from "./rules.js";

const BATCH = 100;
let gathering = null;

browser.runtime.onMessage.addListener(message => {
  if (message?.type !== "gather") return;
  const { windowId } = message;
  // Um segundo pedido da mesma janela recebe o mesmo resultado; o de outra
  // janela é recusado, senão receberia a contagem de um trabalho que não é dela.
  if (gathering && gathering.windowId !== windowId) return Promise.resolve({ error: "busy" });
  gathering ??= { windowId, promise: gatherInto(windowId).finally(() => (gathering = null)) };
  return gathering.promise;
});

async function gatherInto(destinationId) {
  const destination = await browser.windows.get(destinationId);
  if (destination.type !== "normal") return { error: "not-normal" };
  const windows = await browser.windows.getAll({ windowTypes: ["normal"] });
  const result = { moved: 0, failed: 0, hidden: 0 };
  for (const source of windows) {
    if (source.id === destinationId || source.incognito !== destination.incognito) continue;
    try {
      const { moving, hidden } = gatherPlan(await browser.tabs.query({ windowId: source.id }));
      result.hidden += hidden;
      await gatherWindow(moving, destinationId, result);
    } catch {
      // A janela pode ter sido fechada no meio do caminho; segue para a próxima.
    }
  }
  return result;
}

async function gatherWindow(tabs, destinationId, result) {
  const active = tabs.find(tab => tab.active);
  const pinned = tabs.filter(tab => tab.pinned && tab !== active);
  const unpinned = tabs.filter(tab => !tab.pinned && tab !== active);
  const before = await browser.tabs.query({ windowId: destinationId });
  const pinnedStart = before.filter(tab => tab.pinned).length;

  // O Firefox guarda as fixadas num bloco no começo da barra; elas são poucas,
  // então vão uma a uma, cada uma logo depois da última fixada.
  const movedPinned = [];
  for (const tab of pinned) {
    if (await movePinned(tab.id, destinationId, pinnedStart + movedPinned.length)) movedPinned.push(tab);
  }

  // Sozinha no grupo, a ativa não tem vizinha para acordar: o grupo vai inteiro.
  const alone = active && active.groupId !== NO_GROUP && !unpinned.some(tab => tab.groupId === active.groupId);
  if (active && active.groupId !== NO_GROUP && !alone) await browser.tabs.ungroup(active.id);

  const unpinnedStart = before.length + movedPinned.length;
  const movedUnpinned = [];
  const groups = new Map(); // id do grupo na origem → id no destino
  for (const unit of splitUnits(unpinned)) movedUnpinned.push(...await moveUnit(unit, destinationId, -1, groups));

  result.moved += movedPinned.length + movedUnpinned.length;
  result.failed += pinned.length - movedPinned.length + unpinned.length - movedUnpinned.length;
  if (!active) return;

  // A ativa volta para a mesma posição relativa que tinha na janela de origem.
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

// Ao cair ao lado de um grupo, a aba é absorvida por ele. Aqui a ativa volta ao
// grupo que tinha, ou a nenhum, e à posição certa.
async function settleActive(active, index, groupId = NO_GROUP) {
  let tab = await browser.tabs.get(active.id);
  if (tab.groupId !== groupId) {
    if (groupId === NO_GROUP) await browser.tabs.ungroup(tab.id);
    else await browser.tabs.group({ tabIds: tab.id, groupId });
    tab = await browser.tabs.get(tab.id);
  }
  if (groupId !== NO_GROUP && tab.index !== index) await browser.tabs.move(tab.id, { index });
}

// Divide as abas, na ordem, em unidades que se movem juntas: um grupo inteiro ou
// um lote de abas soltas vizinhas.
function splitUnits(tabs) {
  const units = [];
  for (const tab of tabs) {
    const unit = units.at(-1);
    if (unit && unit[0].groupId === tab.groupId && (tab.groupId !== NO_GROUP || unit.length < BATCH)) unit.push(tab);
    else units.push([tab]);
  }
  return units;
}

// Devolve as abas da unidade que de fato chegaram à janela de destino.
async function moveUnit(tabs, windowId, index, groups) {
  if (tabs[0].groupId === NO_GROUP) {
    const moved = await moveBatch(tabs.map(tab => tab.id), windowId, index);
    return tabs.filter(tab => moved.has(tab.id));
  }
  try {
    const { collapsed } = await browser.tabGroups.get(tabs[0].groupId);
    const group = await browser.tabGroups.move(tabs[0].groupId, { windowId, index });
    groups.set(tabs[0].groupId, group.id);
    // Um grupo recolhido chega aberto.
    if (collapsed) await browser.tabGroups.update(group.id, { collapsed }).catch(() => {});
    const arrived = new Set((await browser.tabs.query({ windowId, groupId: group.id })).map(tab => tab.id));
    return tabs.filter(tab => arrived.has(tab.id));
  } catch {
    return [];
  }
}

// Devolve os ids que de fato chegaram à janela de destino.
async function moveBatch(ids, windowId, index) {
  try {
    return movedIds(await browser.tabs.move(ids, { windowId, index }), windowId);
  } catch {
    // Uma aba fechada no meio do lote faz o Firefox recusar o lote inteiro;
    // aí as que restam vão uma a uma.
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
