# Peneira 2.0 audit

This report describes an earlier version; file names and texts may have changed since.

Base: commit `e084d29`. The audit did not change any code; line numbers refer to that commit. The fixes came later, in version 2.1 (see "What was done").

## What the app is

An extension for Firefox (Manifest V3, plain JavaScript, no build and no dependencies). Three parts:

- `popup.html` + `popup.js`: the palette. Searches, switches and closes tabs, and lists duplicates.
- `gather.js` (background): moves tabs from other windows to the current one.
- `icon.js` (background): paints the toolbar icon with the theme color.

Publishing is automatic: a push to `main` that changes `manifest.json` sends the version to AMO (addons.mozilla.org).

There is **no** backend, database, login, local storage or network calls. These areas were checked and do not apply.

## How it was tested

A real Firefox 162.0.2, with the extension installed temporarily in disposable profiles: multiple windows, containers, a private tab, tab groups, suspended tabs (up to 2,000) and slow pages. Nothing was sent to AMO.

- **Confirmed (test)**: reproduced in Firefox.
- **Confirmed (code)**: reading the code is enough to prove it.
- **Not confirmed**: appears only in the final section.

## Summary

| # | Severity | Problem | Where |
|---|---|---|---|
| 1 | Critical | Different tabs still loading become "duplicates" and are closed | `popup.js:242-245`, `:144` |
| 2 | High | Different containers count as duplicates (your request) | `popup.js:244`, `:144`, `:131`, `:71` |
| 3 | High | A private tab and a normal tab count as duplicates | the same |
| 4 | High | Merging windows asks for no confirmation and cannot be undone (your request) | `popup.js:187-199` |
| 5 | High | Merging windows destroys tab groups | `gather.js:41-61`, `:78` |
| 6 | Medium | Confusing icons and two identical "×" with different effects (your request) | `popup.html:79`, `:156-167`; `popup.js:73-78`, `:96` |
| 7 | Medium | Searching for `github.com`, an IP or a port does not find the tab | `popup.js:25-36` |
| 8 | Medium | Ctrl+⌫ closes the tab while the person is editing the search | `popup.js:220-222` |
| 9 | Medium | Screen readers do not know which tab is selected | `popup.js:84-113`, `popup.html:171` |
| 10 | Medium | The icon upload to AMO shows green even when it fails | `amo-icone.yml:37-40` |
| 11 | Medium | Store publishing with no tests and an unprotected `main` | `amo.yml:6-27` |
| 12 | Low | "Window 53": an internal number that does not help find the window | `popup.js:92`, `:97` |
| 13 | Low | The copy that is kept may be the worst one | `popup.js:150-152` |
| 14 | Low | While merging windows, clicking a tab does nothing | `popup.js:119`, `:159` |
| 15 | Low | A merge request from another window gets the wrong result | `gather.js:15-22` |
| 16 | Low | The toolbar icon loses the theme color when the extension is re-enabled | `icon.js:27-29` |
| 17 | Low | The whole list is redrawn on every keystroke | `popup.js:65-106`, `:112` |
| 18 | Low | Contrast below the minimum on the selected row | `popup.html:10`, `:20`, `:23` |
| 19 | Low | Fixed width cuts off the buttons on narrow screens | `popup.html:29` |
| 20 | Low | AMO keys exposed to dependencies without pinned versions | `amo.yml:24-27` |
| 21 | Low | Outdated store and reviewer texts; unused `amo.json` | `loja/ficha.md:26`, `loja/amo.json` |
| 22 | Low | Documentation files ship inside the published package | `web-ext-config.mjs:2` |

## Critical

### 1. Different tabs still loading are treated as duplicates and closed

- **Where:** `popup.js:242-245` (groups by `tab.url`), `popup.js:143-154` (closes the copies).
- **What happens:** while a new page has not responded, Firefox reports its address as `about:blank`. All tabs in this state fall into the same group.
- **Impact:** tab loss. It affects anyone who opens several links at once or has a slow internet connection. In the test, `/slow0`, `/slow1` and `/slow2` appeared in an `about:blank` group with the blank tab. One click on the group's × closed all three and left only the empty one. The new query made before closing does not protect them, because the address is still `about:blank`.
- **Fix:** leave `about:blank` out of the duplicates, both in the listing and in the check before closing. Use a single key function (see item 2).
- **Status:** Confirmed (test).

