const { describe, beforeEach, afterEach, it } = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");

describe("snippets with no grammar", () => {
  let editor, main;
  beforeEach(async () => {
    await lumine.packages.activatePackage("language-text");
    window.attachToDOM(lumine.workspace.getElement());
    main = (await lumine.packages.activatePackage(path.resolve(__dirname, "../.."))).mainModule;
    editor = await lumine.workspace.open();
    await main.waitForSnippetsLoaded();
  });
  afterEach(() => editor?.destroy());

  it("declines expansion and suggestions, retires tab stops and resumes for a grammar", async (t) => {
    const grammar = lumine.grammars.grammarForScopeName("text.plain");
    editor.setGrammar(grammar);
    await main.insert("${1:word} $0", editor);
    assert.ok(main.getExpansions(editor).length > 0);
    editor.setGrammar(lumine.grammars.nullGrammar);
    assert.deepEqual(main.getExpansions(editor), []);
    const text = editor.getText();
    assert.equal(main.prepareSnippet("${1:word}", editor), null);
    const provider = main.provideAutocomplete();
    t.mock.method(main, "waitForSnippetsLoaded");
    assert.deepEqual(
      await provider.getSuggestions({
        editor,
        prefix: "x",
        scopeDescriptor: editor.getRootScopeDescriptor(),
      }),
      [],
    );
    assert.equal(main.waitForSnippetsLoaded.mock.callCount(), 0);
    assert.equal(editor.getText(), text);
    editor.setGrammar(grammar);
    await main.insert("${1:again} $0", editor);
    assert.ok(main.getExpansions(editor).length > 0);
  });

  it("lets Tab fall through to ordinary indentation while None is selected", async (t) => {
    editor.setGrammar(lumine.grammars.nullGrammar);
    editor.setText("");
    editor.setSoftTabs(true);
    editor.setTabLength(2);
    t.mock.method(main, "getStore");
    const event = lumine.keymaps.constructor.buildKeydownEvent("tab", {
      target: editor.getElement(),
    });
    lumine.keymaps.handleKeyboardEvent(event);
    await flushMicrotasks();
    assert.equal(editor.getText(), "  ");
    assert.equal(main.getStore.mock.callCount(), 0);
    assert.deepEqual(main.getExpansions(editor), []);
  });

  it("keeps prepared service insertions retired after None and the same grammar return", async () => {
    const grammar = lumine.grammars.grammarForScopeName("text.plain");
    editor.setGrammar(grammar);
    const service = main.provideSnippets();
    const prepared = await service.prepareSnippet("${1:word} $0", editor);
    editor.setGrammar(lumine.grammars.nullGrammar);
    editor.setGrammar(grammar);
    assert.equal(prepared.isCurrent(), false);
    prepared.insert(editor.getLastCursor());
    assert.equal(editor.getText(), "");
    assert.deepEqual(main.getExpansions(editor), []);
    const fresh = await service.prepareSnippet("${1:fresh} $0", editor);
    fresh.insert(editor.getLastCursor());
    assert.ok(main.getExpansions(editor).length > 0);
  });

  it("does not create live tab stops when body insertion synchronously selects None", async () => {
    const grammar = lumine.grammars.grammarForScopeName("text.plain");
    editor.setGrammar(grammar);
    const subscription = editor.getBuffer().onDidChange(() => {
      subscription.dispose();
      editor.setGrammar(lumine.grammars.nullGrammar);
    });
    try {
      await main.provideSnippets().insertSnippet("${1:word} $0", editor);
      assert.equal(editor.getGrammar(), lumine.grammars.nullGrammar);
      assert.deepEqual(main.editorMarkerLayers.get(editor)?.getMarkers() ?? [], []);
      assert.deepEqual(main.getExpansions(editor), []);
      editor.setGrammar(grammar);
      await main.insert("${1:resumed} $0", editor);
      assert.ok(main.getExpansions(editor).length > 0);
    } finally {
      subscription.dispose();
    }
  });
});
