const { describe, beforeEach, afterEach, it } = require("node:test");
const assert = require("node:assert/strict");
const addExamples = require("../helpers/expansion-examples");
const { openSnippetEditor, closeSnippetEditor } = require("../helpers/snippet-editor");

describe("Placeholder and variable transformations", () => {
  let editor, Snippets, pressTab;
  beforeEach(async (t) => {
    ({ editor, Snippets, pressTab } = await openSnippetEditor(t));
    addExamples(Snippets, __filename, [
      "t12",
      "t13",
      "t14",
      "t15",
      "t16",
      "bannerCorrect",
      "bannerWrong",
      "choice",
      "t_simple_upcase",
      "t_simple_downcase",
      "t_simple_capitalize",
      "t_simple_camelcase",
      "t_simple_pascalcase",
      "t_simple_snakecase",
      "t_simple_kebabcase",
      "v_simple_upcase",
      "v_simple_pascalcase",
      "v_simple_snakecase",
    ]);
    Snippets.add(__filename, {
      ".source, .text": {
        "banner with generic comment delimiters": {
          prefix: "bannerGeneric",
          body: "$LINE_COMMENT $1\n$LINE_COMMENT ${1/./=/g}",
        },
      },
    });
  });
  afterEach(() => closeSnippetEditor(editor));

  describe("when the snippet contains tab stops with transformations", () => {
    it("transforms the text typed into the first tab stop before setting it in the transformed tab stop", async () => {
      editor.setText("t12");
      editor.setCursorScreenPosition([0, 3]);
      await pressTab();
      assert.equal(editor.getText(), "[b][/b]");
      await editor.whenGrammarSettled();
      editor.insertText("img src");
      assert.equal(editor.getText(), "[img src][/img]");
    });

    it("bundles the transform mutations along with the original manual mutation for the purposes of undo and redo", async () => {
      editor.setText("t12");
      editor.setCursorScreenPosition([0, 3]);
      await pressTab();
      editor.insertText("i");
      assert.equal(editor.getText(), "[i][/i]");

      editor.insertText("mg src");
      assert.equal(editor.getText(), "[img src][/img]");

      editor.undo();
      assert.equal(editor.getText(), "[i][/i]");

      editor.redo();
      assert.equal(editor.getText(), "[img src][/img]");
    });

    it("can pick the right insertion to use as the primary even if a transformed insertion occurs first in the snippet", async () => {
      editor.setText("t16");
      editor.setCursorScreenPosition([0, 3]);
      await pressTab();
      assert.equal(editor.lineTextForBufferRow(0), "& Q & q");
      assert.deepEqual(editor.getCursorBufferPosition().toArray(), [0, 7]);

      editor.insertText("rst");
      assert.equal(editor.lineTextForBufferRow(0), "& RST & rst");
    });

    it("silently ignores a tab stop without a non-transformed insertion to use as the primary", async () => {
      editor.setText("t15");
      editor.setCursorScreenPosition([0, 3]);
      await pressTab();
      editor.insertText("a");
      assert.equal(editor.lineTextForBufferRow(0), " & a");
      assert.deepEqual(editor.getCursorBufferPosition().toArray(), [0, 4]);
    });
  });

  describe("when the snippet contains mirrored tab stops and tab stops with transformations", () => {
    it("adds cursors for the mirrors but not the transformations", async () => {
      editor.setText("t13");
      editor.setCursorScreenPosition([0, 3]);
      await pressTab();
      assert.equal(editor.getCursors().length, 2);
      assert.equal(
        editor.getText(),
        `\
placeholder
PLACEHOLDER
\
`,
      );

      editor.insertText("foo");

      assert.equal(
        editor.getText(),
        `\
foo
FOO
foo\
`,
      );
    });
  });

  describe("when the snippet contains a transformation without a global flag", () => {
    it("should transform only the first character", async () => {
      editor.setText("bannerWrong");
      editor.setCursorScreenPosition([0, 11]);
      await pressTab();
      assert.equal(editor.getText(), "// \n// ");
      editor.insertText("TEST");
      assert.equal(editor.getText(), "// TEST\n// =EST");
    });
  });

  describe("when the snippet contains a transformation with a global flag", () => {
    it("should transform all characters", async () => {
      editor.setText("bannerCorrect");
      editor.setCursorScreenPosition([0, 13]);
      await pressTab();
      assert.equal(editor.getText(), "// \n// ");
      editor.insertText("TEST");
      assert.equal(editor.getText(), "// TEST\n// ====");
    });
  });

  describe("when the snippet contains generic line comment delimiter variables", () => {
    describe("and the document is JavaScript", () => {
      it("uses the right delimiters", async () => {
        editor.setText("bannerGeneric");
        editor.setCursorScreenPosition([0, 13]);
        await pressTab();
        assert.equal(editor.getText(), "// \n// ");
        editor.insertText("TEST");
        assert.equal(editor.getText(), "// TEST\n// ====");
      });

      describe("and the editor is indented", () => {
        it("traverses newlines properly", async () => {
          editor.setText("  bannerGeneric");
          editor.setCursorScreenPosition([0, 15]);
          await pressTab();
          assert.equal(editor.getText(), "  // \n  // ");
          editor.insertText("TEST");
          assert.equal(editor.getText(), "  // TEST\n  // ====");
        });
      });
    });

    describe("and the document is HTML", () => {
      beforeEach(async () => {
        await lumine.packages.activatePackage("language-html");
        lumine.grammars.assignLanguageMode(editor, "text.html.basic");
        await editor.whenGrammarSettled();
        editor.setText("");
      });

      it("falls back to an empty string, for HTML has no line comment", async () => {
        editor.setText("bannerGeneric");
        editor.setCursorScreenPosition([0, 13]);
        await pressTab();
        assert.equal(editor.getText(), " \n ");
        editor.insertText("TEST");
        assert.equal(editor.getText(), " TEST\n ====");
      });
    });

    describe("and the document is Python", () => {
      beforeEach(async () => {
        await lumine.packages.activatePackage("language-python");
        lumine.grammars.assignLanguageMode(editor, "source.python");
        await editor.whenGrammarSettled();
        editor.setText("");
      });
      it("uses the right delimiters", async () => {
        editor.setText("bannerGeneric");
        editor.setCursorScreenPosition([0, 13]);
        await pressTab();
        assert.equal(editor.getText(), "# \n# ");
        editor.insertText("TEST");
        assert.equal(editor.getText(), "# TEST\n# ====");
      });
    });
  });

  describe("when the snippet contains a transformation with a simple transform flag on a substitution", () => {
    let expectations = {
      upcase: `LOREM IPSUM DOLOR`,
      downcase: `lorem ipsum dolor`,
      capitalize: `Lorem Ipsum Dolor`,
      camelcase: "loremIpsumDolor",
      pascalcase: "LoremIpsumDolor",
      snakecase: "lorem_ipsum_dolor",
      kebabcase: "lorem-ipsum-dolor",
    };
    for (let [flag, expected] of Object.entries(expectations)) {
      it(`should transform ${flag} correctly`, async () => {
        let trigger = `t_simple_${flag}`;
        editor.setText(trigger);
        editor.setCursorScreenPosition([0, trigger.length]);
        await pressTab();
        editor.insertText("lorem Ipsum Dolor");
        assert.equal(editor.getText(), `lorem Ipsum Dolor ${expected}`);
      });
    }
  });

  describe("when the snippet contains a variable with a simple transform flag within a sed-style substitution", () => {
    let expectations = {
      upcase: "lorem IPSUM DOLOR",
      pascalcase: "lorem IpsumDolor",
      snakecase: "lorem ipsum_dolor",
    };
    for (let [flag, expected] of Object.entries(expectations)) {
      it(`should transform ${flag} correctly`, async () => {
        lumine.clipboard.write("lorem Ipsum Dolor");
        let trigger = `v_simple_${flag}`;
        editor.setText(trigger);
        editor.setCursorScreenPosition([0, trigger.length]);
        await pressTab();
        assert.equal(editor.getText(), `lorem Ipsum Dolor ${expected}`);
      });
    }
  });

  describe("when the snippet contains multiple tab stops, some with transformations and some without", () => {
    it("does not get confused", async () => {
      editor.setText("t14");
      editor.setCursorScreenPosition([0, 3]);
      await pressTab();
      assert.equal(editor.getCursors().length, 2);
      assert.equal(editor.getText(), "placeholder PLACEHOLDER  ANOTHER another ");
      await pressTab();
      assert.equal(editor.getCursors().length, 2);
      editor.insertText("FOO");
      assert.equal(editor.getText(), "placeholder PLACEHOLDER  FOO foo FOO");
    });
  });

  describe("when the snippet contains a tab stop with choices", () => {
    it("uses the first option as the placeholder", async () => {
      editor.setText("");
      editor.insertText("choice");
      await pressTab();

      assert.equal(editor.getText(), "one");
    });
  });
});