## High

### 2. Identical tabs in different containers count as duplicates

- **Where:** `popup.js:244-245` (grouping), `:144` (close group), `:131` (close one tab) and `:71` (group header).
- **Impact:** anyone who uses containers to have two accounts on the same site loses an open session. In the test, `/mail` with no container, in "Work" and in "Bank" formed a single group; the × closed the two in containers.
- **Fix:** group by address **and** container:

  ```js
  const duplicateKey = tab =>
    !tab.url || tab.url === "about:blank" ? null : `${tab.cookieStoreId}\n${tab.url}`;
  ```

  Use this key in all four places. `:71` is easy to forget: without it, two groups with the same address in different containers would sit under a single header.
- **Permissions:** Firefox already provides `cookieStoreId` with the current `tabs` permission. To **show** the container's name and color you need `contextualIdentities`, which does not trigger a warning at installation (checked in the Firefox 162 code).
- **Status:** Confirmed (test). The availability of `cookieStoreId` and reading the names were also tested.

### 3. A private tab and a normal tab count as duplicates

- **Where:** the same places as item 2.
- **Impact:** with the extension allowed in private windows, `/noticias` open in both formed one group, and the × closed the private one. That page's private session is lost.
- **Fix:** the key from item 2 already solves it, because private tabs have their own `cookieStoreId`.
- **Status:** Confirmed (test).

### 4. Merging windows acts on the first click and cannot be undone

- **Where:** `popup.js:187-199`.
- **Impact:** the button sits next to "duplicates". One wrong click mixes all windows into one. In the test, the source windows did not appear in Firefox's list of closed windows (0 records), so there is no way to reopen them; everything would have to be separated by hand.
- **Fix:** the first click shows a confirmation inside the popup itself, in place of the list, and only the second one executes:

  > **Bring 37 tabs from 3 windows to this one?**
  > The other windows will be closed. This cannot be undone.
  > [Cancel] [Merge 37 tabs]

  Initial focus on Cancel, Esc cancels. Count only the windows that will actually be affected (normal ones with the same privacy); if there are none, say so without asking. Do not add the confirmation on top of the list: the popup already takes up 593 of the 600 px allowed when it shows a message.
- **Status:** Confirmed (test).

### 5. Merging windows destroys tab groups

- **Where:** `gather.js:41-61` (batches) and `:78` (`tabs.move`).
- **Impact:** the "Trip" group, with two tabs, arrived dissolved: name, color and grouping were gone, with no warning and no way back. Tabs hidden by other extensions also arrived visible.
- **Fix:** request the `tabGroups` permission (no warning at installation) and move each whole group with `browser.tabGroups.move(groupId, { windowId, index: -1 })`; loose tabs continue in batches. Handle the active tab being inside a group, to keep the care of not waking suspended tabs. For hidden ones, the simplest option is not to move them and to report how many stayed.
- **Status:** Confirmed (test). `tabGroups.move` was tested on a copy: it preserved name, container and grouping.

## Medium

### 6. Confusing icons and two identical "×" with different effects

- **Where:** `popup.html:156-162` (duplicates), `:163-167` and `:79` (merge windows, rotated 90° by CSS); `popup.js:73-78` and `:96` (the ×).
- **Impact:**
  - Duplicates: the drawing looks like "restore window" and suggests neither copy nor cleanup.
  - Merge windows: it turns into a "Y" with a downward arrow, the Git merge symbol. It does not evoke windows.
  - In duplicates mode, the header × closes **all copies but one** and the row × closes **one tab**. They are identical and aligned in the same column; only the hover text tells them apart.
- **Fix:** change the drawings (also remove the rotation from `popup.html:79`) and replace the header × with a text button, such as "Close 2 copies".

  Duplicates, two sheets with × on the front one:

  ```html
  <path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2"/>
  <rect x="8" y="8" width="12" height="12" rx="2"/>
  <path d="m12 12 4 4m0-4-4 4"/>
  ```

  Merge windows, arrows converging on a window:

  ```html
  <rect x="6.5" y="5" width="11" height="14" rx="2"/>
  <path d="M6.5 9.5h11M1.5 9.5 4 12l-2.5 2.5M22.5 9.5 20 12l2.5 2.5"/>
  ```
- **Status:** Confirmed on screen, light and dark. The proposals were drawn at 20 px in both themes; the final choice is yours.

