import {
	App,
	MarkdownView,
	Menu,
	Modal,
	Notice,
	Platform,
	Plugin,
	PluginSettingTab,
	Setting,
	TAbstractFile,
	TFile,
	TFolder,
	normalizePath,
	setIcon,
} from "obsidian";
import { rankNavigatorResults, groupNavigatorFolders, navigatorWords } from "./navigator-relevance";

type ToolbarButtonId =
	| "folderNavigator"
	| "copyPageText"
	| "copyLocation"
	| "revealFile"
	| "recentNotes"
	| "bookmarks"
	| "openFolder"
	| "projectFolders";

type SortOrder = "file-name-asc" | "created-desc" | "file-size-desc" | "updated-desc";

type CopyAction =
	| "vault-note"
	| "vault-folder"
	| "system-note"
	| "system-folder"
	| "obsidian-uri"
	| "wiki-link"
	| "markdown-file-link";

interface Shortcut {
	label: string;
	path: string;
}

interface RecentNote {
	path: string;
	openedAt: number;
}

interface ButtonVisibility {
	folderNavigator: boolean;
	copyPageText: boolean;
	copyLocation: boolean;
	revealFile: boolean;
	recentNotes: boolean;
	bookmarks: boolean;
	openFolder: boolean;
	projectFolders: boolean;
}

interface FjgNoteToolbarSettings {
	enabled: boolean;
	buttons: ButtonVisibility;
	customFolderShortcuts: Shortcut[];
	customNoteShortcuts: Shortcut[];
	projectFolderShortcuts: Shortcut[];
	showNotesInPopups: boolean;
	showFoldersInPopups: boolean;
	sortOrder: SortOrder;
	sortDefaultMigrated: boolean;
	includeSubfolderContents: boolean;
	maxRecentNotes: number;
	recentNotes: RecentNote[];
}

interface AdapterWithFullPath {
	getFullPath(path: string): string;
}

interface ElectronShell {
	openPath(path: string): Promise<string>;
}

interface ElectronModule {
	shell?: ElectronShell;
}

interface ObsidianCommandRegistry {
	commands: Record<string, unknown>;
	executeCommandById(id: string): unknown;
}

interface AppWithCommands extends App {
	commands: ObsidianCommandRegistry;
}

interface OsModule {
	homedir?: () => string;
}

declare global {
	interface Window {
		require?: (module: string) => unknown;
	}
}

const PLUGIN_CLASS = "fjg-note-toolbar";
const REVEAL_FILE_COMMAND_ID = "file-explorer:reveal-active-file";
const COPY_PAGE_TEXT_COMMAND_ID = "fjg-file-focus:copy-current-note-to-clipboard";

const ROOT_NAVIGATOR_FOLDERS = [
	"00 Inbox",
	"00 One Drive",
	"01 Daily Notes",
	"02 Programs",
	"03 Areas",
	"04 Resources",
	"05 People",
	"06 Project Files",
	"08 Tasks",
	"09 Thoughts",
	"AI Team",
	"Artifacts",
];

const NAVIGATOR_IGNORED_FOLDER_NAMES = new Set([".git", ".trash", "node_modules"]);

const OLD_DEFAULT_PROJECT_FOLDER_SHORTCUTS: Shortcut[] = [
	{ label: "AI Team", path: "AI Team" },
	{ label: "Prompt Library", path: "Prompt Library" },
	{ label: "Agent Dashboard", path: "Artifacts/Agent Mission Control" },
	{ label: "Codex Projects", path: "~/Codex" },
];

const PREVIOUS_DEFAULT_PROJECT_FOLDER_SHORTCUTS: Shortcut[] = [
	{ label: "AI Team", path: "AI Team" },
	{ label: "Formatted_Notes", path: "AI Team/Formatted_Notes" },
	{ label: "Mira Emails", path: "AI Team/Mira Emails" },
	{ label: "owner_inbox", path: "AI Team/owner_inbox" },
	{ label: "Team_Inbox", path: "AI Team/Team_Inbox" },
];

const DEFAULT_PROJECT_FOLDER_SHORTCUTS: Shortcut[] = [
	...PREVIOUS_DEFAULT_PROJECT_FOLDER_SHORTCUTS,
	{ label: "Email Drafts", path: "AI Team/Team_Inbox/Email Drafts" },
];

const DEFAULT_SETTINGS: FjgNoteToolbarSettings = {
	enabled: true,
	buttons: {
		folderNavigator: true,
		copyPageText: true,
		copyLocation: true,
		revealFile: true,
		recentNotes: true,
		bookmarks: true,
		openFolder: true,
		projectFolders: true,
	},
	customFolderShortcuts: [],
	customNoteShortcuts: [],
	projectFolderShortcuts: DEFAULT_PROJECT_FOLDER_SHORTCUTS,
	showNotesInPopups: true,
	showFoldersInPopups: true,
	sortOrder: "updated-desc",
	sortDefaultMigrated: true,
	includeSubfolderContents: false,
	maxRecentNotes: 40,
	recentNotes: [],
};

const BUTTONS: Array<{ id: ToolbarButtonId; label: string; icon: string; desktopOnly?: boolean }> = [
	{ id: "recentNotes", label: "Recent Notes", icon: "history" },
	{ id: "folderNavigator", label: "Folder Navigator", icon: "folder-search" },
	{ id: "copyPageText", label: "Copy Page Text", icon: "clipboard-copy" },
	{ id: "copyLocation", label: "Copy Location", icon: "copy" },
	{ id: "revealFile", label: "Reveal File", icon: "file-search" },
	{ id: "bookmarks", label: "Bookmarks", icon: "bookmark" },
	{ id: "openFolder", label: "Open Folder", icon: "folder-open", desktopOnly: true },
	{ id: "projectFolders", label: "AI / Project Folders", icon: "folder-tree" },
];

export default class FjgNoteToolbarPlugin extends Plugin {
	settings: FjgNoteToolbarSettings = DEFAULT_SETTINGS;
	private renderTimer: number | null = null;

	async onload(): Promise<void> {
		await this.loadSettings();

		this.addSettingTab(new FjgNoteToolbarSettingTab(this.app, this));
		this.addRibbonIcon("history", "Open recent notes", () => new RecentNotesModal(this.app, this).open());
		this.addRibbonIcon("folder-search", "Open folder navigator", () => this.openFolderNavigator());
		this.addRibbonIcon("copy", "Open copy location menu", (event) => this.showCopyMenu(event));
		this.addRibbonIcon("file-search", "Reveal file in navigation", () => this.revealActiveFileInNavigation());
		this.addRibbonIcon("bookmark", "Open bookmarks", () => new BookmarksModal(this.app, this).open());
		this.addRibbonIcon("folder-open", "Open folder menu", (event) => this.showOpenFolderMenu(event));
		this.addRibbonIcon("folder-tree", "Open AI / project folders menu", (event) => this.showProjectFoldersMenu(event));

		this.addCommand({
			id: "open-folder-navigator",
			name: "Open folder navigator",
			hotkeys: [{ modifiers: ["Mod", "Shift"], key: "J" }],
			callback: () => this.openFolderNavigator(),
		});
		this.addCommand({
			id: "add-files-to-current-folder",
			name: "Add files to current folder",
			callback: () => this.chooseFileForFolder(this.getActiveFolder() ?? this.app.vault.getRoot()),
		});
		this.addCommand({
			id: "open-recent-notes",
			name: "Open recent notes",
			callback: () => new RecentNotesModal(this.app, this).open(),
		});
		this.addCommand({
			id: "open-bookmarks",
			name: "Open bookmarks and shortcuts",
			callback: () => new BookmarksModal(this.app, this).open(),
		});
		this.addCommand({
			id: "copy-current-note-path",
			name: "Copy current note vault path",
			callback: () => void this.copyCurrentLocation("vault-note"),
		});
		this.addCommand({
			id: "reveal-active-file-in-navigation",
			name: "Reveal active file in navigation",
			callback: () => this.revealActiveFileInNavigation(),
		});

		this.registerEvent(
			this.app.workspace.on("file-open", (file) => {
				this.recordRecentFile(file);
				this.scheduleToolbarRender();
			}),
		);
		this.registerEvent(this.app.workspace.on("active-leaf-change", () => this.scheduleToolbarRender()));
		this.registerEvent(this.app.workspace.on("layout-change", () => this.scheduleToolbarRender()));
		this.registerEvent(this.app.vault.on("rename", () => this.scheduleToolbarRender()));
		this.registerEvent(this.app.vault.on("delete", () => this.scheduleToolbarRender()));

		this.app.workspace.onLayoutReady(() => {
			this.recordRecentFile(this.app.workspace.getActiveFile());
			this.renderToolbars();
		});
	}

	onunload(): void {
		this.removeToolbars();
	}

	async loadSettings(): Promise<void> {
		const loaded = (await this.loadData()) as Partial<FjgNoteToolbarSettings> | null;
		const loadedProjectShortcuts = loaded?.projectFolderShortcuts;
		const shouldMigrateProjectShortcuts =
			shortcutsMatch(loadedProjectShortcuts, OLD_DEFAULT_PROJECT_FOLDER_SHORTCUTS) ||
			shortcutsMatch(loadedProjectShortcuts, PREVIOUS_DEFAULT_PROJECT_FOLDER_SHORTCUTS);
		const projectFolderShortcuts = shouldMigrateProjectShortcuts
			? DEFAULT_PROJECT_FOLDER_SHORTCUTS
			: loadedProjectShortcuts ?? DEFAULT_PROJECT_FOLDER_SHORTCUTS;
		const shouldMigrateSortOrder = loaded?.sortDefaultMigrated !== true && shouldUseUpdatedSortDefault(loaded?.sortOrder);
		const sortOrder = shouldMigrateSortOrder ? DEFAULT_SETTINGS.sortOrder : normalizeSortOrder(loaded?.sortOrder);
		this.settings = {
			...DEFAULT_SETTINGS,
			...loaded,
			buttons: {
				...DEFAULT_SETTINGS.buttons,
				...loaded?.buttons,
			},
			customFolderShortcuts: loaded?.customFolderShortcuts ?? DEFAULT_SETTINGS.customFolderShortcuts,
			customNoteShortcuts: loaded?.customNoteShortcuts ?? DEFAULT_SETTINGS.customNoteShortcuts,
			projectFolderShortcuts,
			sortOrder,
			sortDefaultMigrated: true,
			maxRecentNotes: loaded?.maxRecentNotes && Number.isFinite(loaded.maxRecentNotes)
				? Math.max(1, loaded.maxRecentNotes)
				: DEFAULT_SETTINGS.maxRecentNotes,
			recentNotes: loaded?.recentNotes ?? DEFAULT_SETTINGS.recentNotes,
		};
		if (shouldMigrateProjectShortcuts || shouldMigrateSortOrder) await this.saveData(this.settings);
	}

