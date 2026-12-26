const { describe, beforeEach, afterEach, it } = require("node:test");
const assert = require("node:assert/strict");
const addExamples = require("../helpers/expansion-examples");
const { openSnippetEditor, closeSnippetEditor } = require("../helpers/snippet-editor");

describe("Tab navigation", () => {
  let editor, Snippets, pressTab;
  beforeEach(async (t) => {
    ({ editor, Snippets, pressTab } = await openSnippetEditor(t));
    addExamples(Snippets, __filename, ["t1a", "t2", "t5", "t7", "t8"]);
  });
  afterEach(() => closeSnippetEditor(editor));

  describe("when the snippet contains tab stops", () => {
    it("places the cursor at the first tab-stop, and moves the cursor in response to 'next-tab-stop' events", async () => {
      const markerCountBefore = editor.getMarkerCount();
      editor.setCursorScreenPosition([2, 0]);
      editor.insertText("t2");
      await pressTab();
      assert.equal(editor.lineTextForBufferRow(2), "go here next:() and finally go here:()");
      assert.equal(editor.lineTextForBufferRow(3), "go here first:()");
      assert.equal(editor.lineTextForBufferRow(4), "    if (items.length <= 1) return items;");
      assert.deepEqual(editor.getSelectedBufferRange().serialize(), [
        [3, 15],
        [3, 15],
      ]);

      await pressTab();
      assert.deepEqual(editor.getSelectedBufferRange().serialize(), [
        [2, 14],
        [2, 14],
      ]);
      editor.insertText("abc");

      await pressTab();
      assert.deepEqual(editor.getSelectedBufferRange().serialize(), [
        [2, 40],
        [2, 40],
      ]);

      // tab backwards
      await pressTab({ shift: true });
      assert.deepEqual(editor.getSelectedBufferRange().serialize(), [
        [2, 14],
        [2, 17],
      ]); // should highlight text typed at tab stop

      await pressTab({ shift: true });
      assert.deepEqual(editor.getSelectedBufferRange().serialize(), [
        [3, 15],
        [3, 15],
      ]);

      // shift-tab on first tab-stop does nothing
      await pressTab({ shift: true });
      assert.deepEqual(editor.getCursorScreenPosition().toArray(), [3, 15]);

      // tab through all tab stops, then tab on last stop to terminate snippet
      await pressTab();
      await pressTab();
      await pressTab();
      assert.equal(editor.lineTextForBufferRow(2), "go here next:(abc) and finally go here:(  )");
      assert.equal(editor.getMarkerCount(), markerCountBefore);
    });

    describe("when tab stops are nested", () => {
      it("destroys the inner tab stop if the outer tab stop is modified", async () => {
        editor.setText("");
        editor.insertText("t5");
        await lumine.commands.dispatch(editor.getElement(), "snippets:expand");
        assert.equal(editor.lineTextForBufferRow(0), '"key": value');
        assert.deepEqual(editor.getSelectedBufferRange().serialize(), [
          [0, 0],
          [0, 5],
        ]);
        editor.insertText("foo");
        await pressTab();
        assert.deepEqual(editor.getSelectedBufferRange().serialize(), [
          [0, 5],
          [0, 10],
        ]);
      });
    });

    describe("when the only tab stop is an end stop", () => {
      it("terminates the snippet immediately after moving the cursor to the end stop", async () => {
        editor.setText("");
        editor.insertText("t1a");
        await pressTab();

        assert.equal(editor.lineTextForBufferRow(0), "something  strange");
        assert.deepEqual(editor.getCursorBufferPosition().toArray(), [0, 10]);

        await pressTab();
        assert.equal(editor.lineTextForBufferRow(0), "something    strange");
        assert.deepEqual(editor.getCursorBufferPosition().toArray(), [0, 12]);
      });
    });

    describe("when tab stops are separated by blank lines", () => {
      it("correctly places the tab stops (regression)", async () => {
        editor.setText("");
        editor.insertText("t7");
        await lumine.commands.dispatch(editor.getElement(), "snippets:expand");
        await lumine.commands.dispatch(editor.getElement(), "snippets:next-tab-stop");
        assert.deepEqual(editor.getCursorBufferPosition().toArray(), [3, 25]);
      });
    });

    describe("when the cursor is moved beyond the bounds of the current tab stop", () => {
      it("terminates the snippet", async () => {
        editor.setCursorScreenPosition([2, 0]);
        editor.insertText("t2");
        await pressTab();

        editor.moveUp();
        editor.moveLeft();
        await pressTab();

        assert.equal(editor.lineTextForBufferRow(2), "go here next:(  ) and finally go here:()");
        assert.deepEqual(editor.getCursorBufferPosition().toArray(), [2, 16]);

        // test we can terminate with shift-tab
        editor.setCursorScreenPosition([4, 0]);
        editor.insertText("t2");
        await pressTab();
        await pressTab();

        editor.moveRight();
        await pressTab({ shift: true });
        assert.deepEqual(editor.getCursorBufferPosition().toArray(), [4, 15]);
      });
    });

    describe("when the cursor is moved within the bounds of the current tab stop", () => {
      it("should not terminate the snippet", async () => {
        editor.setCursorScreenPosition([0, 0]);
        editor.insertText("t8");
        await pressTab();

        assert.equal(editor.lineTextForBufferRow(0), "with placeholder test");
        editor.moveRight();
        editor.moveLeft();
        editor.insertText("foo");
        assert.equal(editor.lineTextForBufferRow(0), "with placeholder tesfoot");

        await pressTab();
        assert.equal(
          editor.lineTextForBufferRow(1),
          "without placeholder var quicksort = function () {",
        );
        editor.insertText("test");
        assert.equal(
          editor.lineTextForBufferRow(1),
          "without placeholder testvar quicksort = function () {",
        );
        editor.moveLeft();
        editor.insertText("foo");
        assert.equal(
          editor.lineTextForBufferRow(1),
          "without placeholder tesfootvar quicksort = function () {",
        );
      });
    });

    describe("when the backspace is press within the bounds of the current tab stop", () => {
      it("should not terminate the snippet", async () => {
        editor.setCursorScreenPosition([0, 0]);
        editor.insertText("t8");
        await pressTab();

        assert.equal(editor.lineTextForBufferRow(0), "with placeholder test");
        editor.moveRight();
        editor.backspace();
        editor.insertText("foo");
        assert.equal(editor.lineTextForBufferRow(0), "with placeholder tesfoo");

        await pressTab();
        assert.equal(
          editor.lineTextForBufferRow(1),
          "without placeholder var quicksort = function () {",
        );
        editor.insertText("test");
        assert.equal(
          editor.lineTextForBufferRow(1),
          "without placeholder testvar quicksort = function () {",
        );
        editor.backspace();
        editor.insertText("foo");
        assert.equal(
          editor.lineTextForBufferRow(1),
          "without placeholder tesfoovar quicksort = function () {",
        );
      });
    });
  });
});
