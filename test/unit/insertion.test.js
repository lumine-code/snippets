const { describe, it } = require("node:test");
const assert = require("node:assert/strict");
const Insertion = require("../../lib/insertion");

describe("Insertion", () => {
  it("returns what it was given when it has no substitution", () => {
    assert.equal(new Insertion({}).transform("foo!"), "foo!");
  });

  it("transforms what it was given when it has a regex transformation", () => {
    const insertion = new Insertion({
      substitution: {
        find: /foo/g,
        replace: ["bar"],
      },
    });
    const transformed = insertion.transform("foo!");

    assert.equal(transformed, "bar!");
  });

  it("transforms the case of the next character when encountering a \\u or \\l flag", () => {
    const uInsertion = new Insertion({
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

    for (const [input, expected] of [
      ["foo!", "fOo!"],
      ["fOo!", "fOo!"],
      ["FOO!", "FOO!"],
    ])
      assert.equal(uInsertion.transform(input), expected, input);

    const lInsertion = new Insertion({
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

    for (const [input, expected] of [
      ["FOO!", "FOo!"],
      ["FOo!", "FOo!"],
      ["FoO!", "Foo!"],
      ["foo!", "foo!"],
    ])
      assert.equal(lInsertion.transform(input), expected, input);
  });

  it("transforms the case of all remaining characters when encountering a \\U or \\L flag, up until it sees a \\E flag", () => {
    const uInsertion = new Insertion({
      substitution: {
        find: /(.)(.*)/,
        replace: [{ backreference: 1 }, { escape: "U" }, { backreference: 2 }],
      },
    });

    for (const [input, expected] of [
      ["lorem ipsum!", "lOREM IPSUM!"],
      ["lOREM IPSUM!", "lOREM IPSUM!"],
      ["LOREM IPSUM!", "LOREM IPSUM!"],
    ])
      assert.equal(uInsertion.transform(input), expected, input);

    const ueInsertion = new Insertion({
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

    for (const [input, expected] of [
      ["lorem ipsum!", "lOREm ipsum!"],
      ["lOREm ipsum!", "lOREm ipsum!"],
      ["LOREM IPSUM!", "LOREM IPSUM!"],
    ])
      assert.equal(ueInsertion.transform(input), expected, input);

    const lInsertion = new Insertion({
      substitution: {
        find: /(.{4})(.)(.*)/,
        replace: [{ backreference: 1 }, { escape: "L" }, { backreference: 2 }, "WHAT"],
      },
    });

    assert.equal(lInsertion.transform("LOREM IPSUM!"), "LOREmwhat");

    const leInsertion = new Insertion({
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

    for (const [input, expected] of [
      ["LOREM IPSUM!", "LOREM IPSUM!"],
      ["CONSECUETUR", "ConsecuetuR"],
    ])
      assert.equal(leInsertion.transform(input), expected, input);
  });
});
