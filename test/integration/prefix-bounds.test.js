const { describe, beforeEach, afterEach, it } = require("node:test");
const assert = require("node:assert/strict");
describe("snapshot snippet prefix bounds", () => {
  let editor, snippets;
  beforeEach(() => {
    editor = lumine.workspace.buildTextEditor();
    snippets = require("../../lib/snippets");
  });
  afterEach(() => editor.destroy());

  it("rejects a long containing word without a legacy word scan or full range read", (t) => {
    editor.setText("x".repeat(1024 * 1024) + "while");
    editor.setCursorBufferPosition(editor.getEofBufferPosition());
    const scan = t.mock.method(
      editor.getLastCursor(),
      "getBeginningOfCurrentWordBufferPosition",
      () => {
        throw new Error("unbounded word scan");
      },
    );
    const read = t.mock.method(editor, "getTextInRange", () => {
      throw new Error("unbounded prefix read");
    });
    assert.equal(snippets.getPrefixText({ while: {} }, editor), null);
    assert.equal(scan.mock.callCount(), 0);
    assert.equal(read.mock.callCount(), 0);
  });

  it("finds a complete suffix after a long unrelated prefix and preserves custom long keys", () => {
    editor.setText("x".repeat(1024 * 1024) + ".while");
    editor.setCursorBufferPosition(editor.getEofBufferPosition());
    assert.deepEqual(snippets.getPrefixText({ while: {} }, editor), {
      snippetPrefix: "while",
      wordPrefix: "while",
    });
    const key = "custom".repeat(2000);
    editor.setText(key);
    editor.setCursorBufferPosition(editor.getEofBufferPosition());
    assert.deepEqual(snippets.getPrefixText({ [key]: {} }, editor), {
      snippetPrefix: key,
      wordPrefix: key,
    });
  });

  it("keeps multiline cursor agreement and UTF-16 prefix boundaries", () => {
    editor.setText("😀.while\n😀.while");
    editor.setCursorBufferPosition([0, 8]);
    editor.addCursorAtBufferPosition([1, 8]);
    assert.deepEqual(snippets.getPrefixText({ while: {} }, editor), {
      snippetPrefix: "while",
      wordPrefix: "while",
    });
    editor.getLastCursor().setBufferPosition([1, 7]);
    assert.equal(snippets.getPrefixText({ while: {} }, editor), null);
  });
});