	async saveSettings(): Promise<void> {
		await this.saveData(this.settings);
		this.scheduleToolbarRender();
	}

	openFolderNavigator(folderPath?: string): void {
		const folder = folderPath !== undefined ? this.getFolder(folderPath) : this.app.vault.getRoot();
		if (!folder) {
			new Notice("Choose a valid folder shortcut.");
			return;
		}
		new FolderNavigatorModal(this.app, this, folder).open();
	}

	/** Open the real Navigator at an exact, live folder and allow the caller to own file picks. */
	openFolderNavigatorAtPath(folderPath: string, onOpenFile: (filePath: string) => void | Promise<void>): boolean {
		const folder = folderPath === "/" || folderPath === "" ? this.app.vault.getRoot() : this.app.vault.getAbstractFileByPath(folderPath);
		if (!(folder instanceof TFolder)) return false;
		new FolderNavigatorModal(this.app, this, folder, null, { onOpenFile, suppressReveal: true }).open();
		return true;
	}

	/** Open the real Navigator at the exact result's parent, not the active editor. */
	openFolderNavigatorForFile(filePath: string, onOpenFile?: (filePath: string) => void | Promise<void>): boolean {
		const file = this.app.vault.getAbstractFileByPath(filePath);
		if (!(file instanceof TFile) || !file.parent) return false;
		const folder = file.parent;
		if ((folder.isRoot() ? this.app.vault.getRoot() : this.app.vault.getAbstractFileByPath(folder.path)) !== folder) return false;
		new FolderNavigatorModal(this.app, this, folder, null, { onOpenFile }).open();
		return true;
	}

	openFolderShortcut(shortcut: Shortcut): void {
		const normalized = this.normalizeShortcutPath(shortcut.path);
		const folder = this.getFolder(normalized);
		if (folder) {
			new FolderNavigatorModal(this.app, this, folder).open();
			return;
		}
		if (this.isLikelySystemPath(shortcut.path)) {
			void this.openSystemPath(shortcut.path, shortcut.label);
			return;
		}
		new Notice(`Folder not found: ${shortcut.path}`);
	}

	openNoteShortcut(shortcut: Shortcut): void {
		const file = this.getFile(this.normalizeShortcutPath(shortcut.path));
		if (!file) {
			new Notice(`Note not found: ${shortcut.path}`);
			return;
		}
		void this.openFile(file);
	}

	showCopyMenu(event: MouseEvent): void {
		const file = this.getActiveMarkdownFile();
		if (!file) {
			new Notice("Open a note first.");
			return;
		}

		const menu = new Menu();
		this.addCopyMenuItem(menu, "Copy vault-relative note path", "vault-note");
		this.addCopyMenuItem(menu, "Copy vault-relative folder path", "vault-folder");
		this.addCopyMenuItem(menu, "Copy system/full note path", "system-note");
		this.addCopyMenuItem(menu, "Copy system/full folder path", "system-folder");
		this.addCopyMenuItem(menu, "Copy Obsidian URI link", "obsidian-uri");
		this.addCopyMenuItem(menu, "Copy Markdown wiki link", "wiki-link");
		this.addCopyMenuItem(menu, "Copy Markdown file link", "markdown-file-link");
		menu.showAtMouseEvent(event);
	}

	revealActiveFileInNavigation(): void {
		const file = this.getActiveMarkdownFile();
		if (!file) {
			new Notice("Open a note first.");
			return;
		}
		const commandApp = this.app as AppWithCommands;
		if (!(REVEAL_FILE_COMMAND_ID in commandApp.commands.commands)) {
			new Notice("Reveal file in navigation is not available.");
			return;
		}
		void commandApp.commands.executeCommandById(REVEAL_FILE_COMMAND_ID);
	}

	/** Reveal this result in Obsidian's Files sidebar without activating its note. */
	async revealNavigatorEntry(entry: TFile | TFolder): Promise<boolean> {
		const present = () => this.app.vault.getAbstractFileByPath(entry.path) === entry;
		if (!present()) {
			new Notice("This file or folder no longer exists. Refresh the Folder Navigator and try again.");
			return false;
		}
		try {
			const internal = (this.app as App & { internalPlugins?: { getEnabledPluginById(id: string): unknown } }).internalPlugins;
			const explorer = internal?.getEnabledPluginById("file-explorer") as {
				revealInFolder?: (target: TFile | TFolder) => void | Promise<void>
			} | undefined;
			if (typeof explorer?.revealInFolder !== "function") {
				new Notice("Enable Obsidian’s Files core plugin to use Show in Files.");
				return false;
			}
			const workspace = this.app.workspace;
			let leaf = workspace.getLeavesOfType("file-explorer")[0];
			if (!leaf) {
				const newLeaf = workspace.getLeftLeaf(true);
				if (!newLeaf) throw new Error("No Files sidebar");
				await newLeaf.setViewState({ type: "file-explorer", active: false });
				leaf = newLeaf;
			}
			await workspace.revealLeaf(leaf);
			if (!present()) throw new Error("Item moved");
			await explorer.revealInFolder(entry);
			return true;
		} catch {
			new Notice("Could not reveal this item in Obsidian’s Files sidebar.");
			return false;
		}
	}

	copyPageText(): void {
		const commandApp = this.app as AppWithCommands;
		if (!(COPY_PAGE_TEXT_COMMAND_ID in commandApp.commands.commands)) {
			new Notice("Copy page text is not available because the required plugin is disabled.");
			return;
		}
		void commandApp.commands.executeCommandById(COPY_PAGE_TEXT_COMMAND_ID);
	}

	showOpenFolderMenu(event: MouseEvent): void {
		if (Platform.isMobile) {
			new Notice("Opening folders in finder/file explorer is only available on desktop.");
			return;
		}

		const menu = new Menu();
		const activeFolder = this.getActiveFolder();
		if (activeFolder) {
			menu.addItem((item) =>
				item
					.setTitle("Open current note folder in finder/file explorer")
					.setIcon("folder-open")
					.onClick(() => void this.openVaultPathInSystem(activeFolder.path, "Current note folder")),
			);
		}
		menu.addItem((item) =>
			item
				.setTitle("Open vault root folder in finder/file explorer")
				.setIcon("archive")
				.onClick(() => void this.openVaultPathInSystem("", "Vault root folder")),
		);

		if (this.settings.customFolderShortcuts.length > 0) {
			menu.addSeparator();
			this.settings.customFolderShortcuts.forEach((shortcut) => {
				menu.addItem((item) =>
					item
						.setTitle(`Open ${shortcut.label}`)
						.setIcon("folder")
						.onClick(() => void this.openShortcutInSystem(shortcut)),
				);
			});
		}
		if (this.settings.projectFolderShortcuts.length > 0) {
			menu.addSeparator();
			this.settings.projectFolderShortcuts.forEach((shortcut) => {
				menu.addItem((item) =>
					item
						.setTitle(`Open ${shortcut.label}`)
						.setIcon("folder-tree")
						.onClick(() => void this.openShortcutInSystem(shortcut)),
				);
			});
		}
		menu.showAtMouseEvent(event);
	}

	showProjectFoldersMenu(event: MouseEvent): void {
		const menu = new Menu();
		const shortcuts = this.sortShortcuts(this.settings.projectFolderShortcuts);
		if (shortcuts.length === 0) {
			menu.addItem((item) => item.setTitle("No AI / project folders configured").setDisabled(true));
		}
		shortcuts.forEach((shortcut) => {
			menu.addItem((item) =>
				item
					.setTitle(`Open ${shortcut.label}`)
					.setIcon("folder")
					.onClick(() => this.openFolderShortcut(shortcut)),
			);
		});
		menu.showAtMouseEvent(event);
	}

	chooseFileForFolder(folder: TFolder): void {
		new FJGUploadModal(this.app, this, folder).open();
	}

	async importFileIntoFolder(folder: TFolder, file: File): Promise<string | null> {
		try {
			const isRoot = folder.path === "/" || folder.path === "";
			if ((isRoot ? this.app.vault.getRoot() : this.getFolder(folder.path)) !== folder) {
				throw new Error("The destination folder no longer exists. Reopen the navigator.");
			}
			const name = file.name.split("/").join("_").split(String.fromCharCode(92)).join("_");
			if (!name || name === "." || name === "..") throw new Error("The selected file has no usable name.");
			const dot = name.lastIndexOf(".");
			const stem = dot > 0 ? name.slice(0, dot) : name;
			const ext = dot > 0 ? name.slice(dot) : "";
			const prefix = isRoot ? "" : folder.path + "/";
			const bytes = await file.arrayBuffer();
			for (let n = 1; n <= 1000; n++) {
				const path = prefix + (n === 1 ? name : `${stem} ${n}${ext}`);
				if (this.app.vault.getAbstractFileByPath(path)) continue;
				try {
					await this.app.vault.createBinary(path, bytes);
					new Notice(`Added ${path}.`);
					return path;
				} catch (error) {
					if (!this.app.vault.getAbstractFileByPath(path)) throw error;
				}
			}
			throw new Error("Too many files with the same name.");
		} catch (error) {
			new Notice(`Could not attach file: ${error instanceof Error ? error.message : String(error)}`);
			return null;
		}
	}