### 7. Searching by the full address does not find the tab

- **Where:** `popup.js:25-36`, used on line 39.
- **Impact:** the domain ending is removed from the tab, but not from what the person types. Test results:

  | Search | Open tab | Result |
  |---|---|---|
  | `github.com` | github.com/carcaralivre/peneira | none |
  | `192.168.0.1` | 192.168.0.1/admin (shown as `192.168/admin`) | none |
  | `localhost:3000` | localhost:3000/painel (the port disappears) | none |
  | `ibm` | developer.ibm.com (shown as `developer`) | none |
  | `bbc` | news.bbc.com (shown as `news`) | none |

  A stray `%` in the address (`?q=100%`) makes `decodeURIComponent` fail, and the tab is then compared against the whole address. In duplicates mode the search already uses the whole address (`popup.js:249`), so the same search behaves in two ways.
- **Fix:** words containing `.`, `:` or `/` compare against the full address without `https://` and `www.`; the others follow the current rule, and "com" still does not bring up everything. Do not truncate IPs, keep the port and only remove the second-level part when the ending is a country one (`com.br`, `co.uk`). Isolate `decodeURIComponent` in its own `try`.
- **Status:** Confirmed (test).

### 8. Ctrl+⌫ closes the tab while the person is editing the search

- **Where:** `popup.js:220-222`.
- **Impact:** on Windows and Linux, Ctrl+⌫ deletes the last word; on Mac, ⌘⌫ deletes the line. Anyone who corrects the search by reflex closes the selected tab. The shortcut is documented, but the effect is destructive.
- **Fix:** with text in the field, let the shortcut edit the text; close the tab only when the field is empty. Offer another shortcut for closing during a search, for example Shift+Delete. Update the README, the listing and the × text.
- **Status:** Confirmed (test): with "127" typed, the tab was closed.

### 9. Screen readers do not know which tab is selected

- **Where:** `popup.html:152` and `:171`; `popup.js:84-113`.
- **Impact:** the arrow keys only swap a CSS class. Focus stays in the field and nothing announces the chosen tab. The rows are `<li>` elements with a click handler, with no selectable item role. Anyone who relies on a screen reader presses Enter or closes a tab without knowing which one.
- **Fix:** field with `role="combobox"`, `aria-controls` and `aria-activedescendant`; list with `role="listbox"`; rows with `role="option"`, `id` and `aria-selected`. Since the × is inside the row, keep closing available by keyboard too.
- **Status:** Confirmed (code). Not tested with a screen reader.

### 10. The icon upload to AMO shows green even when it fails

- **Where:** `.github/workflows/amo-icone.yml:37-40`.
- **Impact:** the `curl` result is piped through `jq`, and the default Actions shell does not use `pipefail`. The step ends with the result of `jq`. Simulating a 401 rejection on a local server, the output was `{"icon_url": null}` and exit code 0. An expired key would go unnoticed.
- **Fix:** `shell: bash` on the step (Actions then turns on `pipefail`) and `jq -e .icon_url`.
- **Status:** Confirmed (local test).

### 11. Automatic publishing with no tests and an unprotected `main`

- **Where:** `.github/workflows/amo.yml:6-27`.
- **Impact:** the repository has no tests. The only filter before the store is `web-ext lint`, which passes with 0 errors despite items 1 to 5. `main` has no protection on GitHub, so a direct push that changes the manifest is sent to users.
- **Fix:** separate the pure rules (duplicate key, which copy to keep, address cleanup) into a testable file, with `node --test`, and require the tests before `sign`. Also run lint and tests on pull requests. Protect `main`.
- **Status:** Confirmed (code and GitHub API).

## Low

### 12. "Window 53" does not identify the window

- **Where:** `popup.js:92` and `:97`.
- **Impact:** it is Firefox's internal number, not visible anywhere else. With two windows, the test showed "Window 1" and "Window 53". There is no way to decide which copy to close.
- **Fix:** "This window" and "Other window · 12 tabs", or number them 1, 2, 3. Include the container.
- **Status:** Confirmed (test).

### 13. The copy that is kept may be the worst one

- **Where:** `popup.js:150-152`.
- **Impact:** the preference is pinned, then current window, then active. In ties the first one stays. A suspended copy can survive while the one playing sound, or the one used a minute ago, is closed.
- **Fix:** break ties by sound, not suspended and most recent use (`audible`, `discarded`, `lastAccessed`, already available).
- **Status:** Confirmed (code).

