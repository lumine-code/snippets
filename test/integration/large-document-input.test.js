const { describe, beforeEach, it } = require("node:test");
const assert = require("node:assert/strict");
const { TextBuffer } = require("lumine");

describe("bounded snippet input", () => {
  let input, Expansion;
  beforeEach(() => {
    input = require("../../lib/text-input");
    Expansion = require("../../lib/snippet-expansion");
  });

  it("does not read a primary placeholder when there are no transformations", (testContext) => {
    const primary = {},
      mirror = { isTransformation: () => false };
    const read = testContext.mock.fn(() => {
      throw new Error("unused read");
    });
    const expansion = {
      insertionsByIndex: [[primary, mirror]],
      editor: { getTextInBufferRange: read },
    };
    assert.doesNotThrow(() => Expansion.prototype.applyTransformations.call(expansion, 0));
    assert.equal(read.mock.callCount(), 0);
  });

  it("reads indentation in bounded slices and checks source-backed changes", (testContext) => {
    const buffer = new TextBuffer({ text: " \t" + "x".repeat(100_000) });
    try {
      testContext.mock.method(buffer, "lineForRow", () => {
        throw new Error("unbounded line");
      });
      assert.equal(input.indentation({ getBuffer: () => buffer }, 0), " \t");
      const change = {
        oldTextSource: buffer.getTextSnapshot().subtext(0, 2),
        get oldText() {
          throw new Error("flattened change");
        },
      };
      assert.equal(input.isIndentation(change, "oldText"), true);
    } finally {
      buffer.destroy();
    }
  });
});