	async copyVaultFolderPath(folder: TFolder): Promise<void> {
		try {
			await navigator.clipboard.writeText(folder.path === "/" ? "" : folder.path);
			new Notice("Copied vault folder path.");
		} catch {
			new Notice("Could not copy folder path.");
		}
	}

	async copySystemFolderPath(folder: TFolder): Promise<void> {
		return this.copySystemEntryPath(folder);
	}

	async copySystemEntryPath(entry: TFile | TFolder): Promise<void> {
		const kind = entry instanceof TFolder ? "folder" : "file";
		const root = kind === "folder" && (entry.path === "/" || entry.path === "");
		if ((root ? this.app.vault.getRoot() : this.app.vault.getAbstractFileByPath(entry.path)) !== entry) {
			new Notice(`That ${kind} is no longer available.`);
			return;
		}
		let path: string | null = null;
		try { path = this.getFullPath(root ? "" : entry.path); } catch { /* Unavailable adapter path. */ }
		if (!path || !/^(?:\/|[A-Za-z]:[\\/]|\\\\)/.test(path)) {
			new Notice("Full system paths are not available here. Nothing copied.");
			return;
		}
		try {
			await navigator.clipboard.writeText(path);
			new Notice(`Copied full ${kind} path.`);
		} catch {
			new Notice(`Could not copy ${kind} path.`);
		}
	}

	async copyCurrentLocation(kind: CopyAction): Promise<void> {
		const file = this.getActiveMarkdownFile();
		if (!file) {
			new Notice("Open a note first.");
			return;
		}

		const folderPath = this.fileFolderPath(file);
		const text = this.getCopyText(kind, file, folderPath);
		if (!text) return;

		await navigator.clipboard.writeText(text);
		new Notice("Copied location.");
	}

	async openVaultPathInSystem(vaultPath: string, label: string): Promise<void> {
		if (Platform.isMobile) {
			new Notice("Opening system folders is only available on desktop.");
			return;
		}

		const fullPath = this.getFullPath(vaultPath);
		if (!fullPath) {
			new Notice("Full system paths are not available in this Obsidian environment.");
			return;
		}
		await this.openSystemPath(fullPath, label);
	}

	async openShortcutInSystem(shortcut: Shortcut): Promise<void> {
		if (this.isLikelySystemPath(shortcut.path)) {
			await this.openSystemPath(shortcut.path, shortcut.label);
			return;
		}
		await this.openVaultPathInSystem(this.normalizeShortcutPath(shortcut.path), shortcut.label);
	}

	async openSystemPath(systemPath: string, label: string): Promise<void> {
		if (Platform.isMobile) {
			new Notice("Opening system folders is only available on desktop.");
			return;
		}

		const shell = this.getElectronShell();
		if (!shell) {
			new Notice("Finder/file explorer access is not available in this Obsidian environment.");
			return;
		}

		const resolvedPath = this.resolveSystemPath(systemPath);
		if (!resolvedPath) {
			new Notice(`Could not resolve ${label}.`);
			return;
		}

		const result = await shell.openPath(resolvedPath);
		if (result) {
			new Notice(`Could not open ${label}: ${result}`);
			return;
		}
		new Notice(`Opened ${label}.`);
	}

	recordRecentFile(file: TFile | null): void {
		if (!file || file.extension !== "md") return;

		const recentNotes = this.settings.recentNotes.filter((recent) => recent.path !== file.path);
		recentNotes.unshift({ path: file.path, openedAt: Date.now() });
		this.settings.recentNotes = recentNotes.slice(0, this.settings.maxRecentNotes);
		void this.saveData(this.settings);
	}

	async openFile(file: TFile): Promise<void> {
		await this.app.workspace.getLeaf(false).openFile(file);
	}

	getActiveMarkdownFile(): TFile | null {
		const file = this.app.workspace.getActiveFile();
		return file?.extension === "md" ? file : null;
	}

	getActiveFolder(): TFolder | null {
		const file = this.getActiveMarkdownFile();
		return file?.parent ?? null;
	}

	getFolder(path: string): TFolder | null {
		const folder = this.app.vault.getAbstractFileByPath(this.normalizeShortcutPath(path));
		return folder instanceof TFolder ? folder : null;
	}

	getFile(path: string): TFile | null {
		const normalized = this.normalizeShortcutPath(path);
		const file = this.app.vault.getAbstractFileByPath(normalized);
		if (file instanceof TFile) return file;
		if (!normalized.endsWith(".md")) {
			const markdownFile = this.app.vault.getAbstractFileByPath(`${normalized}.md`);
			return markdownFile instanceof TFile ? markdownFile : null;
		}
		return null;
	}

	normalizeShortcutPath(path: string): string {
		const trimmed = path.trim();
		if (trimmed === "/" || trimmed === "") return "";
		return normalizePath(trimmed.replace(/^\/+/, ""));
	}

	isLikelySystemPath(path: string): boolean {
		return path.startsWith("/") || path.startsWith("~/") || path === "~" || /^[A-Za-z]:[\\/]/.test(path);
	}

	fileFolderPath(file: TFile): string {
		return file.parent?.path === "/" ? "" : file.parent?.path ?? "";
	}

	sortFiles(files: TFile[]): TFile[] {
		return [...files].sort((a, b) => {
			switch (this.settings.sortOrder) {
				case "updated-desc":
					return b.stat.mtime - a.stat.mtime || a.basename.localeCompare(b.basename);
				case "created-desc":
					return b.stat.ctime - a.stat.ctime || a.basename.localeCompare(b.basename);
				case "file-size-desc":
					return b.stat.size - a.stat.size || a.basename.localeCompare(b.basename);
				case "file-name-asc":
				default:
					return a.basename.localeCompare(b.basename);
			}
		});
	}

	sortFilesByRecentView(files: TFile[]): TFile[] {
		const openedAtByPath = new Map(this.settings.recentNotes.map((recent) => [recent.path, recent.openedAt]));
		return [...files].sort((a, b) => {
			const aOpenedAt = openedAtByPath.get(a.path) ?? 0;
			const bOpenedAt = openedAtByPath.get(b.path) ?? 0;
			return bOpenedAt - aOpenedAt || b.stat.mtime - a.stat.mtime || a.basename.localeCompare(b.basename);
		});
	}

	sortFolders(folders: TFolder[]): TFolder[] {
		return [...folders].sort((a, b) => a.name.localeCompare(b.name));
	}

	sortShortcuts(shortcuts: Shortcut[]): Shortcut[] {
		return [...shortcuts].sort((a, b) => this.compareShortcut(a, b));
	}

	isIgnoredNavigatorFolder(folder: TFolder): boolean {
		return folder.path === this.app.vault.configDir || NAVIGATOR_IGNORED_FOLDER_NAMES.has(folder.name);
	}

	private compareShortcut(a: Shortcut, b: Shortcut): number {
		const aTarget = this.app.vault.getAbstractFileByPath(this.normalizeShortcutPath(a.path));
		const bTarget = this.app.vault.getAbstractFileByPath(this.normalizeShortcutPath(b.path));
		const aName = (a.label || a.path).localeCompare(b.label || b.path);
		switch (this.settings.sortOrder) {
			case "updated-desc":
				return this.getStatValue(bTarget, "mtime") - this.getStatValue(aTarget, "mtime") || aName;
			case "created-desc":
				return this.getStatValue(bTarget, "ctime") - this.getStatValue(aTarget, "ctime") || aName;
			case "file-size-desc":
				return this.getStatValue(bTarget, "size") - this.getStatValue(aTarget, "size") || aName;
			case "file-name-asc":
			default:
				return aName;
		}
	}

	private getStatValue(file: TAbstractFile | null, key: "ctime" | "mtime" | "size"): number {
		if (!(file instanceof TFile)) return 0;
		switch (key) {
			case "ctime":
				return file.stat.ctime;
			case "mtime":
				return file.stat.mtime;
			case "size":
				return file.stat.size;
		}
	}

	collectFolderEntries(folder: TFolder): { notes: TFile[]; folders: TFolder[] } {
		const notes: TFile[] = [];
		const folders: TFolder[] = [];

		const visit = (current: TFolder, includeCurrentFolders: boolean): void => {
			current.children.forEach((child) => {
				if (child instanceof TFile && child.extension === "md") {
					notes.push(child);
				}
				if (child instanceof TFolder) {
					if (includeCurrentFolders) folders.push(child);
					if (this.settings.includeSubfolderContents) visit(child, true);
				}
			});
		};

		visit(folder, true);
		return {
			notes: this.sortFilesByRecentView(notes),
			folders: this.sortFolders(folders),
		};
	}

	searchFolders(folder: TFolder, query: string): TFolder[] {
		const normalizedQuery = query.trim().toLowerCase();
		if (normalizedQuery === "") return [];

		const folders: TFolder[] = [];
		const visit = (current: TFolder): void => {
			current.children.forEach((child) => {
				if (!(child instanceof TFolder) || this.isIgnoredNavigatorFolder(child)) return;
				if (matchesQuery(`${child.name} ${child.path}`, normalizedQuery)) folders.push(child);
				visit(child);
			});
		};

		visit(folder);
		return this.sortFolders(dedupeFolders(folders));
	}

	collectRecentFolderNotes(folder: TFolder): TFile[] {
		const notes: TFile[] = [];

		const visit = (current: TFolder): void => {
			current.children.forEach((child) => {
				if (child instanceof TFile && child.extension === "md") notes.push(child);
				if (child instanceof TFolder && !this.isIgnoredNavigatorFolder(child)) visit(child);
			});
		};

		visit(folder);
		return this.sortFilesByRecentView(notes);
	}

	collectLinkedNotes(file: TFile | null): TFile[] {
		if (!file) return [];
		const resolvedLinks: Record<string, number> = this.app.metadataCache.resolvedLinks[file.path] ?? {};
		const linkedFiles = Object.keys(resolvedLinks)
			.map((path) => this.app.vault.getAbstractFileByPath(path))
			.filter((linkedFile): linkedFile is TFile => linkedFile instanceof TFile && linkedFile.extension === "md");
		return this.sortFilesByRecentView(dedupeFiles(linkedFiles));
	}