### 14. While merging windows, clicking a tab does nothing

- **Where:** `popup.js:119` and `:159`.
- **Impact:** the list remains visible and looks normal, but clicks and Enter are silently ignored. With 1,500 tabs the operation took between 4 and 9 seconds.
- **Fix:** dim the list and mark it with `aria-busy` while it works.
- **Status:** Confirmed (code); duration measured in the test.

### 15. A merge request from another window gets the wrong result

- **Where:** `gather.js:15-22`.
- **Impact:** if two windows ask at the same time, the second receives "4 tabs merged" from the first one's request, even though its own tabs were taken away. It is rare.
- **Fix:** store the destination in progress. If it is a different one, reply that a merge is already under way.
- **Status:** Confirmed (test).

### 16. The toolbar icon loses the theme color when the extension is re-enabled

- **Where:** `icon.js:27-29`.
- **Impact:** painting only runs on installation, on Firefox startup and on theme change. After disabling and re-enabling, the icon goes back to the default color and stays that way until one of those events. In the test, with an orange theme, only it stayed lilac.
- **Fix:** also call `paintIcon()` when the script loads, keeping the three events. The cost is one paint each time the background wakes up.
- **Status:** Confirmed (test).

### 17. The whole list is redrawn on every keystroke

- **Where:** `popup.js:65-106` (render) and `:112` (selection walks every row).
- **Impact:** time per keystroke on this machine: 15 ms with 300 tabs and 71 ms with 2,000. It is only a nuisance with thousands of tabs, a case that `gather.js` itself claims to handle.
- **Fix:** draw the first 100 to 200 rows and fill in on scroll; in `select`, touch only the old row and the new one. `prepare` (`:39`) also calls `cleanUrl` twice per tab; just store the result.
- **Status:** Confirmed (test).

### 18. Contrast below the minimum on the selected row

- **Where:** `popup.html:10`, `:20`, `:23`, applied at `:127` and `:116`.
- **Impact:** the 12 px address text on the selected row has a contrast of 3.76 in dark and 4.44 in light; the counter in the dark field has 4.46. The recommended minimum (WCAG AA) is 4.5. The dark one is what you notice.
- **Fix:** lighten `--muted` in dark (for example `#a9a8b3`) and darken it a little in light (`#63636b`).
- **Status:** Confirmed (calculation).

### 19. Fixed width cuts off the buttons on narrow screens

- **Where:** `popup.html:29` (`width: 520px`).
- **Impact:** on a 390 px screen, the buttons and every × fall outside the visible area. Today it affects almost no one: the extension is not offered on Firefox for Android (see "Responsiveness").
- **Fix:** only worth doing if you want to support Android: `width: min(520px, 100vw)`, × always visible on touch and buttons larger than the current 22 px. Merging windows does not apply there.
- **Status:** Confirmed (test, with desktop Firefox on a narrow screen).

### 20. AMO keys exposed to dependencies without pinned versions

- **Where:** `.github/workflows/amo.yml:24-27`.
- **Impact:** `web-ext` is pinned at 10.9.0, but the dozens of packages it pulls in are not. If one of them is compromised, it runs with access to the keys that publish the extension. The file also does not limit the GitHub token permissions, unlike `amo-icone.yml:11`.
- **Fix:** `package.json` and `package-lock.json` with `web-ext`, installed with `npm ci --ignore-scripts`; add `permissions: contents: read`; put the keys in an Environment restricted to `main`.
- **Status:** Confirmed (code). There is no sign of compromise.

### 21. Outdated store texts and unused `amo.json`

- **Where:** `loja/ficha.md:26`, `loja/amo.json`, `README.md:5-12`.
- **Impact:** the note to the reviewer says the extension uses only `query`, `update` and `remove`, from the popup. Since then, `tabs.move`, `windows`, `theme` and a background script have been added. An incorrect note can delay the review. The README and description mention neither duplicates nor merging windows. `amo.json` is not read by anything: the workflow does not pass `--amo-metadata`.
- **Fix:** update the texts along with the next version. Pass `--amo-metadata=loja/amo.json` to `sign` or delete the file.
- **Status:** Confirmed (code). I did not see the published listing.

### 22. Documentation ships inside the published package

