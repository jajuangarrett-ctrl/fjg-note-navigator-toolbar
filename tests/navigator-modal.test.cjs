const assert = require("node:assert/strict");
const Module = require("node:module");

const notices = [];
const copied = [];
let clipboardFailure = false;
let lastModal;
const pickers = [];
const createdFiles = [];
const revealed = [], revealedLeaves = [], requests = [];
let explorerEnabled = true;
let createFailure = false;

class FakeElement {
  constructor(tag = "div", options = {}) {
    this.tag = tag;
    this.cls = options.cls || ""; this.textContent=options.text||"";
    this.children = [];
    this.handlers = {};
    this.style = {};
    this.value = options.attr?.value ?? "";
    this.attributes = options.attr ?? {};
    this.ownerDocument = global.document;
  }
  focus() {}
  blur() {}
  empty() { this.children = []; }
  addClass() {}
  removeClass() {}
  setAttribute() {}
  createDiv(options = {}) { return this.append("div", options); }
  createEl(tag, options = {}) { return this.append(tag, options); }
  createSpan(options = {}) { return this.append("span", options); }
  append(tag, options) {
    const child = new FakeElement(tag, options);
    this.children.push(child);
    return child;
  }
  addEventListener(name, handler) { this.handlers[name] = handler; }
  find(cls) {
    if (this.cls.split(" ").includes(cls)) return this;
    for (const child of this.children) {
      const match = child.find(cls);
      if (match) return match;
    }
    return null;
  }
  findAll(cls) {
    return [
      ...(this.cls.split(" ").includes(cls) ? [this] : []),
      ...this.children.flatMap(child => child.findAll(cls))
    ];
  }
  click(shiftKey = false, altKey = false, metaKey = false) {
    assert(this.handlers.click, `missing click handler on ${this.cls}`);
    this.handlers.click({ shiftKey, altKey, metaKey, preventDefault(){}, stopPropagation(){} });
  }
}

class TFolder {
  constructor(path, parent = null) {
    this.path = path;
    this.name = path.split("/").pop() || "Vault root";
    this.parent = parent;
    this.children = [];
  }
}
class TFile {
  constructor(path, parent, mtime = 0) {
    this.path = path; this.parent = parent; this.extension = "md";
    this.basename = path.split("/").at(-1).slice(0,-3); this.stat = { mtime };
  }
}
class Plugin {
  constructor(app) { this.app = app; this.commands = []; }
  async loadData() { return null; }
  async saveData() {}
  addSettingTab() {}
  addRibbonIcon() {}
  addCommand(command) { this.commands.push(command); }
  registerEvent() {}
}
class Modal {
  constructor(app) {
    this.app = app;
    this.contentEl = new FakeElement();
    lastModal = this;
  }
  open() { this.onOpen(); }
  close() { if(this.onClose)this.onClose(); }
}
class PluginSettingTab {
  constructor(app, plugin) { this.app = app; this.plugin = plugin; }
}
const obsidian = {
  Plugin, Modal, PluginSettingTab, TFolder, TFile,
  Notice: class { constructor(message) { notices.push(message); } },
  setIcon() {},
  normalizePath: path => path,
  Platform: { isMobile: false }
};
const originalLoad = Module._load;
Module._load = function (request, parent, isMain) {
  if (request === "obsidian") return obsidian;
  return originalLoad.call(this, request, parent, isMain);
};
const NavigatorPlugin = require("../main.js").default;
Module._load = originalLoad;

Object.defineProperty(global, "navigator", { configurable: true, value: {
  clipboard: {
    async writeText(value) {
      if (clipboardFailure) throw new Error("clipboard unavailable");
      copied.push(value);
    }
  }
} });
let frameId = 0;
const frames = new Map();
function queueFrame(fn) { frames.set(++frameId, fn); return frameId; }
function cancelFrame(id) { frames.delete(id); }
global.window = { setTimeout: queueFrame, clearTimeout: cancelFrame,
  requestAnimationFrame: queueFrame, cancelAnimationFrame: cancelFrame };
function flushFrames() {
  while (frames.size) {
    const [id, callback] = frames.entries().next().value;
    frames.delete(id); callback();
  }
}
global.document = {
  createElement(tag) {
    assert.equal(tag, "input");
    const picker = {
      files: [],
      handlers: {},
      addEventListener(name, handler) { this.handlers[name] = handler; },
      click() { this.opened = true; }
    };
    pickers.push(picker);
    return picker;
  }
};

