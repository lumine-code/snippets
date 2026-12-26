const { describe, beforeEach, afterEach, it } = require("node:test");
const assert = require("node:assert/strict");
const { Readable } = require("stream");
const { Disposable, TextBuffer } = require("lumine");

describe("Active snippets across external reloads", () => {
  let mocks;
  // Processing fixtures use a real grammar; None deliberately disables this package.
  beforeEach(async (t) => {
    mocks = t.mock;
    await lumine.packages.activatePackage("language-text");
  });

  let editor, main, source, detachedEditors;

  async function activateSnippets() {
    const pack = lumine.packages.loadPackage("snippets");
    pack.requireMainModule();
    const mainModule = pack.mainModule;
    mocks.method(mainModule, "loadAll", () => {});
    mocks.method(mainModule, "getUserSnippetsPath", () => "");
    mocks.method(mainModule, "watchUserSnippets", (callback) => callback(new Disposable()));
    await lumine.packages.activatePackage("snippets");
    return lumine.packages.getActivePackage("snippets").mainModule;
  }

  beforeEach(async () => {
    await lumine.packages.deactivatePackage("snippets");
    main = await activateSnippets();
    detachedEditors = [];
    source = {
      text: "abc ABC",
      getPath: () => null,
      existsSync: () => true,
      createReadStream() {
        return Readable.from([this.text]);
      },
      onDidChange() {
        return { dispose() {} };
      },
    };
    const buffer = await TextBuffer.load(source);
    editor = lumine.workspace.buildTextEditor({ buffer });
    lumine.workspace.getActivePane().addItem(editor);
    editor.selectAll();
    await main.provideSnippets().insertSnippet("${1:abc} ${1/(.*)/${1:/upcase}/}$0", editor, null, {
      adjustIndentation: false,
    });
    assert.equal(editor.getText(), source.text);
    assert.equal(editor.getFileState(), "unmodified");
    assert.equal(main.getExpansions(editor).length, 1);
  });

  afterEach(async () => {
    for (const detached of detachedEditors) detached.destroy();
    editor?.destroy();
    await lumine.packages.deactivatePackage("snippets");
    editor = main = source = null;
  });

  it("ends transforms before reloaded text moves their markers", async () => {
    source.text = "abcd ABC";
    await editor.getBuffer().load({ internal: true });

    assert.equal(editor.getText(), source.text);
    assert.equal(editor.getFileState(), "unmodified");
    assert.equal(main.getExpansions(editor).length, 0);
    assert.equal(main.findOrCreateMarkerLayer(editor).getMarkers().length, 0);
  });

  it("keeps the expansion when an unchanged source is read again", async () => {
    await editor.getBuffer().load({ internal: true });

    assert.equal(main.getExpansions(editor).length, 1);
    editor.insertText("def");
    assert.equal(editor.getText(), "def DEF");
  });

  it("keeps ordinary placeholder edits and tab stops working", () => {
    editor.insertText("def");

    assert.equal(editor.getText(), "def DEF");
    assert.equal(main.getExpansions(editor).length, 1);
    assert.equal(main.goToNextTabStop(editor), true);
    assert.equal(editor.getCursorBufferPosition().isEqual([0, 7]), true);
  });

  it("ends old expansion hooks and restores history before another generation uses the editor", async (t) => {
    const snippet = main.getExpansions(editor)[0].snippet;
    main.clearExpansions(editor);
    const historyProvider = editor.getBuffer().historyProvider;
    editor.selectAll();
    main.expandSnippet(editor, snippet);
    const oldExpansion = main.getExpansions(editor)[0];
    const oldLayer = main.findOrCreateMarkerLayer(editor);
    const oldDestroy = t.mock.method(oldExpansion, "destroy");
    assert.notEqual(editor.getBuffer().historyProvider, historyProvider);

    await lumine.packages.deactivatePackage("snippets");

    assert.equal(oldDestroy.mock.callCount(), 1);
    assert.equal(oldExpansion.subscriptions.disposed, true);
    assert.equal(oldLayer.getMarkers().length, 0);
    assert.equal(editor.getBuffer().historyProvider, historyProvider);
    oldDestroy.mock.resetCalls();
    main = await activateSnippets();
    editor.selectAll();
    await main.provideSnippets().insertSnippet("${1:abc} ${1/(.*)/${1:/upcase}/}$0", editor, null, {
      adjustIndentation: false,
    });

    source.text = "abcd ABC";
    await editor.getBuffer().load({ internal: true });

    assert.equal(oldDestroy.mock.callCount(), 0);
    assert.equal(editor.getText(), source.text);
    assert.equal(main.getExpansions(editor).length, 0);
    assert.equal(main.findOrCreateMarkerLayer(editor).getMarkers().length, 0);
  });

  it("cleans detached editor expansions and forgets completed expansions while active", async () => {
    const detached = lumine.workspace.buildTextEditor();
    detachedEditors.push(detached);
    await main
      .provideSnippets()
      .insertSnippet("${1:abc} ${1/(.*)/${1:/upcase}/}$0", detached, null, {
        adjustIndentation: false,
      });
    const expansion = main.getExpansions(detached)[0];
    const layer = main.findOrCreateMarkerLayer(detached);
    assert.equal(main.activeSnippetExpansions.size, 2);

    main.clearExpansions(detached);

    assert.equal(expansion.subscriptions.disposed, true);
    assert.equal(main.activeSnippetExpansions.size, 1);
    detached.selectAll();
    await main.provideSnippets().insertSnippet("${1:abc} $0", detached, null, {
      adjustIndentation: false,
    });
    const activeExpansion = main.getExpansions(detached)[0];

    await lumine.packages.deactivatePackage("snippets");

    assert.equal(activeExpansion.subscriptions.disposed, true);
    assert.equal(layer.getMarkers().length, 0);
    assert.equal(main.getExpansions(detached).length, 0);
    assert.equal(main.activeSnippetExpansions, null);
    detached.insertText("def");
    assert.equal(detached.getText(), "def ");
  });

  for (const method of ["insert", "expandSnippet", "expandSnippetsUnderCursors"]) {
    it(`abandons a delayed clipboard ${method} after deactivation and reactivation`, async (t) => {
      const snippet = main.getExpansions(editor)[0].snippet;
      main.clearExpansions(editor);
      const historyProvider = editor.getBuffer().historyProvider;
      const text = editor.getText();
      let resolveClipboard;
      const pendingResponse = new Promise((resolve) => {
        resolveClipboard = resolve;
      });
      t.mock.method(main, "clipboardTextForSnippet", () => pendingResponse);
      let pending;
      if (method === "insert") {
        pending = main.insert("${1:changed} $CLIPBOARD", editor);
      } else if (method === "expandSnippet") {
        pending = main.expandSnippet(editor, snippet);
      } else {
        t.mock.method(main, "snippetToExpandUnderCursor", () => snippet);
        pending = main.expandSnippetsUnderCursors(editor);
      }

      await lumine.packages.deactivatePackage("snippets");
      main = await activateSnippets();
      resolveClipboard("clipboard");
      await pending;

      assert.equal(editor.getText(), text);
      assert.equal(editor.getBuffer().historyProvider, historyProvider);
      assert.equal(main.getExpansions(editor).length, 0);
      assert.equal(main.activeSnippetExpansions.size, 0);
    });
  }
});