	displayPath(file: TAbstractFile): string {
		return file.path === "/" || file.path === "" ? this.app.vault.getName() : file.path;
	}

	getFullPath(vaultPath: string): string | null {
		const adapter = this.app.vault.adapter as Partial<AdapterWithFullPath>;
		if (typeof adapter.getFullPath !== "function") return null;
		return adapter.getFullPath(vaultPath);
	}

	async readBookmarks(): Promise<Shortcut[]> {
		let raw = "";
		try {
			raw = await this.app.vault.adapter.read(`${this.app.vault.configDir}/bookmarks.json`);
		} catch {
			return [];
		}

		let parsed: unknown;
		try {
			parsed = JSON.parse(raw);
		} catch {
			return [];
		}
		const shortcuts: Shortcut[] = [];
		const seen = new Set<string>();

		const addPath = (label: string | undefined, path: string): void => {
			const normalized = this.normalizeShortcutPath(path);
			if (seen.has(normalized)) return;
			const target = this.app.vault.getAbstractFileByPath(normalized);
			if (!(target instanceof TFile) && !(target instanceof TFolder)) return;
			seen.add(normalized);
			shortcuts.push({ label: label?.trim() || target.name, path: normalized });
		};

		const walk = (value: unknown): void => {
			if (Array.isArray(value)) {
				value.forEach(walk);
				return;
			}
			if (!isRecord(value)) return;

			const path = typeof value.path === "string" ? value.path : null;
			const title = typeof value.title === "string" ? value.title : undefined;
			if (path) addPath(title, path);
			Object.values(value).forEach(walk);
		};

		walk(parsed);
		return this.sortShortcuts(shortcuts);
	}

	private addCopyMenuItem(menu: Menu, title: string, kind: CopyAction): void {
		menu.addItem((item) =>
			item
				.setTitle(title)
				.setIcon("copy")
				.onClick(() => void this.copyCurrentLocation(kind)),
		);
	}

	private getCopyText(kind: CopyAction, file: TFile, folderPath: string): string | null {
		switch (kind) {
			case "vault-note":
				return file.path;
			case "vault-folder":
				return folderPath;
			case "system-note":
				return this.noticeIfMissingFullPath(file.path);
			case "system-folder":
				return this.noticeIfMissingFullPath(folderPath);
			case "obsidian-uri":
				return `obsidian://open?vault=${encodeURIComponent(this.app.vault.getName())}&file=${encodeURIComponent(file.path)}`;
			case "wiki-link":
				return `[[${file.path.replace(/\.md$/i, "")}]]`;
			case "markdown-file-link":
				return `[${file.basename}](${encodeURI(file.path)})`;
		}
	}

	private noticeIfMissingFullPath(vaultPath: string): string | null {
		const fullPath = this.getFullPath(vaultPath);
		if (!fullPath) {
			new Notice("Full system paths are not available in this Obsidian environment.");
			return null;
		}
		return fullPath;
	}

	private getElectronShell(): ElectronShell | null {
		const requireFn = window.require;
		if (!requireFn) return null;
		const electron = requireFn("electron") as ElectronModule;
		return electron.shell ?? null;
	}

	private resolveSystemPath(systemPath: string): string | null {
		if (systemPath === "~" || systemPath.startsWith("~/")) {
			const home = this.getHomeDir();
			if (!home) return null;
			return systemPath === "~" ? home : `${home}${systemPath.slice(1)}`;
		}
		return systemPath;
	}

	private getHomeDir(): string | null {
		const requireFn = window.require;
		if (!requireFn) return null;
		const os = requireFn("os") as OsModule;
		return typeof os.homedir === "function" ? os.homedir() : null;
	}

	private scheduleToolbarRender(): void {
		if (this.renderTimer !== null) {
			window.clearTimeout(this.renderTimer);
		}
		this.renderTimer = window.setTimeout(() => {
			this.renderTimer = null;
			this.renderToolbars();
		}, 100);
	}

	private renderToolbars(): void {
		this.removeToolbars();
		if (!this.settings.enabled) return;
		const leaves = this.app.workspace.getLeavesOfType("markdown");
		leaves.forEach((leaf) => {
			if (leaf.view instanceof MarkdownView) {
				this.renderToolbarForView(leaf.view);
			}
		});
	}

	private renderToolbarForView(view: MarkdownView): void {
		const file = view.file;
		if (!file || file.extension !== "md") return;

		const container = this.getNoteFlowContainer(view);
		view.contentEl.querySelectorAll<HTMLElement>(`.${PLUGIN_CLASS}`).forEach((el) => el.remove());
		Array.from(container.children)
			.filter((el): el is HTMLElement => el.instanceOf(HTMLElement) && el.hasClass(PLUGIN_CLASS))
			.forEach((el) => el.remove());

		const toolbar = container.createDiv({ cls: PLUGIN_CLASS });
		toolbar.setAttr("data-plugin", "fjg-note-navigator-toolbar");
		this.moveToolbarIntoNoteFlow(container, toolbar);

		BUTTONS.forEach((button) => {
			if (!this.settings.buttons[button.id]) return;
			if (button.desktopOnly && Platform.isMobile) return;

			const buttonEl = toolbar.createEl("button", {
				cls: `${PLUGIN_CLASS}__button`,
				attr: {
					type: "button",
					"aria-label": button.label,
					title: button.label,
				},
			});
			const iconEl = buttonEl.createSpan({ cls: `${PLUGIN_CLASS}__icon` });
			setIcon(iconEl, button.icon);
			buttonEl.createSpan({ cls: `${PLUGIN_CLASS}__label`, text: button.label });
			buttonEl.addEventListener("click", (event) => this.handleToolbarButton(button.id, event));
		});
	}

	private getNoteFlowContainer(view: MarkdownView): HTMLElement {
		return view.contentEl.querySelector<HTMLElement>(".markdown-preview-view")
			?? view.contentEl.querySelector<HTMLElement>(".cm-contentContainer")
			?? view.contentEl;
	}

	private moveToolbarIntoNoteFlow(container: HTMLElement, toolbar: HTMLElement): void {
		const anchors = Array.from(
			container.querySelectorAll<HTMLElement>(".metadata-container, .metadata-properties, .inline-title"),
		).filter((el) => el.offsetParent !== null);
		const anchor = anchors.length > 0 ? anchors[anchors.length - 1] : undefined;
		if (!anchor) {
			container.prepend(toolbar);
			return;
		}
		anchor.insertAdjacentElement("afterend", toolbar);
	}

	private removeToolbars(): void {
		window.activeDocument?.querySelectorAll<HTMLElement>(`.${PLUGIN_CLASS}`).forEach((el) => {
			el.remove();
		});
	}

	private handleToolbarButton(buttonId: ToolbarButtonId, event: MouseEvent): void {
		switch (buttonId) {
			case "folderNavigator":
				this.openFolderNavigator();
				break;
			case "copyLocation":
				this.showCopyMenu(event);
				break;
			case "copyPageText":
				this.copyPageText();
				break;
			case "revealFile":
				this.revealActiveFileInNavigation();
				break;
			case "recentNotes":
				new RecentNotesModal(this.app, this).open();
				break;
			case "bookmarks":
				new BookmarksModal(this.app, this).open();
				break;
			case "openFolder":
				this.showOpenFolderMenu(event);
				break;
			case "projectFolders":
				this.showProjectFoldersMenu(event);
				break;
		}
	}
}

interface NavigatorSnapshot {
    folder: TFolder;
    notes: TFile[];
    folders: TFolder[];
    searchFolders: TFolder[];
    recursiveNotes: TFile[];
}

interface NavigatorResult {
    path: string;
    title: string;
    isFolder: boolean;
    entry: TFile | TFolder;
    locationOnly?: boolean;
}

class FolderNavigatorModal extends Modal {
    private query = '';
    private readonly expandedLocations = new Set<string>();
    private readonly folderHistory: { folder: TFolder; query: string; scroll: number; expanded: string[] }[] = [];
    private readonly expandedRootFolderPaths = new Set<string>();
    private readonly cache = new Map<string, NavigatorSnapshot>();
    private readonly unsubscribe: (() => void)[] = [];
    private renderTimer: number | null = null;
    private rowFrame: number | null = null;
    private rowTasks: { el: HTMLElement; entries: NavigatorResult[]; offset: number }[] = [];
    private closed = false;
    private linkedNotes: TFile[] | null = null;
    private cacheSettings?: string;
    private header!: HTMLElement;
    private searchInput!: HTMLInputElement;
    private parentButton!: HTMLButtonElement;
    private results!: HTMLElement;

    constructor(app: App, private readonly plugin: FjgNoteToolbarPlugin, private folder: TFolder,
        private readonly sourceFile = plugin.getActiveMarkdownFile(),
        private readonly fileResultMode?: { onOpenFile?: (filePath: string) => void | Promise<void>; suppressReveal?: boolean }) {
        super(app);
    }

    private get frameWindow(): Window {
        return this.contentEl.ownerDocument?.defaultView ?? window;
    }

    onOpen() {
        const invalidate = () => {
            this.cache.clear();
            this.linkedNotes = null;
            this.scheduleRender();
        };
        const { vault, metadataCache, workspace } = this.app;
        const refs = [
            [vault, vault.on('create', invalidate)], [vault, vault.on('delete', invalidate)],
            [vault, vault.on('rename', invalidate)], [vault, vault.on('modify', invalidate)],
            [metadataCache, metadataCache.on('resolved', invalidate)], [metadataCache, metadataCache.on('changed', invalidate)],
            [workspace, workspace.on('file-open', invalidate)],
        ] as const;
        for (const [emitter, ref] of refs) this.unsubscribe.push(() => emitter.offref(ref));
        this.modalEl?.addClass('fjg-navigator-shell');
        const viewport = this.frameWindow.visualViewport;
        const fit = () => {
            if (!viewport || !this.modalEl) return;
            this.modalEl.style.setProperty('--fjg-viewport-height', `${viewport.height}px`);
            this.modalEl.style.setProperty('--fjg-viewport-top', `${viewport.offsetTop}px`);
        };
        fit();
        viewport?.addEventListener('resize', fit);
        viewport?.addEventListener('scroll', fit);
        this.unsubscribe.push(() => { viewport?.removeEventListener('resize', fit); viewport?.removeEventListener('scroll', fit); });
        this.mount();
        this.render();
        // Focus only when opening/navigating, never on each input update.
        this.focusSearch();
    }

