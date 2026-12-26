const { describe, beforeEach, afterEach, it } = require("node:test");
const assert = require("node:assert/strict");
const addExamples = require("../helpers/expansion-examples");
const { openSnippetEditor, closeSnippetEditor } = require("../helpers/snippet-editor");
const { TextEditor } = require("lumine");

describe("Multiple cursors and standalone editors", () => {
  let editor, Snippets, pressTab;
  beforeEach(async (t) => {
    ({ editor, Snippets, pressTab } = await openSnippetEditor(t));
    addExamples(Snippets, __filename, ["t1", "t2", "t8", "t9", "t11", "t14"]);
  });
  afterEach(() => closeSnippetEditor(editor));

  describe("when there are multiple cursors", () => {
    describe("when the cursors share a common snippet prefix", () => {
      it("expands the snippet for all cursors and allows simultaneous editing", async () => {
        editor.insertText("t9");
        editor.setCursorBufferPosition([12, 2]);
        editor.insertText(" t9");
        editor.addCursorAtBufferPosition([0, 2]);
        await pressTab();

        assert.equal(editor.lineTextForBufferRow(0), "with placeholder test");
        assert.equal(
          editor.lineTextForBufferRow(1),
          "without placeholder var quicksort = function () {",
        );
        assert.equal(editor.lineTextForBufferRow(13), "}; with placeholder test");
        assert.equal(editor.lineTextForBufferRow(14), "without placeholder ");

        editor.insertText("hello");
        assert.equal(editor.lineTextForBufferRow(0), "with placeholder hello");
        assert.equal(
          editor.lineTextForBufferRow(1),
          "without placeholder hellovar quicksort = function () {",
        );
        assert.equal(editor.lineTextForBufferRow(13), "}; with placeholder hello");
        assert.equal(editor.lineTextForBufferRow(14), "without placeholder hello");
      });

      it("applies transformations identically to single-expansion mode", async () => {
        editor.setText("t14\nt14");
        editor.setCursorBufferPosition([1, 3]);
        editor.addCursorAtBufferPosition([0, 3]);
        await pressTab();

        assert.equal(editor.lineTextForBufferRow(0), "placeholder PLACEHOLDER  ANOTHER another ");
        assert.equal(editor.lineTextForBufferRow(1), "placeholder PLACEHOLDER  ANOTHER another ");

        editor.insertText("testing");

        assert.equal(editor.lineTextForBufferRow(0), "testing TESTING testing ANOTHER another ");
        assert.equal(editor.lineTextForBufferRow(1), "testing TESTING testing ANOTHER another ");

        await pressTab();
        editor.insertText("AGAIN");

        assert.equal(editor.lineTextForBufferRow(0), "testing TESTING testing AGAIN again AGAIN");
        assert.equal(editor.lineTextForBufferRow(1), "testing TESTING testing AGAIN again AGAIN");
      });

      it("bundles transform-induced mutations into a single history entry along with their triggering edit, even across multiple snippets", async () => {
        editor.setText("t14\nt14");
        editor.setCursorBufferPosition([1, 3]);
        editor.addCursorAtBufferPosition([0, 3]);
        await pressTab();

        assert.equal(editor.lineTextForBufferRow(0), "placeholder PLACEHOLDER  ANOTHER another ");
        assert.equal(editor.lineTextForBufferRow(1), "placeholder PLACEHOLDER  ANOTHER another ");

        editor.insertText("testing");

        assert.equal(editor.lineTextForBufferRow(0), "testing TESTING testing ANOTHER another ");
        assert.equal(editor.lineTextForBufferRow(1), "testing TESTING testing ANOTHER another ");

        await pressTab();
        editor.insertText("AGAIN");

        assert.equal(editor.lineTextForBufferRow(0), "testing TESTING testing AGAIN again AGAIN");
        assert.equal(editor.lineTextForBufferRow(1), "testing TESTING testing AGAIN again AGAIN");

        editor.undo();
        assert.equal(editor.lineTextForBufferRow(0), "testing TESTING testing ANOTHER another ");
        assert.equal(editor.lineTextForBufferRow(1), "testing TESTING testing ANOTHER another ");

        editor.undo();
        assert.equal(editor.lineTextForBufferRow(0), "placeholder PLACEHOLDER  ANOTHER another ");
        assert.equal(editor.lineTextForBufferRow(1), "placeholder PLACEHOLDER  ANOTHER another ");

        editor.redo();
        assert.equal(editor.lineTextForBufferRow(0), "testing TESTING testing ANOTHER another ");
        assert.equal(editor.lineTextForBufferRow(1), "testing TESTING testing ANOTHER another ");

        editor.redo();
        assert.equal(editor.lineTextForBufferRow(0), "testing TESTING testing AGAIN again AGAIN");
        assert.equal(editor.lineTextForBufferRow(1), "testing TESTING testing AGAIN again AGAIN");
      });

      describe("when there are many tabstops", () => {
        it("moves the cursors between the tab stops for their corresponding snippet when tab and shift-tab are pressed", async () => {
          editor.addCursorAtBufferPosition([7, 5]);
          editor.addCursorAtBufferPosition([12, 2]);
          editor.insertText("t11");
          await pressTab();

          const cursors = editor.getCursors();
          assert.deepEqual(cursors.length, 3);

          assert.deepEqual(cursors[0].getBufferPosition().toArray(), [0, 3]);
          assert.deepEqual(cursors[1].getBufferPosition().toArray(), [7, 8]);
          assert.deepEqual(cursors[2].getBufferPosition().toArray(), [12, 5]);
          assert.equal(cursors[0].selection.isEmpty(), true);
          assert.equal(cursors[1].selection.isEmpty(), true);
          assert.equal(cursors[2].selection.isEmpty(), true);

          await pressTab();
          assert.deepEqual(cursors[0].getBufferPosition().toArray(), [0, 7]);
          assert.deepEqual(cursors[1].getBufferPosition().toArray(), [7, 12]);
          assert.deepEqual(cursors[2].getBufferPosition().toArray(), [12, 9]);
          assert.equal(cursors[0].selection.isEmpty(), false);
          assert.equal(cursors[1].selection.isEmpty(), false);
          assert.equal(cursors[2].selection.isEmpty(), false);
          assert.deepEqual(cursors[0].selection.getText(), "two");
          assert.deepEqual(cursors[1].selection.getText(), "two");
          assert.deepEqual(cursors[2].selection.getText(), "two");

          await pressTab();
          assert.deepEqual(cursors[0].getBufferPosition().toArray(), [0, 13]);
          assert.deepEqual(cursors[1].getBufferPosition().toArray(), [7, 18]);
          assert.deepEqual(cursors[2].getBufferPosition().toArray(), [12, 15]);
          assert.equal(cursors[0].selection.isEmpty(), true);
          assert.equal(cursors[1].selection.isEmpty(), true);
          assert.equal(cursors[2].selection.isEmpty(), true);

          await pressTab();
          assert.deepEqual(cursors[0].getBufferPosition().toArray(), [0, 0]);
          assert.deepEqual(cursors[1].getBufferPosition().toArray(), [7, 5]);
          assert.deepEqual(cursors[2].getBufferPosition().toArray(), [12, 2]);
          assert.equal(cursors[0].selection.isEmpty(), true);
          assert.equal(cursors[1].selection.isEmpty(), true);
          assert.equal(cursors[2].selection.isEmpty(), true);
        });
      });
    });

    describe("when the cursors do not share common snippet prefixes", () => {
      it("inserts tabs as normal", async () => {
        editor.insertText("t9");
        editor.setCursorBufferPosition([12, 2]);
        editor.insertText(" t8");
        editor.addCursorAtBufferPosition([0, 2]);
        await pressTab();
        assert.equal(editor.lineTextForBufferRow(0), "t9  var quicksort = function () {");
        assert.equal(editor.lineTextForBufferRow(12), "}; t8 ");
      });
    });

    describe("when a snippet is triggered within an existing snippet expansion", () => {
      it("ignores the snippet expansion and goes to the next tab stop", async () => {
        editor.addCursorAtBufferPosition([7, 5]);
        editor.addCursorAtBufferPosition([12, 2]);
        editor.insertText("t11");
        await pressTab();
        await pressTab();

        editor.insertText("t1");
        await pressTab();

        const cursors = editor.getCursors();
        assert.deepEqual(cursors.length, 3);

        assert.deepEqual(cursors[0].getBufferPosition().toArray(), [0, 12]);
        assert.deepEqual(cursors[1].getBufferPosition().toArray(), [7, 17]);
        assert.deepEqual(cursors[2].getBufferPosition().toArray(), [12, 14]);
        assert.equal(cursors[0].selection.isEmpty(), true);
        assert.equal(cursors[1].selection.isEmpty(), true);
        assert.equal(cursors[2].selection.isEmpty(), true);
        assert.equal(editor.lineTextForBufferRow(0), "one t1 threevar quicksort = function () {");
        assert.equal(editor.lineTextForBufferRow(7), "    }one t1 three");
        assert.equal(editor.lineTextForBufferRow(12), "};one t1 three");
      });
    });
  });

  describe("when the editor is not a pane item (regression)", () => {
    it("handles tab stops correctly", async (t) => {
      const editor = new TextEditor();
      t.after(() => editor.destroy());
      lumine.grammars.assignLanguageMode(editor, "source.js");
      let languageMode = editor.getBuffer().getLanguageMode();
      await languageMode.ready;

      editor.insertText("t2");
      await editor.whenGrammarSettled();
      await pressTab({ target: editor });
      editor.insertText("ABC");
      await editor.whenGrammarSettled();
      assert.ok(editor.getText().includes("go here first:(ABC)"));

      editor.undo();
      editor.undo();
      await editor.whenGrammarSettled();
      assert.equal(editor.getText(), "t2");
      await pressTab({ target: editor });
      editor.insertText("ABC");
      assert.ok(editor.getText().includes("go here first:(ABC)"));
    });
  });
});
