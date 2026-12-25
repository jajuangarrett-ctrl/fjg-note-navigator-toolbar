## Folder Navigator 0.1.41 — mobile results and exact locations

Folder results precede a separate Files (or Notes) section. Actual numbered roots and their primary children take priority; names are alphabetical within those levels. Case, whitespace and punctuation variants share one display heading, while every exact path remains a separate selectable location. Secondary locations expand beneath the heading; folders matching only through their location expand separately. Nothing is moved, renamed, merged or deleted.

The navigator uses one scrolling results area with persistent search, Close, Back and Parent controls, wrapping paths and touch targets. On mobile it fills the available visual viewport, respects safe insets, and does not refocus search after drilling into a folder. Enter dismisses search focus. Back restores the prior query, scroll position and expanded groups. Existing filters, copy-path modifiers and host callbacks remain available.

VCC Quick Actions → Folder Navigator, Duo's Navigator toolbar action and the exact-file API used by File Focus share this implementation. No VCC, Companion or Duo release is required.

Validation: build/typecheck and six automated tests passed, plus native VCC entry-point checks for grouped locations, exact selection, Back/search state, root priority, empty results, and the in-VCC file preview. Responsive checks passed at 1100×800, 320×640, 386×720 and 867×430, plus reduced-height keyboard simulations. Physical Duo and its keyboard remain unverified.

# FJG Note Navigator Toolbar

## Purpose

Build a mobile-friendly Obsidian toolbar for Franklin's folder-first vault workflow.

The plugin should make common navigation and path-sharing actions available directly from the current note, especially on iPhone where the file explorer is slower to use.

This project was cloned from `chrisgurney/obsidian-note-toolbar` and then customized. The upstream clone remote is named `upstream`; do not push Franklin-specific work back to that repository.

## Source And Install Paths

Source:

`/Users/franklingarrett/Codex/plugins/custom-note-toolbar/`

Installed plugin:

`/Users/franklingarrett/FJG Vault/.obsidian/plugins/fjg-note-navigator-toolbar/`

Vault planning note:

`/Users/franklingarrett/FJG Vault/Artifacts/Custom Toolbar/Toolbar Plugin Ideas.md`

## Current Build

Plugin id: `fjg-note-navigator-toolbar`

Plugin name: `FJG Note Navigator Toolbar`

Version: `0.1.34`

Folder Navigator search now shows one relevance-ranked list across folders and Markdown notes. Exact names come first, then close title matches and acronyms, then matches only in the path. Clear search to return to the usual grouped browsing view. Search stays on-device and keeps the existing folder scope, note visibility preferences, and modifier shortcuts.

The source includes the previously local-only folder clipboard, file upload, and responsive search improvements so this update does not revert them.

Build command:

```bash
npm run build
```

Install command:

```bash
mkdir -p "/Users/franklingarrett/FJG Vault/.obsidian/plugins/fjg-note-navigator-toolbar"
cp manifest.json main.js styles.css "/Users/franklingarrett/FJG Vault/.obsidian/plugins/fjg-note-navigator-toolbar/"
```

## Feature Scope

- Folder Navigator: browse the vault root by default, plus subfolders, parent folder, and linked notes from the active note.
- Copy Page Text: run FJG File Focus's existing action to copy the active note's Markdown body without YAML properties.
- Copy Location: copy vault path, folder path, full system path, Obsidian URI, wiki link, or Markdown link.
- Reveal File: run Obsidian's built-in Reveal active file in navigation action.
- Recent Notes: show recent Markdown files with current-folder items prioritized.
- Bookmarks: show saved Obsidian bookmarks plus configured shortcuts.
- Open Folder: open current folder, vault root, configured folders, or project folders in Finder/File Explorer on desktop.
- AI / Project Folders: open configured vault folders from a quick popup.
- Settings: choose visible buttons and configure folder, note, and project shortcuts.

## v0.1.24 Layout Update

- Folder and current-folder recent lists are capped around three visible rows.
- Notes, all-recent, and bookmark-style lists are capped around five visible rows.
- Mobile rows are slightly tighter so the Notes section sits higher and gets more space.

## v0.1.25 Layout Update

- Subfolder/current-folder caps are tightened further so the fourth folder row does not show on mobile.

## v0.1.26 Navigation Update

- Folder Navigator adds a top-left Back button above the title.
- Back returns to the previous drilled folder when available, otherwise it goes to the parent folder.

## v0.1.27 Search Update

- Folder Navigator search now finds matching folders deeper in the current folder tree.
- Matching folder results remain tappable drill-down rows.

## v0.1.28 Navigation Update

- Adds a Reveal File toolbar button and left ribbon icon.
- The button runs Obsidian's built-in `file-explorer:reveal-active-file` command.

## v0.1.29 Copy Update

- Adds a Copy Page Text button to the note-level toolbar.
- The button invokes FJG File Focus's existing `copy-current-note-to-clipboard` action, preserving its YAML-removal behavior.

## Important Distinction

The upstream community plugin install is:

`/Users/franklingarrett/FJG Vault/.obsidian/plugins/note-toolbar/`

That is not the custom plugin install. This custom plugin uses a different id and must be installed into:

`/Users/franklingarrett/FJG Vault/.obsidian/plugins/fjg-note-navigator-toolbar/`

If the custom plugin seems to disappear in Obsidian, first check that this install folder exists and that `manifest.json` contains `"id": "fjg-note-navigator-toolbar"`.

### Show a Folder Navigator result in Files

- **Shift–Option–click** a folder result on Mac to copy its full system path without leaving the navigator. On file results, it still reveals the file in Obsidian Files when the host allows it. The equivalent on other desktops is Shift–Alt–click.
- **Shift–click** on a folder still copies its vault path. **Command–Shift–Option–click** on a folder opens the existing attach-file picker, also available via the attach-file command.

### Compact Folder Navigator (0.1.36)

- Back shares a header row with the navigator title and folder path. On a narrow pane, the path can drop under the title beside Back.
- Shorter folder and note cards show more results while preserving legible text and touch targets.

### 0.1.38

Vault Center Quick Actions can open the Navigator at the exact dashboard folder and route picks back to its existing preview without invoking the Files sidebar. Ordinary Navigator commands are unchanged.
