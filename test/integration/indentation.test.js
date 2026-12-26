const { describe, beforeEach, afterEach, it } = require("node:test");
const assert = require("node:assert/strict");
const addExamples = require("../helpers/expansion-examples");
const { openSnippetEditor, closeSnippetEditor } = require("../helpers/snippet-editor");

describe("Indentation and multiline expansion", () => {
  let editor, Snippets, pressTab;
  beforeEach(async (t) => {
    ({ editor, Snippets, pressTab } = await openSnippetEditor(t));
    addExamples(Snippets, __filename, ["t1", "t3", "t4", "t4b"]);
  });
  afterEach(() => closeSnippetEditor(editor));

  describe("when the snippet contains hard tabs", () => {
    describe("when the edit session is in soft-tabs mode", () => {
      it("translates hard tabs in the snippet to the appropriate number of spaces", async () => {
        assert.ok(editor.getSoftTabs());
        editor.insertText("t3");
        await pressTab();
        assert.equal(editor.lineTextForBufferRow(1), "  line 2");
        assert.deepEqual(editor.getCursorBufferPosition().toArray(), [1, 8]);
      });
    });

    describe("when the edit session is in hard-tabs mode", () => {
      it("inserts hard tabs in the snippet directly", async () => {
        editor.setSoftTabs(false);
        editor.insertText("t3");
        await pressTab();
        assert.equal(editor.lineTextForBufferRow(1), "\tline 2");
        assert.deepEqual(editor.getCursorBufferPosition().toArray(), [1, 7]);
      });
    });
  });

  describe("when the snippet prefix is indented", () => {
    describe("when the snippet spans a single line", () => {
      it("does not indent the next line", async () => {
        editor.setCursorScreenPosition([2, Infinity]);
        editor.insertText(" t1");
        await lumine.commands.dispatch(editor.getElement(), "snippets:expand");
        assert.equal(
          editor.lineTextForBufferRow(3),
          "    var pivot = items.shift(), current, left = [], right = [];",
        );
      });
    });

    describe("when the snippet spans multiple lines", () => {
      it("indents the subsequent lines of the snippet to be even with the start of the first line", async () => {
        assert.ok(editor.getSoftTabs());
        editor.setCursorScreenPosition([2, Infinity]);
        editor.insertText(" t3");
        await lumine.commands.dispatch(editor.getElement(), "snippets:expand");
        assert.equal(
          editor.lineTextForBufferRow(2),
          "    if (items.length <= 1) return items; line 1",
        );
        assert.equal(editor.lineTextForBufferRow(3), "      line 2");
        assert.deepEqual(editor.getCursorBufferPosition().toArray(), [3, 12]);
      });
    });
  });

  describe("when the snippet spans multiple lines", () => {
    beforeEach(async () => {
      editor.update({ autoIndent: true });
      // editor.update() returns a Promise that never gets resolved, so we
      // need to return undefined to avoid a timeout in the spec.
      // TODO: Figure out why `editor.update({autoIndent: true})` never gets resolved.
    });

    it("places tab stops correctly", async () => {
      assert.ok(editor.getSoftTabs());
      editor.setCursorScreenPosition([2, Infinity]);
      editor.insertText(" t3");
      await lumine.commands.dispatch(editor.getElement(), "snippets:expand");
      assert.deepEqual(editor.getCursorBufferPosition().toArray(), [3, 12]);
      await lumine.commands.dispatch(editor.getElement(), "snippets:next-tab-stop");
      assert.deepEqual(editor.getCursorBufferPosition().toArray(), [4, 4]);
    });

    it("indents the subsequent lines of the snippet based on the indent level before the snippet is inserted", async () => {
      editor.setCursorScreenPosition([2, Infinity]);
      editor.insertNewline();
      await editor.whenGrammarSettled();
      editor.insertText("t4b");
      await editor.whenGrammarSettled();
      await lumine.commands.dispatch(editor.getElement(), "snippets:expand");

      assert.equal(editor.lineTextForBufferRow(3), "     = line 1 {"); // 4 + 1 spaces (because the tab stop is invisible)
      assert.equal(editor.lineTextForBufferRow(4), "      line 2");
      assert.equal(editor.lineTextForBufferRow(5), "    }");
      assert.deepEqual(editor.getCursorBufferPosition().toArray(), [3, 4]);
    });

    it("does not change the relative positioning of the tab stops when inserted multiple times", async () => {
      editor.setCursorScreenPosition([2, Infinity]);
      editor.insertNewline();
      await editor.whenGrammarSettled();
      editor.insertText("t4");
      await editor.whenGrammarSettled();
      await lumine.commands.dispatch(editor.getElement(), "snippets:expand");

      assert.deepEqual(editor.getSelectedBufferRange().serialize(), [
        [3, 9],
        [3, 10],
      ]);
      await lumine.commands.dispatch(editor.getElement(), "snippets:next-tab-stop");
      assert.deepEqual(editor.getSelectedBufferRange().serialize(), [
        [4, 6],
        [4, 13],
      ]);

      editor.insertText("t4");
      await editor.whenGrammarSettled();
      await lumine.commands.dispatch(editor.getElement(), "snippets:expand");

      assert.deepEqual(editor.getSelectedBufferRange().serialize(), [
        [4, 11],
        [4, 12],
      ]);
      await lumine.commands.dispatch(editor.getElement(), "snippets:next-tab-stop");
      assert.deepEqual(editor.getSelectedBufferRange().serialize(), [
        [5, 8],
        [5, 15],
      ]);

      editor.setText(""); // Clear editor
      await editor.whenGrammarSettled();
      editor.insertText("t4");
      await editor.whenGrammarSettled();
      await lumine.commands.dispatch(editor.getElement(), "snippets:expand");

      assert.deepEqual(editor.getSelectedBufferRange().serialize(), [
        [0, 5],
        [0, 6],
      ]);
      await lumine.commands.dispatch(editor.getElement(), "snippets:next-tab-stop");
      assert.deepEqual(editor.getSelectedBufferRange().serialize(), [
        [1, 2],
        [1, 9],
      ]);
    });
  });
});
