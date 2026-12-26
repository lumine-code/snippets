const { describe, beforeEach, afterEach, it } = require("node:test");
const assert = require("node:assert/strict");
const { openSnippetEditor, closeSnippetEditor } = require("../helpers/snippet-editor");
const path = require("node:path");
const temp = require("@lumine-code/fs-temp").track();

describe("Snippet service and definitions", () => {
  let editor, Snippets;
  beforeEach(async (t) => {
    ({ editor, Snippets } = await openSnippetEditor(t));
  });
  afterEach(() => closeSnippetEditor(editor));

  describe("provideSnippets interface", () => {
    let snippetsInterface = null;

    beforeEach(() => {
      snippetsInterface = Snippets.provideSnippets();
    });

    describe("bundledSnippetsLoaded", () => {
      it("indicates the loaded state of the bundled snippets", () => {
        assert.equal(snippetsInterface.bundledSnippetsLoaded(), false);
        Snippets.doneLoading();
        assert.equal(snippetsInterface.bundledSnippetsLoaded(), true);
      });

      it("isolates readiness and its subscriptions across activations", async (testContext) => {
        assert.equal(snippetsInterface.bundledSnippetsLoaded(), false);
        Snippets.doneLoading();
        assert.equal(snippetsInterface.bundledSnippetsLoaded(), true);

        const retiredCallback = testContext.mock.fn();
        const retiredSubscription = snippetsInterface.onDidLoadSnippets(retiredCallback);
        await lumine.packages.deactivatePackage("snippets");
        const { mainModule } = await lumine.packages.activatePackage("snippets");

        const staleSubscription = snippetsInterface.onDidLoadSnippets(retiredCallback);
        const currentService = mainModule.provideSnippets();
        const currentCallback = testContext.mock.fn();
        const currentSubscription = currentService.onDidLoadSnippets(currentCallback);
        try {
          assert.equal(currentService.bundledSnippetsLoaded(), false);
          mainModule.doneLoading();
          assert.equal(currentService.bundledSnippetsLoaded(), true);
          assert.equal(currentCallback.mock.callCount(), 1);
          assert.equal(snippetsInterface.bundledSnippetsLoaded(), false);
          assert.equal(retiredCallback.mock.callCount(), 0);
        } finally {
          retiredSubscription.dispose();
          staleSubscription.dispose();
          currentSubscription.dispose();
        }
      });
    });

    describe("insertSnippet", () => {
      it("can insert a snippet", async () => {
        editor.setSelectedBufferRange([
          [0, 4],
          [0, 13],
        ]);
        await snippetsInterface.insertSnippet("hello ${1:world}", editor);
        assert.equal(editor.lineTextForBufferRow(0), "var hello world = function () {");
      });

      it("indents the lines of a multi-line snippet to match where it lands", async () => {
        editor.setText("  start\n");
        editor.setCursorBufferPosition([0, 7]);
        await snippetsInterface.insertSnippet("\nsecond\nthird", editor);
        assert.equal(editor.lineTextForBufferRow(1), "  second");
        assert.equal(editor.lineTextForBufferRow(2), "  third");
      });

      it("inserts a snippet exactly as written when indentation is not adjusted", async () => {
        editor.setText("  start\n");
        editor.setCursorBufferPosition([0, 7]);
        // A language server sending LSP `insertTextMode: asIs` has already
        // decided what the text should look like.
        await snippetsInterface.insertSnippet("\nsecond\nthird", editor, undefined, {
          adjustIndentation: false,
        });
        assert.equal(editor.lineTextForBufferRow(1), "second");
        assert.equal(editor.lineTextForBufferRow(2), "third");
      });

      it("awaits the clipboard when resolving a CLIPBOARD variable", async (testContext) => {
        testContext.mock.method(lumine.clipboard, "read", () => Promise.resolve("async clipboard"));
        editor.setText("");

        await snippetsInterface.insertSnippet("value: $CLIPBOARD", editor);

        assert.equal(editor.getText(), "value: async clipboard");
      });

      it("rejects newer edits while the clipboard is pending after accepted input settles", async (testContext) => {
        editor.setText("");
        const input = Promise.withResolvers();
        const clipboard = Promise.withResolvers();
        const responses = [true, false];
        testContext.mock.method(editor, "hasPendingIndentation", () => responses.shift());
        testContext.mock.method(editor, "whenPendingTextInputSettled", () => input.promise);
        testContext.mock.method(lumine.clipboard, "read", () => clipboard.promise);
        const insertion = snippetsInterface.insertSnippet("value: $CLIPBOARD", editor);
        input.resolve(true);
        await new Promise(setImmediate);
        await editor.insertText("newer input");
        clipboard.resolve("stale clipboard");
        await insertion;
        assert.equal(editor.getText(), "newer input");
      });
    });
  });

  it("returns false for snippetToExpandUnderCursor if getSnippets returns {}", () => {
    const snippets = lumine.packages.getActivePackage("snippets").mainModule;
    assert.deepEqual(snippets.snippetToExpandUnderCursor(editor), false);
  });

  it("ignores invalid snippets in the config", (testContext) => {
    const snippets = lumine.packages.getActivePackage("snippets").mainModule;

    const getProperty = testContext.mock.method(snippets.selectorStore, "getPropertyValue");
    for (const invalid of [null, "test", [], 3, { a: null }]) {
      getProperty.mock.mockImplementation(() => invalid);
      assert.deepEqual(snippets.getSnippets(editor), {});
    }
  });

  describe("when null snippets are present", () => {
    beforeEach(() =>
      Snippets.add(__filename, {
        ".source.js": {
          "some snippet": {
            prefix: "t1",
            body: "this is a test",
          },
        },

        ".source.js .nope": {
          "some snippet": {
            prefix: "t1",
            body: null,
          },
        },
      }),
    );

    it("overrides the less-specific defined snippet", () => {
      const snippets = Snippets.provideSnippets();
      assert.ok(snippets.snippetsForScopes([".source.js"])["t1"]);
      assert.ok(!snippets.snippetsForScopes([".source.js .nope.not-today"])["t1"]);
    });
  });
  describe("when lumine://.lumine/snippets is opened", () => {
    it("opens ~/.lumine/snippets.json", async (testContext) => {
      Snippets.getUserSnippetsPath.mock.restore();
      await lumine.workspace.destroyActivePaneItem();
      const configDirPath = temp.mkdirSync("lumine-config-dir-");
      testContext.mock.method(lumine, "getConfigDirPath", () => configDirPath);
      const openedEditor = await lumine.workspace.open("lumine://.lumine/snippets");

      assert.equal(openedEditor, lumine.workspace.getActiveTextEditor());
      assert.equal(openedEditor.getURI(), path.join(configDirPath, "snippets.json"));
    });
  });

  describe("snippet insertion API", () => {
    it("will automatically parse snippet definition and replace selection", () => {
      editor.setSelectedBufferRange([
        [0, 4],
        [0, 13],
      ]);
      Snippets.insert("hello ${1:world}", editor);

      assert.equal(editor.lineTextForBufferRow(0), "var hello world = function () {");
      assert.deepEqual(editor.getSelectedBufferRange().serialize(), [
        [0, 10],
        [0, 15],
      ]);
    });
  });
});
