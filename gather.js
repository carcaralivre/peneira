// Reunir abas: traz para uma janela as abas de todas as outras janelas normais
// de mesma privacidade. Roda no fundo, e não no popup, porque o popup fecha
// quando perde o foco e a operação morreria pela metade.
//
// Pensado para milhares de abas, a maioria suspensa:
// - As abas vão em lotes (uma chamada a tabs.move por lote, não por aba).
// - A aba ativa de cada janela de origem sai por último. Se saísse antes, o
//   Firefox ativaria a vizinha, o que tira a aba da suspensão; essa vizinha
//   seria movida em seguida, a próxima seria ativada, e assim por diante:
//   todas as abas da janela acabariam carregadas. Saindo por último, ela é a
//   única que resta e a janela simplesmente fecha.
// - Nada é ativado na janela de destino.

const BATCH = 100;
let gathering = null;

browser.runtime.onMessage.addListener(message => {
  if (message?.type !== "gather") return;
  // Um segundo pedido enquanto o primeiro corre recebe o mesmo resultado.
  gathering ??= gatherInto(message.windowId).finally(() => (gathering = null));
  return gathering;
});

async function gatherInto(destinationId) {
  const destination = await browser.windows.get(destinationId);
  if (destination.type !== "normal") return { error: "not-normal" };
  const windows = await browser.windows.getAll({ windowTypes: ["normal"] });
  const result = { moved: 0, failed: 0 };
  for (const source of windows) {
    if (source.id === destinationId || source.incognito !== destination.incognito) continue;
    try {
      const tabs = await browser.tabs.query({ windowId: source.id });
      await gatherWindow(tabs.sort((a, b) => a.index - b.index), destinationId, result);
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

  const unpinnedStart = before.length + movedPinned.length;
  const movedUnpinned = [];
  for (let i = 0; i < unpinned.length; i += BATCH) {
    const batch = unpinned.slice(i, i + BATCH);
    const moved = await moveBatch(batch.map(tab => tab.id), destinationId);
    movedUnpinned.push(...batch.filter(tab => moved.has(tab.id)));
  }

  result.moved += movedPinned.length + movedUnpinned.length;
  result.failed += pinned.length - movedPinned.length + unpinned.length - movedUnpinned.length;
  if (!active) return;

  // A ativa volta para a mesma posição relativa que tinha na janela de origem.
  const ok = active.pinned
    ? await movePinned(active.id, destinationId, pinnedStart + movedPinned.filter(tab => tab.index < active.index).length)
    : (await moveBatch([active.id], destinationId, unpinnedStart + movedUnpinned.filter(tab => tab.index < active.index).length)).has(active.id);
  if (ok) result.moved++;
  else result.failed++;
}

// Devolve os ids que de fato chegaram à janela de destino.
async function moveBatch(ids, windowId, index = -1) {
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
