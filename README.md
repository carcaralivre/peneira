# Peneira

Find a tab by title or address as you type. An extension for Firefox.

## Features

- **Search**: every word you type has to appear in the title or address. Case and accents don’t matter.
- **Addresses** are matched without `https://`, `www.` or the domain’s ending (`.com`, `.co.uk`…), so “goog” finds Google but “com” doesn’t find everything. Typing or pasting a full address (`github.com/mozilla`, `192.168.0.1`, `localhost:3000`) works too.
- **Containers**: each tab shows the name and color of its container.
- **Duplicate tabs**: lists the tabs with the same address in all windows. **Keep one** closes the others. The same page in different containers, or in a normal and a private window, isn’t a duplicate.
- **Merge windows**: after you confirm, moves the tabs of all windows into the one with the most tabs, with tab groups intact. Private and normal windows don’t mix. A window with tabs hidden by another extension stays open.

## Usage

- **Click** the toolbar button, or press **⌘.** (Ctrl+. on Windows and Linux), to open the list of the window’s tabs.
- **↑ ↓** move through the list and **Enter** goes to the tab.
- **Shift+Delete**, or the **×** in the row, closes a tab without leaving the list. With the search empty, **⌘⌫** (Ctrl+⌫) does too.
- **Esc** clears the search, then closes the list.
- To change the shortcut, go to `about:addons` → gear menu → **Manage Extension Shortcuts**.

## Privacy

No data leaves the browser.

## Development

```sh
npm ci --ignore-scripts   # install web-ext, in its locked version
npm test                  # run the tests
npm run lint              # validate the extension
npm run build             # build the .zip in web-ext-artifacts/
```

## Publishing

Raise `version` in `manifest.json` in the pull request. When it reaches `main`, GitHub Actions runs the checks and publishes the new version, with the listing in `store/amo.json`, on addons.mozilla.org.

## License

[MPL 2.0](LICENSE)
