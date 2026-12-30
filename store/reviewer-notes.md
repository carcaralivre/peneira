# Peneira: notes for AMO

The name, summary, description and categories are in `amo.json`, and `publish.yml` sends them with each version. The rest is set by hand in the Developer Hub.

- Icon: `icons/peneira.png`, sent by `store-icon.yml`
- Screenshots: 1) The list of tabs, filtered by a search; 2) Duplicate tabs in two containers

## Notes to the reviewer

A tab switcher popup. No network, no storage, no content scripts, no build step.

- Popup (`popup.js`, `rules.js`): lists, activates and closes tabs (`tabs.query`, `update`, `remove`), and finds duplicates across windows. Favicons come from `tab.favIconUrl`.
- Background (`merge.js`): on request, and after a confirmation in the popup, moves the tabs of the other windows into the one with the most tabs (`tabs.move`, `tabs.group`, `tabs.ungroup`, `tabGroups.move`). It runs in the background so that it survives the popup closing.
- Background (`icon.js`): paints the toolbar icon with the theme's icon color (`theme.getCurrent`, `action.setIcon`).

Permissions: `tabs` for titles and addresses; `tabGroups` to move groups whole; `contextualIdentities` only to show container names and colors.