    onClose() {
        this.closed = true;
        if (this.renderTimer !== null) this.frameWindow.clearTimeout(this.renderTimer);
        this.cancelRows();
        for (const off of this.unsubscribe.splice(0)) off();
        this.cache.clear();
    }

    mount() {
        const el = this.contentEl;
        el.empty();
        el.addClass('fjg-note-toolbar-modal', 'fjg-note-toolbar-modal--navigator');
        this.header = el.createDiv({ cls: 'fjg-note-toolbar-modal__header' });
        const controls = el.createDiv({ cls: 'fjg-note-toolbar-modal__controls' });
        this.searchInput = controls.createEl('input', {
            cls: 'fjg-note-toolbar-modal__search',
            attr: { type: 'search', placeholder: this.fileResultMode ? 'Search files and folders...' : 'Search notes and folders...', value: this.query, 'aria-label': 'Search folders and files', enterkeyhint: 'search', autocapitalize: 'off', spellcheck: 'false' }
        });
        this.searchInput.addEventListener('input', event => {
            this.query = this.searchInput.value;
            if (!(event as InputEvent).isComposing) this.scheduleRender();
        });
        this.searchInput.addEventListener('compositionend', () => {
            this.query = this.searchInput.value;
            this.scheduleRender();
        });
        this.parentButton = controls.createEl('button', {
            cls: 'fjg-note-toolbar-modal__utility', text: 'Parent folder', attr: { type: 'button' }
        });
        this.parentButton.addEventListener('click', () => {
            if (this.folder.parent) this.navigateToFolder(this.folder.parent);
        });
        this.searchInput.addEventListener('keydown', event => {
            if (event.key === 'Enter') this.searchInput.blur();
        });
        this.results = el.createDiv({ cls: 'fjg-note-toolbar-modal__results' });
    }

    focusSearch() {
        if (this.closed || Platform.isMobile) return;
        this.searchInput.focus();
        // Search inputs do not support setSelectionRange in every browser.
        try { this.searchInput.setSelectionRange(this.query.length, this.query.length); } catch {}
    }

    scheduleRender() {
        if (this.closed) return;
        this.cancelRows();
        if (this.renderTimer !== null) return;
        this.renderTimer = this.frameWindow.setTimeout(() => {
            this.renderTimer = null;
            this.render();
        }, 16);
    }

    ensureCacheSettings() {
        const key = JSON.stringify([
            this.plugin.settings.includeSubfolderContents,
            this.plugin.settings.sortOrder,
            this.plugin.settings.recentNotes
        ]);
        if (key !== this.cacheSettings) {
            this.cacheSettings = key;
            this.cache.clear();
            this.linkedNotes = null;
        }
    }

    getSnapshot(folder: TFolder): NavigatorSnapshot {
        const cached = this.cache.get(folder.path);
        if (cached?.folder === folder) return cached;
        const notes: TFile[] = [], folders: TFolder[] = [], searchFolders: TFolder[] = [], recursiveNotes: TFile[] = [];
        const include = this.plugin.settings.includeSubfolderContents;
        // One walk maintains the original distinct browsing/search exclusions.
        const walk = (parent: TFolder, depth: number, visible: boolean) => {
            for (const entry of parent.children) {
                if (entry instanceof TFile && (this.fileResultMode || entry.extension === 'md')) {
                    if (depth === 0 || include) notes.push(entry);
                    if (visible) recursiveNotes.push(entry);
                } else if (entry instanceof TFolder) {
                    if (depth === 0 || include) folders.push(entry);
                    const searchable = visible && !this.plugin.isIgnoredNavigatorFolder(entry);
                    if (searchable) searchFolders.push(entry);
                    walk(entry, depth + 1, searchable);
                }
            }
        };
        walk(folder, 0, true);
        let sortedNotes: TFile[] | undefined, sortedFolders: TFolder[] | undefined, sortedRecursiveNotes: TFile[] | undefined;
        const plugin = this.plugin;
        const snapshot = {
            folder,
            get notes() { return sortedNotes ||= plugin.sortFilesByRecentView(notes); },
            get folders() { return sortedFolders ||= plugin.sortFolders(folders); },
            searchFolders: this.plugin.sortFolders(dedupeFolders(searchFolders)),
            get recursiveNotes() { return sortedRecursiveNotes ||= plugin.sortFilesByRecentView(recursiveNotes); }
        };
        this.cache.set(folder.path, snapshot);
        return snapshot;
    }

    getLinkedNotes() {
        if (!this.linkedNotes) this.linkedNotes = this.plugin.collectLinkedNotes(this.sourceFile);
        return this.linkedNotes;
    }

    liveFolder(folder: TFolder) {
        return (folder.path === '/' || folder.path === '' ? this.app.vault.getRoot() :
            this.app.vault.getAbstractFileByPath(folder.path)) === folder;
    }

    isNoteInScope(file: TFile) {
        if (this.plugin.settings.includeSubfolderContents) {
            let parent: TFolder | null = file.parent;
            while (parent) {
                if (parent === this.folder) return true;
                parent = parent.parent;
            }
            return false;
        }
        return file.parent === this.folder;
    }

    render() {
        if (this.closed) return;
        if (!this.searchInput) this.mount();
        if (this.renderTimer !== null) this.frameWindow.clearTimeout(this.renderTimer);
        this.renderTimer = null;
        this.cancelRows();
        this.ensureCacheSettings();
        this.header.empty();
        this.renderBackButton(this.header);
        const heading = this.header.createDiv({ cls: 'fjg-note-toolbar-modal__navigator-heading' });
        heading.createEl('h2', { text: 'Folder navigator' });
        const path = this.plugin.displayPath(this.folder);
        heading.createEl('p', { text: path, attr: { title: path } });
        const close = this.header.createEl('button', { cls: 'fjg-note-toolbar-modal__close', text: 'Close', attr: { type: 'button', 'aria-label': 'Close folder navigator' } });
        close.addEventListener('click', () => this.close());
        this.parentButton.hidden = !this.folder.parent;
        this.results.empty();
        if (!this.liveFolder(this.folder)) {
            this.cache.clear();
            this.results.createDiv({ cls: 'fjg-note-toolbar-modal__empty', text: 'This folder no longer exists. Use Back to choose another folder.' });
            return;
        }
        if (this.query.trim()) {
            this.renderSearchResults();
        } else {
            const rootSections = !this.fileResultMode && this.isRootFolder() && this.renderRootFolderSections(this.results);
            const showFolders = this.fileResultMode || this.plugin.settings.showFoldersInPopups;
            const showFiles = this.fileResultMode || this.plugin.settings.showNotesInPopups;
            let notes: TFile[] = [], folders: TFolder[] = [];
            if (!rootSections) {
                ({ notes, folders } = this.getSnapshot(this.folder));
                if (showFolders) this.renderFolderSection(this.results, folders);
                if (showFiles) this.renderNoteSection(this.results, this.fileResultMode ? 'Files' : 'Notes', notes);
            }
            const linked = this.fileResultMode ? [] : this.getLinkedNotes().filter(file => !this.isNoteInScope(file));
            if (showFiles) this.renderNoteSection(this.results, 'Linked notes', linked);
            if (!rootSections && (!showFolders || !folders.length) &&
                (!showFiles || (!notes.length && !linked.length))) this.renderNoMatches();
        }
        this.flushRows();
    }

    private renderNoMatches(): void {
        this.results.createDiv({ cls: 'fjg-note-toolbar-modal__empty', text: this.fileResultMode ? 'No matching files or folders.' : 'No matching notes or folders.' });
    }

    private getRootFolders(): TFolder[] {
        return ROOT_NAVIGATOR_FOLDERS.map(path => this.plugin.getFolder(path))
            .filter((folder): folder is TFolder => folder instanceof TFolder);
    }

    private toResult(entry: TFile | TFolder): NavigatorResult {
        const isFolder = entry instanceof TFolder;
        return { path: entry.path, entry, isFolder, title: isFolder || (this.fileResultMode && entry.extension !== 'md') ? entry.name : entry.basename };
    }

    private renderSearchResults(): void {
        const showFoldersInPopups = this.fileResultMode || this.plugin.settings.showFoldersInPopups;
        const showNotesInPopups = this.fileResultMode || this.plugin.settings.showNotesInPopups;
        const roots = this.isRootFolder() && !this.fileResultMode ? this.getRootFolders() : [];
        const candidates: NavigatorResult[] = [];
        if (roots.length) {
            for (const root of roots) {
                const snapshot = this.getSnapshot(root);
                if (showFoldersInPopups) {
                    candidates.push(this.toResult(root));
                    for (const folder of snapshot.searchFolders) candidates.push(this.toResult(folder));
                }
                if (showNotesInPopups) {
                    for (const note of snapshot.recursiveNotes) candidates.push(this.toResult(note));
                }
            }
        } else {
            const snapshot = this.getSnapshot(this.folder);
            if (showFoldersInPopups) {
                for (const folder of snapshot.searchFolders) candidates.push(this.toResult(folder));
            }
            if (showNotesInPopups) {
                for (const note of snapshot.notes) candidates.push(this.toResult(note));
            }
        }
        if (showNotesInPopups && !this.fileResultMode) {
            for (const linked of this.getLinkedNotes()) {
                if (!this.isNoteInScope(linked)) candidates.push(this.toResult(linked));
            }
        }
        const matches = rankNavigatorResults(candidates, this.query);
        if (!matches.length) return this.renderNoMatches();
        const folders = matches.filter(result => result.isFolder);
        if (folders.length) {
            const section = this.results.createDiv({ cls: 'fjg-note-toolbar-modal__section fjg-note-toolbar-modal__section--folders' });
            section.createEl('h3', { text: 'Folders' });
            const named = folders.filter(result => navigatorWords(result.title).includes(navigatorWords(this.query)));
            const locationMatches = folders.filter(result => !named.includes(result));
            this.renderFolderGroups(section.createDiv({ cls: 'fjg-note-toolbar-modal__list' }), named);
            if (locationMatches.length) {
                const more = section.createEl('details', { cls: 'fjg-note-toolbar-modal__more' });
                more.createEl('summary', { text: `Matching folder locations (${locationMatches.length})` });
                this.rememberExpansion(more, 'location-matches');
                this.renderFolderGroups(more.createDiv({ cls: 'fjg-note-toolbar-modal__list' }), locationMatches);
            }
        }
        const files = matches.filter(result => !result.isFolder);
        if (files.length) {
            const section = this.results.createDiv({ cls: 'fjg-note-toolbar-modal__section fjg-note-toolbar-modal__section--notes' });
            section.createEl('h3', { text: this.fileResultMode ? 'Files' : 'Notes' });
            this.queueRows(section.createDiv({ cls: 'fjg-note-toolbar-modal__list' }), files);
        }
    }

