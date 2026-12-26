const { describe, it } = require("node:test");
const assert = require("node:assert/strict");
const Insertion = require("../../lib/insertion");
const { Range } = require("lumine");

const range = new Range(0, 0);

describe("Insertion", () => {
  it("returns what it was given when it has no substitution", () => {
    let insertion = new Insertion({
      range,
      substitution: undefined,
    });
    let transformed = insertion.transform("foo!");

    assert.deepEqual(transformed, "foo!");
  });

  it("transforms what it was given when it has a regex transformation", () => {
    let insertion = new Insertion({
      range,
      substitution: {
        find: /foo/g,
        replace: ["bar"],
      },
    });
    let transformed = insertion.transform("foo!");

    assert.deepEqual(transformed, "bar!");
  });

  it("transforms the case of the next character when encountering a \\u or \\l flag", () => {
    let uInsertion = new Insertion({
      range,
      substitution: {
        find: /(.)(.)(.*)/g,
        replace: [
          { backreference: 1 },
          { escape: "u" },
          { backreference: 2 },
          { backreference: 3 },
        ],
      },
    });

    assert.deepEqual(uInsertion.transform("foo!"), "fOo!");
    assert.deepEqual(uInsertion.transform("fOo!"), "fOo!");
    assert.deepEqual(uInsertion.transform("FOO!"), "FOO!");

    let lInsertion = new Insertion({
      range,
      substitution: {
        find: /(.{2})(.)(.*)/g,
        replace: [
          { backreference: 1 },
          { escape: "l" },
          { backreference: 2 },
          { backreference: 3 },
        ],
      },
    });

    assert.deepEqual(lInsertion.transform("FOO!"), "FOo!");
    assert.deepEqual(lInsertion.transform("FOo!"), "FOo!");
    assert.deepEqual(lInsertion.transform("FoO!"), "Foo!");
    assert.deepEqual(lInsertion.transform("foo!"), "foo!");
  });

  it("transforms the case of all remaining characters when encountering a \\U or \\L flag, up until it sees a \\E flag", () => {
    let uInsertion = new Insertion({
      range,
      substitution: {
        find: /(.)(.*)/,
        replace: [{ backreference: 1 }, { escape: "U" }, { backreference: 2 }],
      },
    });

    assert.deepEqual(uInsertion.transform("lorem ipsum!"), "lOREM IPSUM!");
    assert.deepEqual(uInsertion.transform("lOREM IPSUM!"), "lOREM IPSUM!");
    assert.deepEqual(uInsertion.transform("LOREM IPSUM!"), "LOREM IPSUM!");

    let ueInsertion = new Insertion({
      range,
      substitution: {
        find: /(.)(.{3})(.*)/,
        replace: [
          { backreference: 1 },
          { escape: "U" },
          { backreference: 2 },
          { escape: "E" },
          { backreference: 3 },
        ],
      },
    });

    assert.deepEqual(ueInsertion.transform("lorem ipsum!"), "lOREm ipsum!");
    assert.deepEqual(ueInsertion.transform("lOREm ipsum!"), "lOREm ipsum!");
    assert.deepEqual(ueInsertion.transform("LOREM IPSUM!"), "LOREM IPSUM!");

    let lInsertion = new Insertion({
      range,
      substitution: {
        find: /(.{4})(.)(.*)/,
        replace: [{ backreference: 1 }, { escape: "L" }, { backreference: 2 }, "WHAT"],
      },
    });

    assert.deepEqual(lInsertion.transform("LOREM IPSUM!"), "LOREmwhat");

    let leInsertion = new Insertion({
      range,
      substitution: {
        find: /^([A-Fa-f])(.*)(.)$/,
        replace: [
          { backreference: 1 },
          { escape: "L" },
          { backreference: 2 },
          { escape: "E" },
          { backreference: 3 },
        ],
      },
    });

    assert.deepEqual(leInsertion.transform("LOREM IPSUM!"), "LOREM IPSUM!");
    assert.deepEqual(leInsertion.transform("CONSECUETUR"), "ConsecuetuR");
  });
});
