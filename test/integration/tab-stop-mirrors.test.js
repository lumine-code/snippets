const { describe, beforeEach, afterEach, it } = require("node:test");
const assert = require("node:assert/strict");
const addExamples = require("../helpers/expansion-examples");
const { openSnippetEditor, closeSnippetEditor } = require("../helpers/snippet-editor");

describe("Mirrors and ordered tab stops", () => {
  let editor, Snippets, pressTab;
  beforeEach(async (t) => {
    ({ editor, Snippets, pressTab } = await openSnippetEditor(t));
    addExamples(Snippets, __filename, ["t8", "t9", "t9b", "t17", "t18", "t19", "t20", "t10"]);
  });
  afterEach(() => closeSnippetEditor(editor));

  describe("when snippet contains tabstops with or without placeholder", () => {
    it("should create two markers", async () => {
      editor.setCursorScreenPosition([0, 0]);
      editor.insertText("t8");
      await pressTab();
      assert.equal(editor.lineTextForBufferRow(0), "with placeholder test");
      assert.equal(
        editor.lineTextForBufferRow(1),
        "without placeholder var quicksort = function () {",
      );

      assert.deepEqual(editor.getSelectedBufferRange().serialize(), [
        [0, 17],
        [0, 21],
      ]);

      await pressTab();
      assert.deepEqual(editor.getSelectedBufferRange().serialize(), [
        [1, 20],
        [1, 20],
      ]);
    });
  });

  describe("when snippet contains multi-caret tabstops with or without placeholder", () => {
    it("should create two markers", async () => {
      editor.setCursorScreenPosition([0, 0]);
      editor.insertText("t9");
      await pressTab();
      assert.equal(editor.lineTextForBufferRow(0), "with placeholder test");
      assert.equal(
        editor.lineTextForBufferRow(1),
        "without placeholder var quicksort = function () {",
      );
      editor.insertText("hello");
      assert.equal(editor.lineTextForBufferRow(0), "with placeholder hello");
      assert.equal(
        editor.lineTextForBufferRow(1),
        "without placeholder hellovar quicksort = function () {",
      );
    });

    it("terminates the snippet when cursors are destroyed", async () => {
      editor.setCursorScreenPosition([0, 0]);
      editor.insertText("t9b");
      await pressTab();
      editor.getCursors()[0].destroy();
      editor.getCursorBufferPosition();
      await pressTab();

      assert.deepEqual(editor.lineTextForBufferRow(1), "without placeholder   ");
    });

    it("terminates the snippet expansion if a new cursor moves outside the bounds of the tab stops", async () => {
      editor.setCursorScreenPosition([0, 0]);
      editor.insertText("t9b");
      await pressTab();
      editor.insertText("test");

      editor.getCursors()[0].destroy();
      editor.moveDown(); // this should destroy the previous expansion
      editor.moveToBeginningOfLine();

      // this should insert whitespace instead of going through tabstops of the previous destroyed snippet
      await pressTab();
      assert.equal(editor.lineTextForBufferRow(2).indexOf("  second"), 0);
    });

    it("moves to the second tabstop after a multi-caret tabstop", async () => {
      editor.setCursorScreenPosition([0, 0]);
      editor.insertText("t9b");
      await pressTab();
      editor.insertText("line 1");

      await pressTab();
      editor.insertText("line 2");

      await pressTab();
      editor.insertText("line 3");

      assert.equal(editor.lineTextForBufferRow(2).indexOf("line 2 "), -1);
    });

    it("mirrors input properly when a tabstop's placeholder refers to another tabstop", async () => {
      editor.setText("t17");
      editor.setCursorScreenPosition([0, 3]);
      await pressTab();
      editor.insertText("foo");
      assert.equal(editor.getText(), "console.log('uh foo', foo);");
      await pressTab();
      editor.insertText("bar");
      assert.equal(editor.getText(), "console.log('bar', foo);");
    });
  });

  describe("when the snippet has a transformed tab stop such that it is possible to move the cursor between the ordinary tab stop and its transformed version without an intermediate step", () => {
    it("terminates the snippet upon such a cursor move", async () => {
      editor.setText("t18");
      editor.setCursorScreenPosition([0, 3]);
      await pressTab();
      assert.equal(editor.getText(), "// \n// ");
      assert.deepEqual(editor.getCursorBufferPosition().toArray(), [0, 3]);
      editor.insertText("wat");
      assert.equal(editor.getText(), "// wat\n// ===");
      // Move the cursor down one line, then up one line. This puts the cursor
      // back in its previous position, but the snippet should no longer be
      // active, so when we type more text, it should not be mirrored.
      editor.setCursorScreenPosition([1, 6]);
      editor.setCursorScreenPosition([0, 6]);
      editor.insertText("wat");
      assert.equal(editor.getText(), "// watwat\n// ===");
    });
  });

  describe("when the snippet has two adjacent tab stops", () => {
    it("ensures insertions are treated as part of the active tab stop", async () => {
      editor.setText("t19");
      editor.setCursorScreenPosition([0, 3]);
      await pressTab();
      assert.equal(editor.getText(), "barbaz");
      assert.deepEqual(editor.getSelectedBufferRange().serialize(), [
        [0, 0],
        [0, 3],
      ]);
      editor.insertText("w");
      assert.equal(editor.getText(), "wbaz");
      editor.insertText("at");
      assert.equal(editor.getText(), "watbaz");
      await pressTab();
      assert.deepEqual(editor.getSelectedBufferRange().serialize(), [
        [0, 3],
        [0, 6],
      ]);
      editor.insertText("foo");
      assert.equal(editor.getText(), "watfoo");
    });
  });

  describe("when the snippet has a placeholder with a tabstop mirror at its edge", () => {
    it("allows the associated marker to include the inserted text", async () => {
      editor.setText("t20");
      editor.setCursorScreenPosition([0, 3]);
      await pressTab();
      assert.equal(editor.getText(), "foobarbaz ");
      assert.equal(editor.getCursors().length, 2);
      let selections = editor.getSelections();
      assert.deepEqual(selections[0].getBufferRange().serialize(), [
        [0, 0],
        [0, 3],
      ]);
      assert.deepEqual(selections[1].getBufferRange().serialize(), [
        [0, 10],
        [0, 10],
      ]);
      editor.insertText("nah");
      assert.equal(editor.getText(), "nahbarbaz nah");
      await pressTab();
      editor.insertText("meh");
      await pressTab();
      editor.insertText("yea");
      assert.equal(editor.getText(), "nahmehyea");
    });
  });

  describe("when the snippet contains tab stops with an index >= 10", () => {
    it("parses and orders the indices correctly", async () => {
      editor.setText("t10");
      editor.setCursorScreenPosition([0, 3]);
      await pressTab();
      assert.equal(editor.getText(), "hello large indices");
      assert.deepEqual(editor.getCursorBufferPosition().toArray(), [0, 19]);
      await pressTab();
      assert.deepEqual(editor.getCursorBufferPosition().toArray(), [0, 5]);
      await pressTab();
      assert.deepEqual(editor.getSelectedBufferRange().serialize(), [
        [0, 6],
        [0, 11],
      ]);
    });
  });
});
