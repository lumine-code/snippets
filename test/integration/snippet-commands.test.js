const { describe, beforeEach, afterEach, it } = require("node:test");
const assert = require("node:assert/strict");
const { openSnippetEditor, closeSnippetEditor } = require("../helpers/snippet-editor");

describe("Snippet commands and availability", () => {
  let editor, Snippets, pressTab;
  beforeEach(async (t) => {
    ({ editor, Snippets, pressTab } = await openSnippetEditor(t));
  });
  afterEach(() => closeSnippetEditor(editor));

  describe("when a user snippet maps to a command", () => {
    beforeEach(() => {
      editor.setText("");
      Snippets.add(
        __filename,
        {
          ".source.js": {
            "some command snippet": {
              body: "lorem ipsum dolor $1 sit ${2:amet}$0",
              command: "some-command-snippet",
            },
            "another command snippet with a prefix": {
              prefix: "prfx",
              command: "command-with-prefix",
              body: "this had $0 a prefix",
            },
            "another snippet with neither command nor prefix": {
              body: "useless",
            },
            "another snippet with a malformed command name": {
              command: "i flout the RULES",
              body: "inconsiderate",
            },
          },
          ".source.python": {
            "some python command snippet": {
              body: "consecuetur $0 adipiscing",
              command: "some-python-command-snippet",
            },
          },
          ".source, .text": {
            "wrap in block comment": {
              body: "$BLOCK_COMMENT_START $TM_SELECTED_TEXT ${BLOCK_COMMENT_END}${0}",
              command: "wrap-in-block-comment",
            },
          },
          ".text.html": {
            "wrap in tag": {
              command: "wrap-in-html-tag",
              body: "<${1:div}>$0</${1/[ ]+.*$//}>",
            },
          },
        },
        "snippets",
      );
    });

    afterEach(() => {
      Snippets.clearSnippetsForPath(__filename);
    });

    it("registers the command", () => {
      assert.equal("snippets:some-command-snippet" in lumine.commands.registeredCommands, true);
    });

    it("parses only the selected command body", async (t) => {
      const parser = t.mock.method(Snippets, "getBodyParser");
      await lumine.commands.dispatch(editor.element, "snippets:some-command-snippet");
      assert.equal(parser.mock.callCount(), 1);
      assert.deepEqual(editor.getCursorBufferPosition().toArray(), [0, 18]);
      assert.equal(editor.getText(), "lorem ipsum dolor  sit amet");
    });

    it("complains about a malformed command name", () => {
      globalThis.assertCalledWith(lumine.notifications.addError, "Invalid snippet command name", {
        description:
          "Command names must be all lowercase and use hyphens between words instead of spaces.",
        detail:
          "Snippet: another snippet with a malformed command name\nCommand: i flout the RULES",
        dismissable: true,
      });
    });

    describe("and the command is invoked", () => {
      beforeEach(() => {
        editor.setText("");
      });

      it("expands the snippet when the scope matches", async () => {
        await lumine.commands.dispatch(editor.element, "snippets:some-command-snippet");
        let cursor = editor.getLastCursor();
        assert.deepEqual(cursor.getBufferPosition().toArray(), [0, 18]);

        assert.equal(editor.getText(), "lorem ipsum dolor  sit amet");
        editor.insertText("virus");
        assert.equal(editor.getText(), "lorem ipsum dolor virus sit amet");

        await pressTab();
        assert.deepEqual(editor.getSelectedBufferRange().serialize(), [
          [0, 28],
          [0, 32],
        ]);
      });

      it("expands the snippet even when a prefix is defined", async () => {
        await lumine.commands.dispatch(editor.element, "snippets:command-with-prefix");
        let cursor = editor.getLastCursor();
        assert.deepEqual(cursor.getBufferPosition().toArray(), [0, 9]);
        assert.equal(editor.getText(), "this had  a prefix");
      });

      it("does nothing when the scope does not match", async () => {
        await lumine.commands.dispatch(editor.element, "snippets:some-python-command-snippet");
        assert.equal(editor.getText(), "");
      });

      it("uses language-specific comment delimiters", async () => {
        editor.setText("something");
        editor.selectAll();
        await lumine.commands.dispatch(editor.element, "snippets:wrap-in-block-comment");
        assert.equal(editor.getText(), "/* something */");
      });
    });

    describe("and the command is invoked in an HTML document", () => {
      beforeEach(async () => {
        await lumine.packages.activatePackage("language-html");
        lumine.grammars.assignLanguageMode(editor, "text.html.basic");
        await editor.whenGrammarSettled();
        editor.setText("");
      });

      it("expands tab stops correctly", async () => {
        await lumine.commands.dispatch(editor.element, "snippets:wrap-in-html-tag");
        let cursor = editor.getLastCursor();
        assert.deepEqual(cursor.getBufferPosition().toArray(), [0, 4]);
        assert.deepEqual(editor.getSelectedText(), "div");

        editor.insertText('aside class="wat"');

        assert.equal(editor.getText(), '<aside class="wat"></aside>');

        await pressTab();
        assert.deepEqual(cursor.getBufferPosition().toArray(), [0, 19]);
      });

      it("uses language-specific comment delimiters", async () => {
        editor.setText("something");
        editor.selectAll();
        await lumine.commands.dispatch(editor.element, "snippets:wrap-in-block-comment");
        assert.equal(editor.getText(), "<!-- something -->");
      });
    });

    describe("and the command is invoked in a Python document", () => {
      beforeEach(async () => {
        await lumine.packages.activatePackage("language-python");
        lumine.grammars.assignLanguageMode(editor, "source.python");
        await editor.whenGrammarSettled();
        editor.setText("");
      });

      it("uses language-specific comment delimiters, or empty strings if those delimiters don't exist in Python", async () => {
        editor.setText("something");
        editor.selectAll();
        await lumine.commands.dispatch(editor.element, "snippets:wrap-in-block-comment");
        assert.equal(editor.getText(), " something ");
      });
    });
  });
  describe("when the 'snippets:available' command is triggered", () => {
    let availableSnippetsView = null;

    beforeEach(async () => {
      lumine.grammars.assignLanguageMode(editor, "source.js");
      Snippets.add(__filename, {
        ".source.js": {
          test: {
            prefix: "test",
            body: "${1:Test pass you will}, young ",
          },

          challenge: {
            prefix: "chal",
            body: "$1: ${2:To pass this challenge}",
          },
        },
      });

      delete Snippets.availableSnippetsView;

      await lumine.commands.dispatch(editor.getElement(), "snippets:available");

      await conditionPromise(() => lumine.workspace.getModalPanels().length === 1);

      availableSnippetsView = lumine.workspace.getModalPanels()[0].getItem();
    });

    it("renders a select list of all available snippets", () => {
      assert.equal(Snippets.parsedSnippetsById.size, 0);
      assert.equal(availableSnippetsView.selectList.getSelectedItem().prefix, "test");
      assert.equal(availableSnippetsView.selectList.getSelectedItem().name, "test");
      assert.equal(
        availableSnippetsView.selectList.getSelectedItem().bodyText,
        "${1:Test pass you will}, young ",
      );

      availableSnippetsView.selectList.selectNext();

      assert.equal(availableSnippetsView.selectList.getSelectedItem().prefix, "chal");
      assert.equal(availableSnippetsView.selectList.getSelectedItem().name, "challenge");
      assert.equal(
        availableSnippetsView.selectList.getSelectedItem().bodyText,
        "$1: ${2:To pass this challenge}",
      );
    });

    it("writes the selected snippet to the editor as snippet", async () => {
      await availableSnippetsView.selectList.confirmSelection();

      assert.deepEqual(editor.getCursorScreenPosition().toArray(), [0, 18]);
      assert.equal(editor.getSelectedText(), "Test pass you will");
      assert.equal(
        editor.lineTextForBufferRow(0),
        "Test pass you will, young var quicksort = function () {",
      );
    });

    it("keeps the captured editor available for repeated insertions until the list hides", async (testContext) => {
      const list = availableSnippetsView.selectList;
      const insert = testContext.mock.method(Snippets, "insert");
      await list.runAction("select-list:toggle-keep-open");

      await list.confirmSelection();
      await list.confirmSelection();

      assert.equal(insert.mock.callCount(), 2);
      assert.equal(
        globalThis.callArgs(insert).every(([, target]) => target === editor),
        true,
      );
      assert.equal(availableSnippetsView.editor, editor);
      assert.equal(availableSnippetsView.selectListHost.isVisible(), true);
      availableSnippetsView.cancel();
      assert.equal(availableSnippetsView.editor, null);
      assert.equal(availableSnippetsView.editorDestroySubscription, null);
    });

    it("closes an empty list even in keep-open mode", async () => {
      const list = availableSnippetsView.selectList;
      await list.runAction("select-list:toggle-keep-open");
      await list.setItems([]);

      await list.confirmSelection();

      assert.equal(availableSnippetsView.selectListHost.isVisible(), false);
      assert.equal(availableSnippetsView.editor, null);
    });

    it("closes the dialog when triggered again", async () => {
      await lumine.commands.dispatch(availableSnippetsView.element, "snippets:available");
      assert.equal(
        lumine.workspace.getModalPanels().filter((panel) => panel.isVisible()).length,
        0,
      );
    });
  });
});
