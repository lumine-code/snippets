const { describe, beforeEach, afterEach, it } = require("node:test");
const assert = require("node:assert/strict");
const addExamples = require("../helpers/expansion-examples");
const { openSnippetEditor, closeSnippetEditor } = require("../helpers/snippet-editor");

describe("Prefix matching and undo", () => {
  let editor, Snippets, pressTab;
  beforeEach(async (t) => {
    ({ editor, Snippets, pressTab } = await openSnippetEditor(t));
    addExamples(Snippets, __filename, ["t1", "tt1", "@unique", "bad1", "bad2", "t6", "t6b", "t6c"]);
  });
  afterEach(() => closeSnippetEditor(editor));

  it("parses snippets once, reusing cached ones on subsequent queries", async (testContext) => {
    testContext.mock.method(Snippets, "getBodyParser");

    editor.insertText("t1");
    await pressTab();

    assert.ok(Snippets.getBodyParser.mock.callCount() > 0);
    assert.equal(editor.lineTextForBufferRow(0), "this is a testvar quicksort = function () {");
    assert.deepEqual(editor.getCursorScreenPosition().toArray(), [0, 14]);

    Snippets.getBodyParser.mock.resetCalls();

    editor.setText("");
    editor.insertText("t1");
    await pressTab();

    assert.equal(Snippets.getBodyParser.mock.callCount(), 0);
    assert.equal(editor.lineTextForBufferRow(0), "this is a test");
    assert.deepEqual(editor.getCursorScreenPosition().toArray(), [0, 14]);

    Snippets.getBodyParser.mock.resetCalls();

    Snippets.add(__filename, {
      ".source.js": {
        "invalidate previous snippet": {
          prefix: "t1",
          body: "new snippet",
        },
      },
    });

    editor.setText("");
    editor.insertText("t1");
    await pressTab();

    assert.ok(Snippets.getBodyParser.mock.callCount() > 0);
    assert.equal(editor.lineTextForBufferRow(0), "new snippet");
    assert.deepEqual(editor.getCursorScreenPosition().toArray(), [0, 11]);
  });

  describe("when the snippet body is invalid or missing", () => {
    it("does not register the snippet", async () => {
      editor.setText("");
      editor.insertText("bad1");
      await lumine.commands.dispatch(editor.getElement(), "snippets:expand");
      assert.equal(editor.getText(), "bad1");

      editor.setText("");
      editor.setText("bad2");
      await lumine.commands.dispatch(editor.getElement(), "snippets:expand");
      assert.equal(editor.getText(), "bad2");
    });
  });

  describe("when the snippet contains no tab stops", () => {
    it("replaces the prefix with the snippet text and places the cursor at its end", async () => {
      editor.insertText("t1");
      assert.deepEqual(editor.getCursorScreenPosition().toArray(), [0, 2]);

      await pressTab();
      assert.equal(editor.lineTextForBufferRow(0), "this is a testvar quicksort = function () {");
      assert.deepEqual(editor.getCursorScreenPosition().toArray(), [0, 14]);
    });

    it("inserts a real tab the next time a tab is pressed after the snippet is expanded", async () => {
      editor.insertText("t1");
      await pressTab();
      assert.equal(editor.lineTextForBufferRow(0), "this is a testvar quicksort = function () {");
      await pressTab();
      assert.equal(editor.lineTextForBufferRow(0), "this is a test  var quicksort = function () {");
    });
  });
  describe("when multiple snippets match the prefix", () => {
    it("indexes raw prefixes once and parses only the longest eligible suffix", (t) => {
      Snippets.add("many-prefixes", {
        ".source.js": {
          ...Object.fromEntries(
            Array.from({ length: 500 }, (_, i) => [
              "Other " + i,
              { prefix: "other" + i, body: "unused" },
            ]),
          ),
          Short: { prefix: "word", body: "short" },
          Long: { prefix: "@word", body: "long" },
          Disabled: { prefix: "disabled", body: null },
        },
      });
      editor.setText("@word");
      editor.moveToEndOfLine();
      const parser = t.mock.method(Snippets, "getBodyParser");
      const table = Snippets.snippetAttributesForScopes(
        editor.getLastCursor().getScopeDescriptor(),
      );
      let enumerations = 0;
      const watched = new Proxy(table, {
        ownKeys(target) {
          enumerations++;
          return Reflect.ownKeys(target);
        },
      });
      const lookup = t.mock.method(Snippets, "snippetAttributesForScopes", () => watched);
      const first = Snippets.snippetToExpandUnderCursor(editor);
      assert.equal(first.bodyText, "long");
      assert.equal(Snippets.snippetToExpandUnderCursor(editor), first);
      assert.equal(parser.mock.callCount(), 1);
      assert.equal(enumerations, 1);
      lookup.mock.restore();
      Snippets.clearSnippetsForPath("many-prefixes");
      assert.ok(!Snippets.snippetToExpandUnderCursor(editor));
    });

    it("expands the snippet that is the longest match for the prefix", async () => {
      editor.insertText("t113");
      await editor.whenGrammarSettled();
      assert.deepEqual(editor.getCursorScreenPosition().toArray(), [0, 4]);

      await pressTab();
      assert.equal(editor.lineTextForBufferRow(0), "t113  var quicksort = function () {");
      assert.deepEqual(editor.getCursorScreenPosition().toArray(), [0, 6]);

      editor.undo();
      editor.undo();

      editor.insertText("tt1");
      await editor.whenGrammarSettled();
      assert.deepEqual(editor.getCursorScreenPosition().toArray(), [0, 3]);

      await pressTab();
      assert.equal(
        editor.lineTextForBufferRow(0),
        "this is another testvar quicksort = function () {",
      );
      assert.deepEqual(editor.getCursorScreenPosition().toArray(), [0, 20]);

      editor.undo();
      editor.undo();
      await editor.whenGrammarSettled();

      editor.insertText("@t1");
      await editor.whenGrammarSettled();
      assert.deepEqual(editor.getCursorScreenPosition().toArray(), [0, 3]);

      await pressTab();
      assert.equal(editor.lineTextForBufferRow(0), "@this is a testvar quicksort = function () {");
      assert.deepEqual(editor.getCursorScreenPosition().toArray(), [0, 15]);
    });
  });
  describe("when the word preceding the cursor ends with a snippet prefix", () => {
    it("inserts a tab as normal", async () => {
      editor.insertText("t1t1t1");
      await pressTab();
      assert.equal(editor.lineTextForBufferRow(0), "t1t1t1  var quicksort = function () {");
    });
  });

  describe("when the letters preceding the cursor don't match a snippet", () => {
    it("inserts a tab as normal", async () => {
      editor.insertText("xxte");
      assert.deepEqual(editor.getCursorScreenPosition().toArray(), [0, 4]);

      await pressTab();
      assert.equal(editor.lineTextForBufferRow(0), "xxte  var quicksort = function () {");
      assert.deepEqual(editor.getCursorScreenPosition().toArray(), [0, 6]);
    });
  });

  describe("when text is selected", () => {
    it("inserts a tab as normal", async () => {
      editor.insertText("t1");
      editor.setSelectedBufferRange([
        [0, 0],
        [0, 2],
      ]);

      await pressTab();
      assert.equal(editor.lineTextForBufferRow(0), "  t1var quicksort = function () {");
      assert.deepEqual(editor.getSelectedBufferRange().serialize(), [
        [0, 0],
        [0, 4],
      ]);
    });
  });

  describe("when a previous snippet expansion has just been undone", () => {
    describe("when the tab stops appear in the middle of the snippet", () => {
      it("expands the snippet based on the current prefix rather than jumping to the old snippet's tab stop", async () => {
        editor.insertText("t6\n");
        editor.setCursorBufferPosition([0, 2]);
        await pressTab();
        assert.equal(editor.lineTextForBufferRow(0), "first line");
        editor.undo();
        assert.equal(editor.lineTextForBufferRow(0), "t6");
        await pressTab();
        assert.equal(editor.lineTextForBufferRow(0), "first line");
      });
    });

    describe("when the tab stops appear at the beginning and then the end of snippet", () => {
      it("expands the snippet based on the current prefix rather than jumping to the old snippet's tab stop", async () => {
        editor.insertText("t6b\n");
        editor.setCursorBufferPosition([0, 3]);
        await pressTab();
        assert.equal(editor.lineTextForBufferRow(0), "expanded");
        editor.undo();
        assert.equal(editor.lineTextForBufferRow(0), "t6b");
        await pressTab();
        assert.equal(editor.lineTextForBufferRow(0), "expanded");
        assert.deepEqual(editor.getCursorBufferPosition().toArray(), [0, 0]);
      });
    });

    describe("when the tab stops appear at the end and then the beginning of snippet", () => {
      it("expands the snippet based on the current prefix rather than jumping to the old snippet's tab stop", async () => {
        editor.insertText("t6c\n");
        editor.setCursorBufferPosition([0, 3]);
        await pressTab();
        assert.equal(editor.lineTextForBufferRow(0), "expanded");
        editor.undo();
        assert.equal(editor.lineTextForBufferRow(0), "t6c");
        await pressTab();
        assert.equal(editor.lineTextForBufferRow(0), "expanded");
        assert.deepEqual(editor.getCursorBufferPosition().toArray(), [0, 8]);
      });
    });
  });

  describe("when the prefix contains non-word characters", () => {
    it("selects the non-word characters as part of the prefix", async () => {
      editor.insertText("@unique");
      assert.deepEqual(editor.getCursorScreenPosition().toArray(), [0, 7]);

      await pressTab();
      assert.equal(editor.lineTextForBufferRow(0), "@unique seevar quicksort = function () {");
      assert.deepEqual(editor.getCursorScreenPosition().toArray(), [0, 11]);

      editor.setCursorBufferPosition([10, 0]);
      editor.insertText("'@unique");

      await pressTab();
      assert.equal(editor.lineTextForBufferRow(10), "'@unique see");
      assert.deepEqual(editor.getCursorScreenPosition().toArray(), [10, 12]);
    });

    it("does not select the whitespace before the prefix", async () => {
      editor.insertText("a; @unique");
      assert.deepEqual(editor.getCursorScreenPosition().toArray(), [0, 10]);

      await pressTab();
      assert.equal(editor.lineTextForBufferRow(0), "a; @unique seevar quicksort = function () {");
      assert.deepEqual(editor.getCursorScreenPosition().toArray(), [0, 14]);
    });
  });
});
