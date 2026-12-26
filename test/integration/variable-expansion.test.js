const { describe, beforeEach, afterEach, it } = require("node:test");
const assert = require("node:assert/strict");
const { openSnippetEditor, closeSnippetEditor } = require("../helpers/snippet-editor");
const path = require("node:path");

describe("Variables in snippet expansions", () => {
  let editor, Snippets, pressTab;
  beforeEach(async (t) => {
    ({ editor, Snippets, pressTab } = await openSnippetEditor(t));
  });
  afterEach(() => closeSnippetEditor(editor));

  describe("when a snippet contains variables", () => {
    beforeEach(() => {
      lumine.grammars.assignLanguageMode(editor, "source.js");
      Snippets.add(
        __filename,
        {
          ".source.js": {
            "Uses TM_SELECTED_TEXT": {
              body: "lorem ipsum $TM_SELECTED_TEXT dolor sit amet",
              command: "test-command-tm-selected-text",
              prefix: "tmSelectedText",
            },
            "Uses CLIPBOARD": {
              body: "lorem ipsum $CLIPBOARD dolor sit amet",
              command: "test-command-clipboard",
            },
            "Transforms CLIPBOARD removing digits": {
              body: "lorem ipsum ${CLIPBOARD/\\d//g} dolor sit amet",
              command: "test-command-clipboard-transformed",
            },
            "Transforms CLIPBOARD with casing flags": {
              body: "lorem ipsum ${CLIPBOARD:/upcase} dolor sit amet\n${CLIPBOARD:/downcase}\n${CLIPBOARD:/camelcase}\n${CLIPBOARD:/pascalcase}\n${CLIPBOARD:/capitalize}",
              command: "test-command-clipboard-upcased",
            },
            "Transforms day, month, year": {
              body: "Today is $CURRENT_MONTH $CURRENT_DATE, $CURRENT_YEAR",
              command: "test-command-date",
            },
            "Transforms line numbers": {
              prefix: "ln",
              body: "line is $TM_LINE_NUMBER and index is $TM_LINE_INDEX",
            },
            "Transforms workspace name": {
              prefix: "wn",
              body: "the name of this project is $WORKSPACE_NAME",
            },
            "Gives random value": {
              prefix: "rndm",
              body: "random number is:\n$RANDOM",
            },
            "Gives random hex vallue": {
              prefix: "rndmhex",
              body: "random hex is:\n$RANDOM_HEX",
            },
            "Gives random UUID": {
              prefix: "rndmuuid",
              body: "random UUID is:\n$UUID",
            },
            "Gives file paths": {
              prefix: "fpath",
              body: "file paths:\n$TM_FILEPATH\n$TM_FILENAME\n$TM_FILENAME_BASE",
            },
          },
          ".text.html": {
            "wrap in tag": {
              command: "wrap-in-html-tag",
              body: "<${1:div}>${2:$TM_SELECTED_TEXT}</${1/[ ]+.*$//}>$0",
            },
          },
        },
        "test-package",
      );

      editor.setText("");
    });

    it("interpolates the variables into the snippet expansion", async () => {
      editor.insertText("(selected text)");
      editor.selectToBeginningOfLine();

      assert.equal(editor.getSelectedText(), "(selected text)");
      await lumine.commands.dispatch(editor.element, "test-package:test-command-tm-selected-text");
      assert.equal(editor.getText(), "lorem ipsum (selected text) dolor sit amet");
    });

    it("does not consider the tab trigger to be part of $TM_SELECTED_TEXT when a snippet is invoked via tab trigger", async () => {
      editor.insertText("tmSelectedText");
      await pressTab();

      assert.equal(editor.getText(), "lorem ipsum  dolor sit amet");
    });

    it("interpolates line number variables correctly", async () => {
      editor.insertText("ln");
      await pressTab();
      assert.equal(editor.getText(), "line is 1 and index is 0");
      editor.setText("");
      editor.insertText("\n\n\nln");
      await pressTab();
      let cursor = editor.getLastCursor();
      let lineText = editor.lineTextForBufferRow(cursor.getBufferRow());
      assert.equal(lineText, "line is 4 and index is 3");
    });

    it("interpolates WORKSPACE_NAME correctly", async () => {
      lumine.project.setPaths([path.join(__dirname, "../../spec/fixtures")]);
      editor.insertText("wn");
      await pressTab();
      assert.equal(editor.getText(), "the name of this project is fixtures");
    });

    it("interpolates date variables correctly", async () => {
      function pad(val) {
        let str = String(val);
        return str.length === 1 ? `0${str}` : str;
      }
      let now = new Date();
      let month = pad(now.getMonth() + 1);
      let day = pad(now.getDate());
      let year = now.getFullYear();

      let expected = `Today is ${month} ${day}, ${year}`;

      await lumine.commands.dispatch(editor.element, "test-package:test-command-date");
      assert.equal(editor.getText(), expected);
    });

    it("interpolates a CLIPBOARD variable into the snippet expansion", async () => {
      lumine.clipboard.write("(clipboard text)");
      await lumine.commands.dispatch(editor.element, "test-package:test-command-clipboard");
      assert.equal(editor.getText(), "lorem ipsum (clipboard text) dolor sit amet");
    });

    it("interpolates a transformed variable into the snippet expansion", async () => {
      lumine.clipboard.write("(clipboard 19283 text)");
      await lumine.commands.dispatch(
        editor.element,
        "test-package:test-command-clipboard-transformed",
      );
      assert.equal(editor.getText(), "lorem ipsum (clipboard  text) dolor sit amet");
    });

    it("interpolates an upcased variable", async () => {
      lumine.clipboard.write("(clipboard Text is Multiple words)");
      await lumine.commands.dispatch(editor.element, "test-package:test-command-clipboard-upcased");
      assert.equal(
        editor.lineTextForBufferRow(0),
        "lorem ipsum (CLIPBOARD TEXT IS MULTIPLE WORDS) dolor sit amet",
      );
      assert.equal(editor.lineTextForBufferRow(1), "(clipboard text is multiple words)");
      assert.equal(editor.lineTextForBufferRow(2), "clipboardTextIsMultipleWords");
      assert.equal(editor.lineTextForBufferRow(3), "ClipboardTextIsMultipleWords");
      // The /capitalize flag will only uppercase the first character, so none
      // of this clipboard value will be changed.
      assert.equal(editor.lineTextForBufferRow(4), "(clipboard Text is Multiple words)");
    });

    it("interpolates file path variables", async () => {
      editor.insertText("fpath");
      await pressTab();
      let filePath = editor.getPath();

      assert.deepEqual(editor.lineTextForBufferRow(0), "file paths:");
      assert.deepEqual(editor.lineTextForBufferRow(1), filePath);
      assert.deepEqual(editor.lineTextForBufferRow(2), "sample.js");
      assert.deepEqual(editor.lineTextForBufferRow(3), "sample");
    });

    for (const [name, trigger, pattern] of [
      ["RANDOM", "rndm", /^\d{6}$/],
      ["RANDOM_HEX", "rndmhex", /^[0-9a-f]{6}$/],
      ["UUID", "rndmuuid", /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i],
    ]) {
      it("expands " + name + " with a fresh value", async () => {
        async function expand() {
          editor.setText("");
          editor.insertText(trigger);
          await pressTab();
          if (name === "RANDOM") assert.equal(editor.lineTextForBufferRow(0), "random number is:");
          const value = editor.lineTextForBufferRow(1);
          assert.match(value, pattern);
          return value;
        }
        const first = await expand();
        const second = await expand();
        assert.notEqual(first, second);
      });
    }
    describe("and the command is invoked in an HTML document", () => {
      beforeEach(async () => {
        await lumine.packages.activatePackage("language-html");
        lumine.grammars.assignLanguageMode(editor, "text.html.basic");
        await editor.whenGrammarSettled();
        editor.setText("");
      });

      it("combines transformations and variable references", async () => {
        editor.insertText("lorem");
        editor.selectToBeginningOfLine();

        await lumine.commands.dispatch(editor.element, "test-package:wrap-in-html-tag");

        assert.equal(editor.getText(), `<div>lorem</div>`);

        editor.insertText('aside class="wat"');

        assert.equal(editor.getText(), '<aside class="wat">lorem</aside>');

        await pressTab();
        assert.deepEqual(editor.getSelectedText(), "lorem");
      });
    });
  });
});