const root = new TFolder("/");
const inbox = new TFolder("00 Inbox", root);
const nested = new TFolder("00 Inbox/Projects", inbox);
root.children.push(inbox);
inbox.children.push(nested);
const byPath = { "00 Inbox": inbox, "00 Inbox/Projects": nested };
const explorerLeaf = { async setViewState(state) { requests.push(state); } };
let explorerLeaves = [explorerLeaf];
const app = {
  internalPlugins: {
    getEnabledPluginById(id) {
      assert.equal(id, "file-explorer");
      return explorerEnabled ? { revealInFolder(entry) { revealed.push(entry); } } : undefined;
    }
  },
  vault: {
    adapter: { getFullPath: path => "/Users/Test/FJG Vault/" + path },
    getRoot: () => root,
    getName: () => "FJG Vault",
    getAbstractFileByPath: path => byPath[path] || null,
    async createBinary(path, bytes) {
      if (createFailure) throw new Error("disk unavailable");
      if (byPath[path]) throw new Error("file exists");
      createdFiles.push({ path, bytes: [...new Uint8Array(bytes)] });
      byPath[path] = { path };
    },
    on() {}, offref() {}
  },
  metadataCache: { on() {}, offref() {}, resolvedLinks: {} },
  workspace: {
    getActiveFile: () => null,
    getLeavesOfType(type) { assert.equal(type, "file-explorer"); return explorerLeaves; },
    getLeftLeaf(split) { assert.equal(split,true); return explorerLeaf; },
    async revealLeaf(leaf) { revealedLeaves.push(leaf); },
    on() {}, offref() {},
    onLayoutReady() {}
  }
};