    isRootFolder() { return this.folder.path === '/' || this.folder.path === ''; }
    canNavigateBack() { return this.folderHistory.length > 0 || !!this.folder.parent; }
    renderBackButton(el: HTMLElement) {
        if (!this.canNavigateBack()) return;
        const button = el.createEl('button', { cls: 'fjg-note-toolbar-modal__back', attr: { type: 'button' } });
        setIcon(button.createSpan({ cls: 'fjg-note-toolbar-modal__back-icon' }), 'arrow-left');
        button.createSpan({ cls: 'fjg-note-toolbar-modal__back-label', text: 'Back' });
        button.addEventListener('click', () => this.navigateBack());
    }
    navigateBack() {
        const previous = this.folderHistory.pop();
        if (previous) {
            this.folder = previous.folder;
            this.query = previous.query;
            this.searchInput.value = this.query;
            this.expandedRootFolderPaths.clear();
            previous.expanded.forEach(path => this.expandedRootFolderPaths.add(path));
            this.render();
            // Wait for incremental rows before restoring a deep scroll position.
            const restore = () => {
                if (this.closed || this.folder !== previous.folder || this.query !== previous.query) return;
                this.results.scrollTop = previous.scroll;
                if (this.rowTasks.length) this.frameWindow.requestAnimationFrame(restore);
            };
            restore();
        }
        else if (this.folder.parent) this.navigateToFolder(this.folder.parent, false);
    }
    navigateToFolder(folder: TFolder, recordHistory = true) {
        if (!this.liveFolder(folder)) { new Notice('This folder no longer exists.'); this.scheduleRender(); return; }
        if (recordHistory && folder.path !== this.folder.path) this.folderHistory.push({ folder: this.folder,
            query: this.query, scroll: this.results.scrollTop, expanded: [...this.expandedRootFolderPaths] });
        this.folder = folder;
        this.query = '';
        this.searchInput.value = '';
        this.expandedRootFolderPaths.clear();
        this.render();
        this.results.scrollTop = 0;
        if (Platform.isMobile) this.searchInput.blur();
        this.focusSearch();
    }

    renderRootFolderSections(el: HTMLElement) {
        const roots = this.getRootFolders();
        if (!roots.length) return false;
        const section = el.createDiv({ cls: 'fjg-note-toolbar-modal__section fjg-note-toolbar-modal__section--root-folders' });
        section.createEl('h3', { text: 'Folders' });
        const groups = section.createDiv({ cls: 'fjg-note-toolbar-modal__folder-groups' });
        for (const folder of roots) {
            const snapshot = this.getSnapshot(folder);
            const notes = snapshot.recursiveNotes;
            const folders = snapshot.searchFolders.filter(child => child.parent === folder);
            const expanded = this.expandedRootFolderPaths.has(folder.path);
            const group = groups.createDiv({ cls: `fjg-note-toolbar-modal__folder-group ${expanded ? 'is-expanded' : ''}` });
            const toggle = group.createEl('button', { cls: 'fjg-note-toolbar-modal__folder-toggle', attr: { type: 'button', 'aria-expanded': String(expanded) } });
            setIcon(toggle.createSpan({ cls: 'fjg-note-toolbar-modal__folder-toggle-icon' }), expanded ? 'chevron-down' : 'chevron-right');
            const label = toggle.createSpan({ cls: 'fjg-note-toolbar-modal__folder-toggle-label' });
            label.createSpan({ cls: 'fjg-note-toolbar-modal__folder-toggle-title', text: folder.name });
            label.createSpan({ cls: 'fjg-note-toolbar-modal__folder-toggle-meta', text: `${notes.length} notes${folders.length ? `, ${folders.length} folders` : ''}` });
            toggle.title = 'Shift–Option–click: Copy full folder path';
            toggle.addEventListener('click', event => {
                if (this.handleResultModifier(event, folder)) return;
                if (expanded) {
                    this.expandedRootFolderPaths.delete(folder.path);
                } else {
                    this.expandedRootFolderPaths.add(folder.path);
                }
                this.render();
                this.focusSearch();
            });
            if (!expanded) continue;
            const content = group.createDiv({ cls: 'fjg-note-toolbar-modal__folder-group-content' });
            if (this.plugin.settings.showFoldersInPopups) this.renderInlineFolderRows(content, folders);
            if (this.plugin.settings.showNotesInPopups) this.renderInlineNoteRows(content, notes);
            if ((!this.plugin.settings.showFoldersInPopups || !folders.length) && (!this.plugin.settings.showNotesInPopups || !notes.length)) {
                content.createDiv({ cls: 'fjg-note-toolbar-modal__empty', text: 'No matching notes or folders.' });
            }
        }
        return true;
    }

    handleResultModifier(event: MouseEvent, entry: TFile | TFolder) {
        if (entry instanceof TFolder && event.shiftKey && event.altKey && !event.metaKey && !event.ctrlKey) {
            event.preventDefault();
            event.stopPropagation();
            void this.plugin.copySystemFolderPath(entry);
            return true;
        }
        if (this.fileResultMode && entry instanceof TFile && event.shiftKey && !event.metaKey && !event.ctrlKey) {
            event.preventDefault();
            event.stopPropagation();
            void this.plugin.copySystemEntryPath(entry);
            return true;
        }
        if (this.fileResultMode?.suppressReveal) return false;
        if (event.shiftKey && event.altKey) {
            event.preventDefault();
            event.stopPropagation();
            if (entry instanceof TFolder && (event.metaKey || event.ctrlKey)) {
                this.plugin.chooseFileForFolder(entry);
            } else {
                void this.plugin.revealNavigatorEntry(entry).then(revealed => {
                    if (revealed && !this.closed) this.close();
                });
            }
            return true;
        }
        if (entry instanceof TFolder && event.shiftKey) { void this.plugin.copyVaultFolderPath(entry); return true; }
        return false;
    }

