## Folder Navigator 0.1.42 — browse the actual folder tree

Ordinary browsing shows one continuous list of the live folder's direct children. Numbered names sort naturally before alphabetical names; folders with only symbols follow. Each compact, lightly rounded row contains one outlined folder icon and the folder's own name. There are no category headings, folder counts, or repeated paths. Newly created roots appear automatically. Tapping a folder opens its direct children.

The include-subfolder-contents preference continues to control file contents, but never flattens the folder tree. Files and linked notes remain in separate sections. Search still reaches descendant folders; each result keeps its own name, with a muted parent location only for ambiguous names or matches in an ancestor path. Exact physical paths stay distinct. Clearing search restores ordinary browsing. Back restores search and scroll; Parent, touch controls, copy gestures, and VCC preview callbacks remain available.

The same renderer serves VCC Quick Actions → Folder Navigator and the standalone Navigator. The previous version grouped similarly named folders and prioritized numbered locations, which obscured the familiar vault hierarchy. This version removes that grouping from ordinary browsing and displays search names directly.

Validation: build/typecheck and seven automated tests pass, including live roots with recursive file contents on/off, direct children, exact paths, clipboard modifiers, search, and navigation history. Native desktop/mobile-size checks and release details are recorded in the vault handoff. Physical mobile devices and native keyboards require a device check.

# FJG Note Navigator Toolbar

## Purpose

Build a mobile-friendly Obsidian toolbar for Franklin's folder-first vault workflow.

The plugin should make common navigation and path-sharing actions available directly from the current note, especially on iPhone where the file explorer is slower to use.

This project was cloned from `chrisgurney/obsidian-note-toolbar` and then customized. The upstream clone remote is named `upstream`; do not push Franklin-specific work back to that repository.

## Source And Install Paths

Source:

`/Users/franklingarrett/Codex/fjg-navigator-mobile-20261225/`

Installed plugin:

`/Users/franklingarrett/FJG Vault/.obsidian/plugins/fjg-note-navigator-toolbar/`

Vault planning note:

`/Users/franklingarrett/FJG Vault/Artifacts/Custom Toolbar/Toolbar Plugin Ideas.md`

## Current Build

Plugin id: `fjg-note-navigator-toolbar`

Plugin name: `FJG Note Navigator Toolbar`

Version: `0.1.42`

Folder Navigator follows the live folder tree. Search lists readable folder names before a separate Files/Notes section and keeps exact paths available. Search stays on-device and preserves folder scope, file visibility preferences, and modifier shortcuts.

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