async function main() {
  const plugin = new NavigatorPlugin(app);
  await plugin.onload();
  const command = plugin.commands.find(cmd => cmd.id === "open-folder-navigator");
  assert(command);
  assert.deepEqual(command.hotkeys, [{ modifiers: ["Mod", "Shift"], key: "J" }]);

  // The shortcut command opens from the vault root with no active note.
  command.callback();
  assert.equal(lastModal.folder, root);
  let firstModal = lastModal;
  let toggle = firstModal.contentEl.find("fjg-note-toolbar-modal__row");
  assert(toggle);

  // On drill-down the Back button and heading share a header, with the full path in a tooltip.
  firstModal.navigateToFolder(nested);
  const header = firstModal.contentEl.find("fjg-note-toolbar-modal__header");
  assert.equal(header.children[0].cls, "fjg-note-toolbar-modal__back");
  assert.equal(header.children[1].cls, "fjg-note-toolbar-modal__navigator-heading");
  assert.equal(header.children[1].children[0].textContent, "Folder navigator");
  assert.equal(header.children[1].children[1].attributes.title, "00 Inbox/Projects");
  header.children[0].click();
  assert.equal(firstModal.folder, root);
  toggle = firstModal.contentEl.find("fjg-note-toolbar-modal__row");

  // Shift-click on a root folder copies its vault-relative path without expanding it.
  toggle.click(true);
  await Promise.resolve();
  assert.equal(copied.at(-1), "00 Inbox");
  assert.equal(firstModal.folder, root);

  // Shift-Option copies the full path without expanding or closing a top-level group.
  toggle.click(true, true);
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(copied.at(-1), "/Users/Test/FJG Vault/00 Inbox");
  assert.equal(firstModal.folder, root);
  assert.equal(revealed.length, 0);
  assert(!firstModal.closed);
  const copiedBeforeImport = copied.length;
  toggle.click(true, true, true);
  assert.equal(pickers.length, 0);
  const uploadTop=lastModal;
  assert.equal(uploadTop.folder,inbox);
  assert.equal(uploadTop.contentEl.find("fjg-note-toolbar-upload__destination").textContent,"00 Inbox");
  uploadTop.contentEl.find("mod-cta").click();
  assert.equal(pickers.length,1);
  assert(pickers[0].opened);
  assert.equal(copied.length, copiedBeforeImport);
  assert.equal(firstModal.folder, root);
  pickers[0].handlers.change(); // Cancel: no selected file and no write.
  assert.equal(createdFiles.length, 0);

  // Normal click drills down; a child row Shift-click copies without navigating.
  toggle.click(false);
  assert.equal(firstModal.folder, inbox);
  const rows = firstModal.contentEl.findAll("fjg-note-toolbar-modal__row");
  assert.equal(rows.length, 1);
  rows[0].click(true);
  await Promise.resolve();
  assert.equal(copied.at(-1), "00 Inbox/Projects");
  assert.equal(firstModal.folder, inbox);

  // A nested folder receives the selected local file; an existing name gets
  // a numbered destination while its original file remains untouched.
  byPath["00 Inbox/Projects/agenda.pdf"] = { path: "00 Inbox/Projects/agenda.pdf" };
  const localBytes = new Uint8Array([1, 2, 3]);
  const localFile = {
    name: "agenda.pdf",
    async arrayBuffer() { return localBytes.buffer; }
  };
  rows[0].click(true, true, true);
  const uploadNested=lastModal;
  assert.equal(uploadNested.folder,nested);
  assert.equal(uploadNested.contentEl.find("fjg-note-toolbar-upload__destination").textContent,"00 Inbox/Projects");
  uploadNested.contentEl.find("mod-cta").click();
  assert.equal(pickers.length, 2);
  assert.equal(copied.length, copiedBeforeImport + 1);
  assert.equal(firstModal.folder, inbox);
  pickers[1].files = [localFile];
  pickers[1].handlers.change();
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(createdFiles, [{
    path: "00 Inbox/Projects/agenda 2.pdf",
    bytes: [1, 2, 3]
  }]);
  assert(byPath["00 Inbox/Projects/agenda.pdf"]);
  assert.equal(notices.at(-1), "Added 00 Inbox/Projects/agenda 2.pdf.");

  // Drop path shares destination and collision protection; cancel does not write.
  const beforeDrop=createdFiles.length;
  uploadNested.contentEl.find("fjg-note-toolbar-upload__drop").handlers.drop({preventDefault(){},stopPropagation(){},dataTransfer:{files:[localFile]}});
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(createdFiles[beforeDrop].path,"00 Inbox/Projects/agenda 3.pdf");
  assert.deepEqual([...localBytes],[1,2,3]);
  plugin.chooseFileForFolder(inbox);
  const canceled=lastModal;
  canceled.close();
  canceled.enqueue([localFile]);
  assert.equal(createdFiles.length,beforeDrop+1);
  const stale=new TFolder("gone");
  assert.equal(await plugin.importFileIntoFolder(stale,localFile),null);
  assert.match(notices.at(-1),/destination folder no longer exists/);

  // Root and top-level destinations also receive drop imports correctly.
  plugin.chooseFileForFolder(root);
  const rootUpload=lastModal;
  rootUpload.enqueue([{name:"root-fixture.txt",async arrayBuffer(){return localBytes.buffer}}]);
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(createdFiles.at(-1).path,"root-fixture.txt");
  plugin.chooseFileForFolder(inbox);
  const topUpload=lastModal;
  topUpload.enqueue([{name:"top-fixture.txt",async arrayBuffer(){return localBytes.buffer}}]);
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(createdFiles.at(-1).path,"00 Inbox/top-fixture.txt");
  const beforeEmpty=createdFiles.length;
  topUpload.contentEl.find("fjg-note-toolbar-upload__drop").handlers.drop({preventDefault(){},stopPropagation(){},dataTransfer:{files:[]}});
  assert.equal(createdFiles.length,beforeEmpty);
  await plugin.importFileIntoFolder(nested,{name:"unreadable.txt",async arrayBuffer(){throw new Error("read unavailable")}});
  assert.equal(createdFiles.length,beforeEmpty);
  assert.equal(notices.at(-1),"Could not attach file: read unavailable");

  // Write failure is reported and creates no new destination.
  createFailure = true;
  const writesBeforeError = createdFiles.length;
  await plugin.importFileIntoFolder(nested, {
    name: "broken.pdf",
    async arrayBuffer() { return localBytes.buffer; }
  });
  assert.equal(createdFiles.length, writesBeforeError);
  assert.equal(notices.at(-1), "Could not attach file: disk unavailable");
  createFailure = false;
  const workingDocument = global.document;
  global.document = { createElement() { throw new Error("picker unavailable"); } };
  plugin.chooseFileForFolder(nested);
  lastModal.contentEl.find("mod-cta").click();
  assert.equal(notices.at(-1), "Could not open file picker.");
  global.document = workingDocument;

  // Normal click still navigates to the nested folder.
  rows[0].click(false);
  assert.equal(firstModal.folder, nested);

  // Reopening after dismissal starts fresh, still without an active note.
  firstModal.close();
  command.callback();
  assert.notEqual(lastModal, firstModal);
  assert.equal(lastModal.folder, root);
  lastModal.close();
  command.callback();
  assert.equal(lastModal.folder, root);

  // Search ranking crosses top-level groups; clicking exact matches keeps existing actions.
  const programs = new TFolder("02 Programs", root);
  const abc = new TFolder("02 Programs/ABC", programs);
  const pathOnly = new TFolder("02 Programs/ABC/About", abc);
  const exactNote = new TFile("02 Programs/ABC/ABC.md", abc);
  const looseNote = new TFile("00 Inbox/Meeting ABC Planning.md", inbox, 9999);
  root.children.push(programs);
  programs.children.push(abc);
  abc.children.push(pathOnly, exactNote);
  inbox.children.push(looseNote);
  for (const entry of [programs, abc, pathOnly, exactNote, looseNote]) byPath[entry.path] = entry;
  lastModal.close();
  command.callback();
  const searchModal = lastModal;
  const search = searchModal.contentEl.find("fjg-note-toolbar-modal__search");
  search.value = "  aBc  ";
  search.handlers.input({});
  flushFrames();
  const paths = () => lastModal.contentEl.findAll("fjg-note-toolbar-modal__row").map(el => el.attributes["data-path"]);
  assert.deepEqual(paths(), [abc.path, pathOnly.path, exactNote.path, looseNote.path]);
  assert.equal(searchModal.contentEl.find("fjg-note-toolbar-modal__search"), search);
  const searchRows=searchModal.contentEl.findAll("fjg-note-toolbar-modal__row");
  explorerEnabled=false;
  searchRows[2].click(true,true);
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(notices.at(-1),"Enable Obsidian’s Files core plugin to use Show in Files.");
  assert(!searchModal.closed);
  explorerEnabled=true;
  explorerLeaves=[];
  searchRows[2].click(true,true);
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(revealed.at(-1),exactNote);
  assert.equal(revealedLeaves.at(-1),explorerLeaf);
  assert.deepEqual(requests,[{type:"file-explorer",active:false}]);
  assert(searchModal.closed);
  command.callback();
  const reopened = lastModal;
  const reopenedSearch = reopened.contentEl.find("fjg-note-toolbar-modal__search");
  reopenedSearch.value="ABC";
  reopenedSearch.handlers.input({});
  flushFrames();
  reopened.contentEl.findAll("fjg-note-toolbar-modal__row")[0].click(true,true);
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(copied.at(-1), "/Users/Test/FJG Vault/" + abc.path);
  assert.equal(revealed.at(-1),exactNote);
  assert(!reopened.closed);
  reopened.close();
  command.callback();
  const following = lastModal;
  const field = following.contentEl.find("fjg-note-toolbar-modal__search");
  field.value = "ABC";
  field.handlers.input({});
  flushFrames();

  plugin.settings.showFoldersInPopups = false;
  field.handlers.input({});
  flushFrames();
  assert.deepEqual(paths(), [exactNote.path, looseNote.path]);
  plugin.settings.showFoldersInPopups = true;
  field.value = "absent";
  field.handlers.input({});
  flushFrames();
  assert.equal(following.contentEl.find("fjg-note-toolbar-modal__empty").textContent, "No matching notes or folders.");
  field.value = "";
  field.handlers.input({});
  flushFrames();
  assert.deepEqual(following.contentEl.findAll("fjg-note-toolbar-modal__row-title").map(el => el.textContent), ["00 Inbox", "02 Programs"]);

  // Every matching folder keeps its own name; only ambiguous names need context.
  const basic = new TFolder("02 Programs/Basic-Needs", programs);
  const form = new TFolder(basic.path + "/Basic Needs Form", basic);
  const tasks = new TFolder(basic.path + "/Basic Needs Tasks", basic);
  const secondary = new TFolder("00 Inbox/Projects/Basic Needs", nested);
  programs.children.push(basic); basic.children.push(form, tasks); nested.children.push(secondary);
  for (const f of [basic, form, tasks, secondary]) byPath[f.path] = f;
  following.cache.clear();
  field.value = "Bas"; field.handlers.input({}); flushFrames();
  assert.deepEqual(following.contentEl.findAll("fjg-note-toolbar-modal__group-title").map(e=>e.textContent), []);
  assert.deepEqual(paths(), [basic.path, secondary.path, form.path, tasks.path]);
  assert.deepEqual(following.contentEl.findAll("fjg-note-toolbar-modal__row-title").map(e=>e.textContent), ["Basic-Needs", "Basic Needs", "Basic Needs Form", "Basic Needs Tasks"]);
  assert.deepEqual(following.contentEl.findAll("fjg-note-toolbar-modal__row-path").map(e=>e.textContent), [programs.path, nested.path]);
  const incidental = new TFolder("00 Inbox/001 - Hire basic needs support", inbox);
  inbox.children.push(incidental); byPath[incidental.path] = incidental;
  following.cache.clear(); field.handlers.input({}); flushFrames();
  assert.deepEqual(paths().slice(0, 4), [basic.path, secondary.path, form.path, tasks.path]);
  assert.equal(paths().at(-1), incidental.path);
  following.results.scrollTop = 73;
  following.contentEl.findAll("fjg-note-toolbar-modal__row")[1].click();
  assert.equal(following.folder, secondary);
  following.navigateBack(); flushFrames();
  assert.equal(following.folder, root);
  assert.equal(field.value, "Bas");
  assert.equal(following.results.scrollTop, 73);
  // Deleted folder objects must not be navigable even before the cache event arrives.
  const staleRow = following.contentEl.findAll("fjg-note-toolbar-modal__row")[1];
  delete byPath[secondary.path]; staleRow.click(); flushFrames();
  assert.equal(following.folder, root);
  assert.equal(notices.at(-1), "This folder no longer exists.");
  byPath[secondary.path] = secondary;

  // Clipboard failure leaves the modal usable and shows a useful notice.
  clipboardFailure = true;
  await plugin.copyVaultFolderPath(nested);
  assert.equal(notices.at(-1), "Could not copy folder path.");
  clipboardFailure = false;
  assert.equal(lastModal.folder, root);
  following.close();
  // The hosted VCC entry uses the same live root list with recursive files enabled.
  const newRoot = new TFolder("Z Test Root", root);
  const newChild = new TFolder(newRoot.path + "/Child", newRoot);
  root.children.push(newRoot); newRoot.children.push(newChild);
  byPath[newRoot.path] = newRoot; byPath[newChild.path] = newChild;
  for (const include of [false, true]) {
    plugin.settings.includeSubfolderContents = include;
    assert(plugin.openFolderNavigatorAtPath("/", () => {}));
    flushFrames();
    assert.deepEqual(paths().filter(path => byPath[path] instanceof TFolder), [inbox.path, programs.path, newRoot.path]);
    assert.equal(lastModal.contentEl.findAll("fjg-note-toolbar-modal__group-title").length, 0);
    const rootRow = lastModal.contentEl.findAll("fjg-note-toolbar-modal__row").find(e=>e.attributes["data-path"]===newRoot.path);
    assert.equal(rootRow.findAll("fjg-note-toolbar-modal__row-path").length, 0);
    rootRow.click(true); await Promise.resolve();
    assert.equal(copied.at(-1), newRoot.path);
    assert.equal(lastModal.folder, root);
    rootRow.click(); flushFrames();
    assert.equal(lastModal.folder, newRoot);
    assert.deepEqual(paths(), [newChild.path]);
    lastModal.parentButton.click(); flushFrames();
    assert.equal(lastModal.folder, root);
    lastModal.close();
  }
  plugin.settings.includeSubfolderContents = false;
  const spaced = new TFolder("00 Inbox/Teaching ", inbox);
  spaced.isRoot = () => false;
  const pdf = new TFile("00 Inbox/Teaching /Project.pdf", spaced);
  pdf.name = "Project.pdf"; pdf.extension = "pdf"; pdf.basename = "Project";
  const jpg = new TFile("00 Inbox/Teaching /Map.jpg", spaced);
  jpg.name = "Map.jpg"; jpg.extension = "jpg"; jpg.basename = "Map";
  inbox.children.push(spaced);
  spaced.children.push(pdf, jpg);
  byPath[spaced.path] = spaced; byPath[pdf.path] = pdf; byPath[jpg.path] = jpg;
  const opened = [];
  assert.equal(plugin.openFolderNavigatorForFile(pdf.path, path => { opened.push(path); }), true);
  const fromFile = lastModal;
  assert.equal(fromFile.folder, spaced);
  assert.equal(fromFile.sourceFile, null);
  assert.equal(fromFile.contentEl.find("fjg-note-toolbar-modal__navigator-heading").children[1].attributes.title, spaced.path);
  const photoRow = fromFile.contentEl.findAll("fjg-note-toolbar-modal__row").find(row => row.find("fjg-note-toolbar-modal__row-path")?.textContent === jpg.path);
  assert(photoRow);
  assert.equal(photoRow.find("fjg-note-toolbar-modal__row-title").textContent, "Map.jpg");
  const beforeResultReveal = revealed.length;
  for (const alt of [false, true]) {
    photoRow.click(true, alt);
    await Promise.resolve();
    assert.equal(copied.at(-1), "/Users/Test/FJG Vault/" + jpg.path);
    assert.equal(notices.at(-1), "Copied full file path.");
    assert.equal(revealed.length, beforeResultReveal);
    assert.deepEqual(opened, []);
    assert(!fromFile.closed);
  }
  clipboardFailure = true;
  photoRow.click(true);
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(notices.at(-1), "Could not copy file path.");
  assert(!fromFile.closed);
  clipboardFailure = false;
  photoRow.click();
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(opened, [jpg.path]);
  assert(fromFile.closed);
  assert.equal(plugin.openFolderNavigatorForFile("00 Inbox/Teaching/Project.pdf", () => assert.fail()), false);
  assert.equal(lastModal, fromFile);
  assert.equal(plugin.openFolderNavigatorAtPath("00 Inbox/Teaching", () => assert.fail()), false);
  assert.equal(plugin.openFolderNavigatorAtPath(inbox.path, path => { opened.push(path); }), true);
  const parentHost = lastModal;
  const spacedRow = parentHost.contentEl.findAll("fjg-note-toolbar-modal__row").find(row => row.attributes["data-path"] === spaced.path);
  assert(spacedRow);
  spacedRow.click(true, true);
  await Promise.resolve();
  assert.equal(copied.at(-1), "/Users/Test/FJG Vault/" + spaced.path);
  assert.equal(parentHost.folder, inbox);
  assert(!parentHost.closed);
  const beforeUnavailable = copied.length;
  app.vault.adapter.getFullPath = () => "relative/path";
  spacedRow.click(true, true);
  await Promise.resolve();
  assert.equal(copied.length, beforeUnavailable);
  assert.equal(notices.at(-1), "Full system paths are not available here. Nothing copied.");
  app.vault.adapter.getFullPath = path => "/Users/Test/FJG Vault/" + path;
  parentHost.close();
  assert.equal(plugin.openFolderNavigatorAtPath(spaced.path, path => { opened.push(path); }), true);
  const hosted = lastModal;
  assert.equal(hosted.folder, spaced);
  const hostedPdf = hosted.contentEl.findAll("fjg-note-toolbar-modal__row").find(row => row.find("fjg-note-toolbar-modal__row-path")?.textContent === pdf.path);
  const revealCount = revealed.length;
  hostedPdf.click(true,true);
  await Promise.resolve();
  assert.equal(copied.at(-1), "/Users/Test/FJG Vault/" + pdf.path);
  assert.deepEqual(opened, [jpg.path]);
  assert(!hosted.closed);
  hostedPdf.click();
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(opened, [jpg.path,pdf.path]);
  assert.equal(revealed.length, revealCount);
  assert(hosted.closed);
  console.log("PASS: normal Navigator, modifiers, uploads and exact file-result folder navigation");
}

main().catch(error => { console.error(error); process.exitCode = 1; });