    queueRows(el: HTMLElement, entries: NavigatorResult[]) {
        if (entries.length) this.rowTasks.push({ el, entries, offset: 0 });
    }
    cancelRows() {
        if (this.rowFrame !== null) this.frameWindow.cancelAnimationFrame(this.rowFrame);
        this.rowFrame = null;
        this.rowTasks = [];
    }
    flushRows() {
        if (this.closed) return;
        const started = performance.now();
        let count = 0;
        while (this.rowTasks.length && count < 40 && (count === 0 || performance.now() - started < 4)) {
            const task = this.rowTasks[0];
            this.renderRow(task.el, task.entries[task.offset++]);
            count++;
            if (task.offset === task.entries.length) this.rowTasks.shift();
        }
        if (this.rowTasks.length) this.rowFrame = this.frameWindow.requestAnimationFrame(() => {
            this.rowFrame = null;
            this.flushRows();
        });
    }
    renderRow(el: HTMLElement, result: NavigatorResult) {
        const { entry, isFolder, title } = result;
        const button = el.createEl('button', { cls: 'fjg-note-toolbar-modal__row', attr: { type: 'button', 'data-path': result.path, 'data-kind': isFolder ? 'folder' : 'file', 'aria-label': `${title}: ${result.path}` } });
        setIcon(button.createSpan({ cls: 'fjg-note-toolbar-modal__row-icon' }), isFolder ? 'folder' : 'file-text');
        const text = button.createSpan({ cls: 'fjg-note-toolbar-modal__row-text' });
        if (!result.locationOnly) text.createSpan({ cls: 'fjg-note-toolbar-modal__row-title', text: title || 'Vault root' });
        text.createSpan({ cls: 'fjg-note-toolbar-modal__row-path', text: isFolder ? this.plugin.displayPath(entry) : entry.path });
        if (isFolder) button.title = 'Shift–Option–click: Copy full folder path';
        else if (this.fileResultMode) button.title = 'Shift-click or Shift–Option–click: Copy full file path';
        else button.title = 'Shift–Option–click: Show in Files';
        button.addEventListener('click', event => {
            if (this.handleResultModifier(event, entry)) return;
            if (entry instanceof TFolder) {
                this.navigateToFolder(entry);
            } else {
                if (this.app.vault.getAbstractFileByPath(entry.path) !== entry) {
                    new Notice('This note no longer exists.');
                    this.cache.clear();
                    this.linkedNotes = null;
                    this.scheduleRender();
                    return;
                }
                if (!this.fileResultMode) {
                    void this.plugin.openFile(entry);
                    this.close();
                    return;
                }
                const destination = this.fileResultMode.onOpenFile;
                this.close();
                void Promise.resolve().then(() => {
                    if (this.app.vault.getAbstractFileByPath(entry.path) !== entry) throw new Error('missing file');
                    return destination ? destination(entry.path) : this.plugin.openFile(entry);
                }).catch(() => new Notice('Could not open that file.'));

            }
        });
    }
    rememberExpansion(details: HTMLDetailsElement, name: string) {
        const key = JSON.stringify([this.folder.path, this.query, name]);
        details.open = this.expandedLocations.has(key);
        details.addEventListener('toggle', () => {
            if (details.open) this.expandedLocations.add(key);
            else this.expandedLocations.delete(key);
        });
    }
    renderFolderGroups(el: HTMLElement, entries: NavigatorResult[]) {
        for (const group of groupNavigatorFolders(entries)) {
            if (group.entries.length === 1) {
                this.queueRows(el.createDiv({ cls: 'fjg-note-toolbar-modal__single-folder' }), group.entries);
            } else {
                const locations = el.createDiv({ cls: 'fjg-note-toolbar-modal__locations' });
                locations.createEl('h4', { cls: 'fjg-note-toolbar-modal__group-title', text: `${group.title} · ${group.entries.length} locations` });
                this.queueRows(locations.createDiv(), [{ ...group.entries[0], locationOnly: true }]);
                const more = locations.createEl('details', { cls: 'fjg-note-toolbar-modal__more' });
                more.createEl('summary', { text: `${group.entries.length - 1} other locations` });
                this.rememberExpansion(more, group.entries[0].path);
                this.queueRows(more.createDiv({ cls: 'fjg-note-toolbar-modal__list' }), group.entries.slice(1).map(entry => ({ ...entry, locationOnly: true })));
            }
        }
    }
    renderInlineFolderRows(el: HTMLElement, entries: TFolder[]) { this.renderFolderGroups(el, entries.map(entry => this.toResult(entry))); }
    renderInlineNoteRows(el: HTMLElement, entries: TFile[]) { this.queueRows(el, entries.map(entry => this.toResult(entry))); }
    renderFolderSection(el: HTMLElement, entries: TFolder[]) {
        const section = el.createDiv({ cls: `fjg-note-toolbar-modal__section fjg-note-toolbar-modal__section--folders${entries.length ? ' fjg-note-toolbar-modal__section--folders-populated' : ''}` });
        section.createEl('h3', { text: 'Subfolders' });
        if (!entries.length) section.createDiv({ cls: 'fjg-note-toolbar-modal__empty', text: 'No subfolders.' });
        else this.renderInlineFolderRows(section.createDiv({ cls: 'fjg-note-toolbar-modal__list' }), entries);
    }
    renderNoteSection(el: HTMLElement, title: string, entries: TFile[]) {
        if (!entries.length) return;
        const section = el.createDiv({ cls: 'fjg-note-toolbar-modal__section fjg-note-toolbar-modal__section--notes' });
        section.createEl('h3', { text: title });
        this.renderInlineNoteRows(section.createDiv({ cls: 'fjg-note-toolbar-modal__list' }), entries);
    }
}

class FJGUploadModal extends Modal {
    private queue: File[] = [];
    private busy = false;
    private closed = false;
    private status!: HTMLElement;
    private cancel!: HTMLButtonElement;

    constructor(app: App, private readonly plugin: FjgNoteToolbarPlugin, private readonly folder: TFolder) {
        super(app);
    }

    onOpen(): void {
        const el = this.contentEl;
        el.empty();
        el.addClass("fjg-note-toolbar-upload");
        el.createEl("h2", { text: `Add files to ${this.folder.name || "Vault root"}` });
        el.createEl("p", { text: "Destination in vault:" });
        el.createEl("code", {
            text: this.folder.path === "/" || !this.folder.path ? "/ (Vault root)" : this.folder.path,
            cls: "fjg-note-toolbar-upload__destination",
        });
        const zone = el.createDiv({ cls: "fjg-note-toolbar-upload__drop", text: "Drag and drop files here" });
        zone.setAttribute("role", "region");
        zone.setAttribute("aria-label", "File drop area");
        zone.addEventListener("dragover", event => {
            event.preventDefault();
            if (event.dataTransfer) event.dataTransfer.dropEffect = "copy";
            zone.addClass("is-dragging");
        });
        zone.addEventListener("dragleave", () => zone.removeClass("is-dragging"));
        zone.addEventListener("drop", event => {
            event.preventDefault();
            event.stopPropagation();
            zone.removeClass("is-dragging");
            const files = Array.from(event.dataTransfer?.files ?? []);
            if (files.length) this.enqueue(files);
            else this.status.textContent = "Drop files from your computer.";
        });
        const actions = el.createDiv({ cls: "fjg-note-toolbar-upload__actions" });
        const choose = actions.createEl("button", { text: "Choose File", cls: "mod-cta", attr: { type: "button" } });
        choose.addEventListener("click", () => {
            try {
                const input = el.ownerDocument.createElement("input");
                input.type = "file";
                input.multiple = true;
                input.addEventListener("change", () => {
                    if (input.files?.length) this.enqueue(Array.from(input.files));
                });
                input.click();
            } catch {
                this.status.textContent = "Could not open file picker.";
                new Notice("Could not open file picker.");
            }
        });
        this.cancel = actions.createEl("button", { text: "Cancel", attr: { type: "button" } });
        this.cancel.addEventListener("click", () => this.close());
        this.status = el.createEl("p", {
            cls: "fjg-note-toolbar-upload__status",
            text: "Files are copied immediately when chosen or dropped. Originals stay in place; existing files are never overwritten.",
            attr: { "aria-live": "polite" },
        });
    }

    private enqueue(files: File[]): void {
        if (this.closed) return;
        this.queue.push(...files);
        if (!this.busy) void this.drain();
    }

    private async drain(): Promise<void> {
        this.busy = true;
        let added = 0, failed = 0;
        while (this.queue.length && !this.closed) {
            const file = this.queue.shift()!;
            this.status.textContent = `Adding ${file.name}…`;
            const path = await this.plugin.importFileIntoFolder(this.folder, file);
            if (path) added++;
            else failed++;
            if (!this.closed) this.status.textContent = path ? `Added ${path}` : `Could not add ${file.name}. See notice for details.`;
        }
        this.busy = false;
        if (!this.closed) {
            this.cancel.textContent = "Done";
            if (added + failed > 1) this.status.textContent = `Added ${added} files to ${this.folder.path || "/"}${failed ? `; ${failed} failed` : ""}.`;
        }
    }

    onClose(): void {
        this.closed = true;
        this.queue = [];
        this.contentEl.empty();
    }
}

class RecentNotesModal extends Modal {
	private query = "";

	constructor(
		app: App,
		private readonly plugin: FjgNoteToolbarPlugin,
	) {
		super(app);
	}

	onOpen(): void {
		this.render();
	}

	private render(): void {
		const { contentEl } = this;
		contentEl.empty();
		contentEl.addClass("fjg-note-toolbar-modal");
		contentEl.addClass("fjg-note-toolbar-modal--recent-notes");

		contentEl.createEl("h2", { text: "Recent notes" });
		const search = contentEl.createEl("input", {
			cls: "fjg-note-toolbar-modal__search",
			attr: {
				type: "search",
				placeholder: "Search recent notes...",
				value: this.query,
			},
		});
		search.addEventListener("input", () => {
			this.query = search.value;
			this.render();
		});
		focusSearchAtEnd(search);

		const activeFolderPath = this.plugin.getActiveFolder()?.path ?? "";
		const query = this.query.trim().toLowerCase();
		const files = this.plugin.sortFilesByRecentView(this.plugin.settings.recentNotes
			.map((recent) => this.plugin.getFile(recent.path))
			.filter((file): file is TFile => file instanceof TFile)
			.filter((file) => matchesQuery(file.path, query)));

		const currentFolderFiles = files.filter((file) => (file.parent?.path ?? "") === activeFolderPath);

		if (currentFolderFiles.length > 0) {
			this.renderNoteList(contentEl, "Current Folder Recent Notes", currentFolderFiles);
		}
		this.renderNoteList(contentEl, "All Recent Notes", files);

		if (files.length === 0) {
			contentEl.createDiv({ cls: "fjg-note-toolbar-modal__empty", text: "No recent notes yet." });
		}
	}

	private renderNoteList(contentEl: HTMLElement, title: string, files: TFile[]): void {
		if (files.length === 0) return;
		const sectionClass = title === "Current Folder Recent Notes"
			? "fjg-note-toolbar-modal__section fjg-note-toolbar-modal__section--current-recent"
			: "fjg-note-toolbar-modal__section fjg-note-toolbar-modal__section--all-recent";
		const section = contentEl.createDiv({ cls: sectionClass });
		section.createEl("h3", { text: title });
		const list = section.createDiv({ cls: "fjg-note-toolbar-modal__list" });
		files.forEach((file) => {
			const button = list.createEl("button", {
				cls: "fjg-note-toolbar-modal__row",
				attr: { type: "button" },
			});
			const icon = button.createSpan({ cls: "fjg-note-toolbar-modal__row-icon" });
			setIcon(icon, "file-clock");
			const text = button.createSpan({ cls: "fjg-note-toolbar-modal__row-text" });
			text.createSpan({ cls: "fjg-note-toolbar-modal__row-title", text: file.basename });
			text.createSpan({ cls: "fjg-note-toolbar-modal__row-path", text: file.path });
			button.addEventListener("click", () => {
				void this.plugin.openFile(file);
				this.close();
			});
		});
	}
}

class BookmarksModal extends Modal {
	private query = "";

	constructor(
		app: App,
		private readonly plugin: FjgNoteToolbarPlugin,
	) {
		super(app);
	}

	onOpen(): void {
		void this.render();
	}

