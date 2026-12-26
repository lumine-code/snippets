const { test } = require("node:test");
const assert = require("node:assert/strict");
const { MAX_STRING_LENGTH } = require("node:buffer").constants;
const { readRange } = require("../../lib/text-input");

test("rejects impossible string inputs before reading the selected range", (t) => {
  const range = { start: { row: 0, column: 0 }, end: { row: 0, column: MAX_STRING_LENGTH + 1 } };
  const read = t.mock.fn();
  const editor = {
    getTextInBufferRange: read,
    getBuffer: () => ({
      getTextLengthInRange: (selected) => selected.end.column - selected.start.column,
    }),
  };
  assert.throws(() => readRange(editor, range), {
    code: "ERR_SNIPPET_TEXT_TOO_LARGE",
    message: /JavaScript string limit/,
  });
  assert.equal(read.mock.callCount(), 0);
});