- **Where:** `web-ext-config.mjs:2`.
- **Impact:** only `loja` and the config itself are ignored. The README already goes into the package, and **this `AUDITORIA.md` would go too** in the next publication.
- **Fix:** add `AUDITORIA.md` and `README.md` to `ignoreFiles` before publishing.
- **Status:** Confirmed (package built locally).

## Security

- **Secrets:** none in the code or in the Git history. The AMO keys are referenced by name in `.github/workflows/amo.yml:26-27` and `amo-icone.yml:21-22`, coming from GitHub Secrets.
- **Injection:** titles and addresses are inserted with `textContent`. There is no `innerHTML`, `eval` or external script.
- **Permissions:** only `tabs`, the minimum for what the extension does.
- **Privacy:** opening the popup generated no request to the test server, and site icons came embedded. This is consistent with "no data leaves the browser".

## Responsiveness

| Size | Result |
|---|---|
| Desktop (1440×900, light and dark) | No clipping. Popup of 520×570 px |
| Tablet (820×1180) | No clipping |
| Phone (390×844) | Cut off on the right (item 19) |
| Desktop with a short screen (1280×560) | The end of the list goes past the edge of the screen |
| Button in the extensions panel | No clipping |

Tablet and phone were simulated with desktop Firefox on screens of those sizes. `manifest.json:6-12` does not declare `gecko_android`, so the extension is not offered on Firefox for Android. On iPhone and iPad, Firefox does not accept extensions.

## Checked and ruled out

- **Merging windows being interrupted when Firefox shuts down the background script:** with the limit reduced to 1.5 s and the popup closed, 1,500 tabs were moved to the end.
- **Merging windows waking suspended tabs:** only 2 of the 1,502 were loaded at the end.
- **The list jumping back to the top when a tab is closed:** the position was kept.

## Fix plan

Each batch fits in a small pull request. Batches 1 to 3 can already ship as one version.

| Batch | Items | Content |
|---|---|---|
| 1. Stop closing the wrong tab | 1, 2, 3, 22 | Single key by address and container, without `about:blank`; remove this file from the package |
| 2. Merge windows safely | 4, 14, 15 | Confirmation in the popup, busy list, concurrent request |
| 3. Icons and clarity | 6, 12, 13 | New icons, "Close N copies", window and container name, better kept copy |
| 4. Preserve groups | 5 | `tabGroups` permission, move whole groups, hidden tabs |
| 5. Search and keyboard | 7, 8 | Full address, IP and port; Ctrl+⌫ |
| 6. Publishing | 10, 11, 20 | Visible failure, tests before publishing, pinned dependencies |
| 7. Polish | 9, 16, 17, 18, 21 | Screen reader, icon, performance, contrast, texts |
| Optional | 19 | Only if Android is to be supported |

Suggestion: in batch 1, create the pure rules file and the first tests, so the following batches start out covered.

## What was done (version 2.1)

All batches were applied, except the optional one. Differences from what was proposed:

- **5 and hidden tabs:** a window that has tabs hidden by another extension stays open with its current tab. Emptying it made Firefox close it along with the hidden ones.
- **12:** the other window is identified by its active tab, as in the title bar: “Calendar” window.
- **16:** the icon is also painted on every load of the script.
- **21:** `amo.json` is now sent on publication and replaces the store summary and description. It will only really be tested on the next publication.
- **2:** showing the container's name and color uses `contextualIdentities`, which turns on Firefox containers for those who had them turned off.

Verified on Firefox 162 and 142: duplicates, merge windows, search and keyboard.

**Still missing, in the GitHub settings:** protect `main` (item 11), and create the `amo` environment restricted to `main`, with the AMO keys inside it (item 20).

**Not done:** 19. It only matters on Firefox for Android, where the extension is not offered.

## What was not analyzed

- **Firefox on Mac and Windows.** The tests were on Linux. The Mac shortcuts were only read in the code.
- **Automatic closing of the popup.** It was locked open in the tests, because the environment has no window manager. Still to check whether closing the **active** tab from the list closes the popup, contrary to the README.
- **Conflict of the Ctrl+. shortcut** with other extensions or with the system.
- **A real screen reader** (NVDA, VoiceOver, Orca).
- **AMO dashboard, published listing and Secrets configuration.** No access.
- **Split view and tabs on sites that ask for confirmation on close.** Not tested.