	private async render(): Promise<void> {
		const { contentEl } = this;
		contentEl.empty();
		contentEl.addClass("fjg-note-toolbar-modal");

		contentEl.createEl("h2", { text: "Bookmarks" });
		const search = contentEl.createEl("input", {
			cls: "fjg-note-toolbar-modal__search",
			attr: {
				type: "search",
				placeholder: "Search bookmarks and shortcuts...",
				value: this.query,
			},
		});
		search.addEventListener("input", () => {
			this.query = search.value;
			void this.render();
		});
		focusSearchAtEnd(search);

		const bookmarkShortcuts = await this.plugin.readBookmarks();
		const allShortcuts = this.plugin.sortShortcuts([
			...bookmarkShortcuts,
			...this.plugin.settings.customFolderShortcuts,
			...this.plugin.settings.customNoteShortcuts,
		]);
		const query = this.query.trim().toLowerCase();
		const filtered = allShortcuts.filter((shortcut) => matchesQuery(`${shortcut.label} ${shortcut.path}`, query));

		if (filtered.length === 0) {
			contentEl.createDiv({ cls: "fjg-note-toolbar-modal__empty", text: "No bookmarks or shortcuts found." });
			return;
		}

		const list = contentEl.createDiv({ cls: "fjg-note-toolbar-modal__list" });
		filtered.forEach((shortcut) => {
			const target = this.app.vault.getAbstractFileByPath(this.plugin.normalizeShortcutPath(shortcut.path));
			const isFolder = target instanceof TFolder;
			const isFile = target instanceof TFile;

			const button = list.createEl("button", {
				cls: "fjg-note-toolbar-modal__row",
				attr: { type: "button" },
			});
			const icon = button.createSpan({ cls: "fjg-note-toolbar-modal__row-icon" });
			setIcon(icon, isFolder ? "folder" : "bookmark");
			const text = button.createSpan({ cls: "fjg-note-toolbar-modal__row-text" });
			text.createSpan({ cls: "fjg-note-toolbar-modal__row-title", text: shortcut.label });
			text.createSpan({ cls: "fjg-note-toolbar-modal__row-path", text: shortcut.path });
			button.addEventListener("click", () => {
				if (isFolder) {
					this.plugin.openFolderShortcut(shortcut);
					this.close();
					return;
				}
				if (isFile) {
					this.plugin.openNoteShortcut(shortcut);
					this.close();
					return;
				}
				new Notice(`Bookmark target not found: ${shortcut.path}`);
			});
		});
	}
}

class FjgNoteToolbarSettingTab extends PluginSettingTab {
	constructor(
		app: App,
		private readonly plugin: FjgNoteToolbarPlugin,
	) {
		super(app, plugin);
	}

	display(): void {
		const { containerEl } = this;
		containerEl.empty();
		containerEl.addClass("fjg-note-toolbar-settings");

		new Setting(containerEl).setName("Toolbar").setHeading();
		new Setting(containerEl)
			.setName("Enable note toolbar")
			.setDesc("Show the custom workflow toolbar at the top of Markdown notes.")
			.addToggle((toggle) =>
				toggle.setValue(this.plugin.settings.enabled).onChange(async (value) => {
					this.plugin.settings.enabled = value;
					await this.plugin.saveSettings();
				}),
			);

		new Setting(containerEl).setName("Toolbar buttons").setHeading();
		BUTTONS.forEach((button) => {
			new Setting(containerEl)
				.setName(button.label)
				.setDesc(button.desktopOnly ? "Desktop only. Hidden on mobile." : "Show this button in note toolbars.")
				.addToggle((toggle) =>
					toggle.setValue(this.plugin.settings.buttons[button.id]).onChange(async (value) => {
						this.plugin.settings.buttons[button.id] = value;
						await this.plugin.saveSettings();
					}),
				);
		});

		new Setting(containerEl).setName("Popup contents").setHeading();
		new Setting(containerEl)
			.setName("Show notes")
			.setDesc("Include notes in folder, recent, and bookmark popups.")
			.addToggle((toggle) =>
				toggle.setValue(this.plugin.settings.showNotesInPopups).onChange(async (value) => {
					this.plugin.settings.showNotesInPopups = value;
					await this.plugin.saveSettings();
				}),
			);
		new Setting(containerEl)
			.setName("Show folders")
			.setDesc("Include folders in folder and bookmark popups.")
			.addToggle((toggle) =>
				toggle.setValue(this.plugin.settings.showFoldersInPopups).onChange(async (value) => {
					this.plugin.settings.showFoldersInPopups = value;
					await this.plugin.saveSettings();
				}),
			);
		new Setting(containerEl)
			.setName("Include subfolder contents")
			.setDesc("Show notes from nested folders when browsing a folder.")
			.addToggle((toggle) =>
				toggle.setValue(this.plugin.settings.includeSubfolderContents).onChange(async (value) => {
					this.plugin.settings.includeSubfolderContents = value;
					await this.plugin.saveSettings();
				}),
			);
		new Setting(containerEl)
			.setName("Sort order")
			.setDesc("Controls result ordering for folder, recent, bookmark, and project folder popups.")
			.addDropdown((dropdown) =>
				dropdown
					.addOption("file-name-asc", "File name (a to z)")
					.addOption("created-desc", "Created (new to old)")
					.addOption("file-size-desc", "File size (big to small)")
					.addOption("updated-desc", "Last update (new to old)")
					.setValue(this.plugin.settings.sortOrder)
					.onChange(async (value) => {
						this.plugin.settings.sortOrder = value as SortOrder;
						await this.plugin.saveSettings();
					}),
			);
		new Setting(containerEl)
			.setName("Max recent notes")
			.setDesc("How many recently opened notes to keep.")
			.addText((text) => {
				text.inputEl.type = "number";
				text
					.setPlaceholder(String(DEFAULT_SETTINGS.maxRecentNotes))
					.setValue(String(this.plugin.settings.maxRecentNotes))
					.onChange(async (value) => {
						const parsed = Number.parseInt(value, 10);
						this.plugin.settings.maxRecentNotes = Number.isFinite(parsed) ? Math.max(1, parsed) : DEFAULT_SETTINGS.maxRecentNotes;
						this.plugin.settings.recentNotes = this.plugin.settings.recentNotes.slice(0, this.plugin.settings.maxRecentNotes);
						await this.plugin.saveSettings();
					});
			});

		new Setting(containerEl).setName("Folder shortcuts").setHeading();
		new Setting(containerEl)
			.setName("Custom folder shortcuts")
			.setDesc("One per line: Label | vault-relative folder path. Desktop open actions also accept full system paths.")
			.addTextArea((text) => {
				text.inputEl.rows = 8;
				text
					.setPlaceholder("Label | folder path")
					.setValue(formatShortcuts(this.plugin.settings.customFolderShortcuts))
					.onChange(async (value) => {
						this.plugin.settings.customFolderShortcuts = parseShortcuts(value);
						await this.plugin.saveSettings();
					});
			});

		new Setting(containerEl).setName("Note shortcuts").setHeading();
		new Setting(containerEl)
			.setName("Custom note shortcuts")
			.setDesc("One per line: Label | vault-relative note path.")
			.addTextArea((text) => {
				text.inputEl.rows = 8;
				text
					.setPlaceholder("Dashboard | Artifacts/Agent Mission Control/README.md")
					.setValue(formatShortcuts(this.plugin.settings.customNoteShortcuts))
					.onChange(async (value) => {
						this.plugin.settings.customNoteShortcuts = parseShortcuts(value);
						await this.plugin.saveSettings();
					});
			});

		new Setting(containerEl).setName("AI / project folder shortcuts").setHeading();
		new Setting(containerEl)
			.setName("Project folder shortcuts")
			.setDesc("One per line: Label | vault-relative folder path. Desktop open actions also accept full system paths.")
			.addTextArea((text) => {
				text.inputEl.rows = 8;
				text
					.setPlaceholder("AI team | AI team")
					.setValue(formatShortcuts(this.plugin.settings.projectFolderShortcuts))
					.onChange(async (value) => {
						this.plugin.settings.projectFolderShortcuts = parseShortcuts(value);
						await this.plugin.saveSettings();
					});
			});
	}
}

function matchesQuery(value: string, query: string): boolean {
	return query === "" || value.toLowerCase().includes(query);
}

function focusSearchAtEnd(search: HTMLInputElement): void {
	window.setTimeout(() => {
		search.focus();
		const end = search.value.length;
		search.setSelectionRange(end, end);
	}, 0);
}

function normalizeSortOrder(value: unknown): SortOrder {
	if (value === "file-name-asc" || value === "created-desc" || value === "file-size-desc" || value === "updated-desc") {
		return value;
	}
	if (value === "alphabetical") return "file-name-asc";
	if (value === "created") return "created-desc";
	if (value === "modified") return "updated-desc";
	return DEFAULT_SETTINGS.sortOrder;
}

function shouldUseUpdatedSortDefault(value: unknown): boolean {
	return value === undefined || value === "alphabetical" || value === "modified" || value === "file-name-asc";
}

function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === "object" && value !== null;
}

function dedupeFiles(files: TFile[]): TFile[] {
	const seen = new Set<string>();
	return files.filter((file) => {
		if (seen.has(file.path)) return false;
		seen.add(file.path);
		return true;
	});
}

function dedupeFolders(folders: TFolder[]): TFolder[] {
	const seen = new Set<string>();
	return folders.filter((folder) => {
		if (seen.has(folder.path)) return false;
		seen.add(folder.path);
		return true;
	});
}

function parseShortcuts(value: string): Shortcut[] {
	return value
		.split("\n")
		.map((line) => line.trim())
		.filter(Boolean)
		.map((line) => {
			const [rawLabel, ...rawPathParts] = line.split("|");
			const label = rawLabel.trim();
			const path = rawPathParts.join("|").trim();
			return path ? { label, path } : { label, path: label };
		})
		.filter((shortcut) => shortcut.label.length > 0 && shortcut.path.length > 0);
}

function shortcutsMatch(actual: Shortcut[] | undefined, expected: Shortcut[]): boolean {
	if (!actual || actual.length !== expected.length) return false;
	return actual.every((shortcut, index) =>
		shortcut.label === expected[index]?.label && shortcut.path === expected[index]?.path);
}

function formatShortcuts(shortcuts: Shortcut[]): string {
	return shortcuts.map((shortcut) => `${shortcut.label} | ${shortcut.path}`).join("\n");
}
