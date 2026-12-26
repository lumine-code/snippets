const { describe, beforeEach, afterEach, it } = require("node:test");
const assert = require("node:assert/strict");
const path = require("path");
const temp = require("@lumine-code/fs-temp").track();
const { TextEditor, Disposable } = require("lumine");
const crypto = require("crypto");

const SUPPORTS_UUID = "randomUUID" in crypto && typeof crypto.randomUUID === "function";

describe("Snippets extension", () => {
  // Processing fixtures use a real grammar; None deliberately disables this package.
  beforeEach(async () => {
    await lumine.packages.activatePackage("language-text");
  });

  let editorElement, editor, languageMode, Snippets, expansionRequests;

  const simulateTabKeyEvent = async (param) => {
    if (param == null) {
      param = {};
    }
    const { shift } = param;
    const event = lumine.keymaps.constructor.buildKeydownEvent("tab", {
      shift,
      target: editorElement,
    });
    const before = expansionRequests.length;
    lumine.keymaps.handleKeyboardEvent(event);
    await Promise.all(expansionRequests.slice(before));
    await editor.whenGrammarSettled();
  };

  beforeEach(async (testContext) => {
    await lumine.packages.deactivatePackage("snippets");
    Snippets = require("../../lib/snippets");
    if (lumine.notifications != null) {
      testContext.mock.method(lumine.notifications, "addError", () => {});
    }
    testContext.mock.method(Snippets, "loadAll", () => {});
    testContext.mock.method(Snippets, "getUserSnippetsPath", () => "");
    testContext.mock.method(Snippets, "watchUserSnippets", (callback) =>
      callback(new Disposable()),
    );

    await lumine.workspace.open(path.join(__dirname, "../../spec", "fixtures", "sample.js"));
    await lumine.packages.activatePackage("language-javascript");
    await lumine.packages.activatePackage("language-python");
    await lumine.packages.activatePackage("language-html");
    await lumine.packages.activatePackage("snippets");

    editor = lumine.workspace.getActiveTextEditor();
    editorElement = lumine.views.getView(editor);
    languageMode = editor.getBuffer().getLanguageMode();
    await languageMode.ready;
    Snippets = lumine.packages.getActivePackage("snippets").mainModule;
    expansionRequests = [];
    const expand = Snippets.expandSnippetsUnderCursors;
    testContext.mock.method(Snippets, "expandSnippetsUnderCursors", function (...args) {
      const result = expand.apply(this, args);
      expansionRequests.push(result);
      return result;
    });
  });

  afterEach(async () => {
    if (languageMode) {
      await editor.whenGrammarSettled();
    }
    editor.destroy();
    await lumine.packages.deactivatePackage("snippets");
  });

  describe("provideSnippets interface", () => {
    let snippetsInterface = null;

    beforeEach(() => {
      snippetsInterface = Snippets.provideSnippets();
    });

    describe("bundledSnippetsLoaded", () => {
      it("indicates the loaded state of the bundled snippets", () => {
        assert.equal(snippetsInterface.bundledSnippetsLoaded(), false);
        Snippets.doneLoading();
        assert.equal(snippetsInterface.bundledSnippetsLoaded(), true);
      });

      it("isolates readiness and its subscriptions across activations", async (testContext) => {
        assert.equal(snippetsInterface.bundledSnippetsLoaded(), false);
        Snippets.doneLoading();
        assert.equal(snippetsInterface.bundledSnippetsLoaded(), true);

        const retiredCallback = testContext.mock.fn();
        const retiredSubscription = snippetsInterface.onDidLoadSnippets(retiredCallback);
        await lumine.packages.deactivatePackage("snippets");
        const { mainModule } = await lumine.packages.activatePackage("snippets");

        const staleSubscription = snippetsInterface.onDidLoadSnippets(retiredCallback);
        const currentService = mainModule.provideSnippets();
        const currentCallback = testContext.mock.fn();
        const currentSubscription = currentService.onDidLoadSnippets(currentCallback);
        try {
          assert.equal(currentService.bundledSnippetsLoaded(), false);
          mainModule.doneLoading();
          assert.equal(currentService.bundledSnippetsLoaded(), true);
          assert.equal(currentCallback.mock.callCount(), 1);
          assert.equal(snippetsInterface.bundledSnippetsLoaded(), false);
          assert.equal(retiredCallback.mock.callCount(), 0);
        } finally {
          retiredSubscription.dispose();
          staleSubscription.dispose();
          currentSubscription.dispose();
        }
      });
    });

    describe("insertSnippet", () => {
      it("can insert a snippet", async () => {
        editor.setSelectedBufferRange([
          [0, 4],
          [0, 13],
        ]);
        await snippetsInterface.insertSnippet("hello ${1:world}", editor);
        assert.equal(editor.lineTextForBufferRow(0), "var hello world = function () {");
      });

      it("indents the lines of a multi-line snippet to match where it lands", async () => {
        editor.setText("  start\n");
        editor.setCursorBufferPosition([0, 7]);
        await snippetsInterface.insertSnippet("\nsecond\nthird", editor);
        assert.equal(editor.lineTextForBufferRow(1), "  second");
        assert.equal(editor.lineTextForBufferRow(2), "  third");
      });

      it("inserts a snippet exactly as written when indentation is not adjusted", async () => {
        editor.setText("  start\n");
        editor.setCursorBufferPosition([0, 7]);
        // A language server sending LSP `insertTextMode: asIs` has already
        // decided what the text should look like.
        await snippetsInterface.insertSnippet("\nsecond\nthird", editor, undefined, {
          adjustIndentation: false,
        });
        assert.equal(editor.lineTextForBufferRow(1), "second");
        assert.equal(editor.lineTextForBufferRow(2), "third");
      });

      it("awaits the clipboard when resolving a CLIPBOARD variable", async (testContext) => {
        testContext.mock.method(lumine.clipboard, "read", () => Promise.resolve("async clipboard"));
        editor.setText("");

        await snippetsInterface.insertSnippet("value: $CLIPBOARD", editor);

        assert.equal(editor.getText(), "value: async clipboard");
      });

      it("rejects newer edits while the clipboard is pending after accepted input settles", async (testContext) => {
        editor.setText("");
        const input = Promise.withResolvers();
        const clipboard = Promise.withResolvers();
        const responses = [true, false];
        testContext.mock.method(editor, "hasPendingIndentation", () => responses.shift());
        testContext.mock.method(editor, "whenPendingTextInputSettled", () => input.promise);
        testContext.mock.method(lumine.clipboard, "read", () => clipboard.promise);
        const insertion = snippetsInterface.insertSnippet("value: $CLIPBOARD", editor);
        input.resolve(true);
        await new Promise(setImmediate);
        await editor.insertText("newer input");
        clipboard.resolve("stale clipboard");
        await insertion;
        assert.equal(editor.getText(), "newer input");
      });
    });
  });

  it("returns false for snippetToExpandUnderCursor if getSnippets returns {}", () => {
    const snippets = lumine.packages.getActivePackage("snippets").mainModule;
    assert.deepEqual(snippets.snippetToExpandUnderCursor(editor), false);
  });

  it("ignores invalid snippets in the config", (testContext) => {
    const snippets = lumine.packages.getActivePackage("snippets").mainModule;

    let invalidSnippets = null;
    testContext.mock.method(snippets.selectorStore, "getPropertyValue", () => invalidSnippets);
    assert.deepEqual(snippets.getSnippets(editor), {});

    invalidSnippets = "test";
    assert.deepEqual(snippets.getSnippets(editor), {});

    invalidSnippets = [];
    assert.deepEqual(snippets.getSnippets(editor), {});

    invalidSnippets = 3;
    assert.deepEqual(snippets.getSnippets(editor), {});

    invalidSnippets = { a: null };
    assert.deepEqual(snippets.getSnippets(editor), {});
  });

  describe("when null snippets are present", () => {
    beforeEach(() =>
      Snippets.add(__filename, {
        ".source.js": {
          "some snippet": {
            prefix: "t1",
            body: "this is a test",
          },
        },

        ".source.js .nope": {
          "some snippet": {
            prefix: "t1",
            body: null,
          },
        },
      }),
    );

    it("overrides the less-specific defined snippet", () => {
      const snippets = Snippets.provideSnippets();
      assert.ok(snippets.snippetsForScopes([".source.js"])["t1"]);
      assert.ok(!snippets.snippetsForScopes([".source.js .nope.not-today"])["t1"]);
    });
  });

  describe("when 'tab' is triggered on the editor", () => {
    beforeEach(() => {
      Snippets.add(__filename, {
        ".source.js": {
          "without tab stops": {
            prefix: "t1",
            body: "this is a test",
          },

          "with only an end tab stop": {
            prefix: "t1a",
            body: "something $0 strange",
          },

          "overlapping prefix": {
            prefix: "tt1",
            body: "this is another test",
          },

          "special chars": {
            prefix: "@unique",
            body: "@unique see",
          },

          "tab stops": {
            prefix: "t2",
            body: `\
go here next:($2) and finally go here:($0)
go here first:($1)
\
`,
          },

          "indented second line": {
            prefix: "t3",
            body: `\
line 1
\tline 2$1
$2\
`,
          },

          "multiline with indented placeholder tabstop": {
            prefix: "t4",
            body: `\
line \${1:1}
  \${2:body...}\
`,
          },

          "multiline starting with tabstop": {
            prefix: "t4b",
            body: `\
$1 = line 1 {
  line 2
}\
`,
          },

          "nested tab stops": {
            prefix: "t5",
            body: '${1:"${2:key}"}: ${3:value}',
          },

          "caused problems with undo": {
            prefix: "t6",
            body: `\
first line$1
\${2:placeholder ending second line}\
`,
          },

          "tab stops at beginning and then end of snippet": {
            prefix: "t6b",
            body: "$1expanded$0",
          },

          "tab stops at end and then beginning of snippet": {
            prefix: "t6c",
            body: "$0expanded$1",
          },

          "contains empty lines": {
            prefix: "t7",
            body: `\
first line $1


fourth line after blanks $2\
`,
          },
          "with/without placeholder": {
            prefix: "t8",
            body: `\
with placeholder \${1:test}
without placeholder \${2}\
`,
          },

          "multi-caret": {
            prefix: "t9",
            body: `\
with placeholder \${1:test}
without placeholder $1\
`,
          },

          "multi-caret-multi-tabstop": {
            prefix: "t9b",
            body: `\
with placeholder \${1:test}
without placeholder $1
second tabstop $2
third tabstop $3\
`,
          },

          "large indices": {
            prefix: "t10",
            body: "hello${10} ${11:large} indices${1}",
          },

          "no body": {
            prefix: "bad1",
          },

          "number body": {
            prefix: "bad2",
            body: 100,
          },

          "many tabstops": {
            prefix: "t11",
            body: "$0one${1} ${2:two} three${3}",
          },

          "simple transform": {
            prefix: "t12",
            body: "[${1:b}][/${1/[ ]+.*$//}]",
          },
          "transform with non-transforming mirrors": {
            prefix: "t13",
            body: "${1:placeholder}\n${1/(.)/\\u$1/g}\n$1",
          },
          "multiple tab stops, some with transforms and some without": {
            prefix: "t14",
            body: "${1:placeholder} ${1/(.)/\\u$1/g} $1 ${2:ANOTHER} ${2/^(.*)$/\\L$1/} $2",
          },
          "has a transformed tab stop without a corresponding ordinary tab stop": {
            prefix: "t15",
            body: "${1/(.)/\\u$1/g} & $2",
          },
          "has a transformed tab stop that occurs before the corresponding ordinary tab stop": {
            prefix: "t16",
            body: "& ${1/(.)/\\u$1/g} & ${1:q}",
          },
          "has a placeholder that mirrors another tab stop's content": {
            prefix: "t17",
            body: "$4console.${3:log}('${2:uh $1}', $1);$0",
          },
          "has a transformed tab stop such that it is possible to move the cursor between the ordinary tab stop and its transformed version without an intermediate step":
            {
              prefix: "t18",
              body: "// $1\n// ${1/./=/g}",
            },
          "has two tab stops adjacent to one another": {
            prefix: "t19",
            body: "${2:bar}${3:baz}",
          },
          "has several adjacent tab stops, one of which has a placeholder with reference to another tab stop at its edge":
            {
              prefix: "t20",
              body: "${1:foo}${2:bar}${3:baz $1}$4",
            },
          "banner without global flag": {
            prefix: "bannerWrong",
            body: "// $1\n// ${1/./=/}",
          },
          "banner with globalFlag": {
            prefix: "bannerCorrect",
            body: "// $1\n// ${1/./=/g}",
          },
          "transform with simple flag on replacement (upcase)": {
            prefix: "t_simple_upcase",
            body: "$1 ${1/(.*)/${1:/upcase}/}",
          },
          "transform with simple flag on replacement (downcase)": {
            prefix: "t_simple_downcase",
            body: "$1 ${1/(.*)/${1:/downcase}/}",
          },
          "transform with simple flag on replacement (capitalize)": {
            prefix: "t_simple_capitalize",
            body: "$1 ${1/(.*)/${1:/capitalize}/}",
          },
          "transform with simple flag on replacement (camelcase)": {
            prefix: "t_simple_camelcase",
            body: "$1 ${1/(.*)/${1:/camelcase}/}",
          },
          "transform with simple flag on replacement (pascalcase)": {
            prefix: "t_simple_pascalcase",
            body: "$1 ${1/(.*)/${1:/pascalcase}/}",
          },
          "transform with simple flag on replacement (snakecase)": {
            prefix: "t_simple_snakecase",
            body: "$1 ${1/(.*)/${1:/snakecase}/}",
          },
          "transform with simple flag on replacement (kebabcase)": {
            prefix: "t_simple_kebabcase",
            body: "$1 ${1/(.*)/${1:/kebabcase}/}",
          },
          "variable reference with simple flag on replacement (upcase)": {
            prefix: "v_simple_upcase",
            body: "$CLIPBOARD ${CLIPBOARD/(\\S*)(.*)/${1}${2:/upcase}/}$0",
          },
          "variable reference with simple flag on replacement (pascal)": {
            prefix: "v_simple_pascalcase",
            body: "$CLIPBOARD ${CLIPBOARD/(\\S*)(.*)/${1} ${2:/pascalcase}/}$0",
          },
          "variable reference with simple flag on replacement (snakecase)": {
            prefix: "v_simple_snakecase",
            body: "$CLIPBOARD ${CLIPBOARD/(\\S*)(.*)/${1} ${2:/snakecase}/}$0",
          },
          "TM iftext but no elsetext": {
            prefix: "ifelse1",
            body: "$1 ${1/(wat)/(?1:hey:)/}",
          },
          "TM elsetext but no iftext": {
            prefix: "ifelse2",
            body: "$1 ${1/(?:(wat)|^.*$)$/(?1::hey)/}",
          },
          "TM both iftext and elsetext": {
            prefix: "ifelse3",
            body: "$1 ${1/^\\w+\\s(?:(wat)|\\w*?)$/(?1:Y:N)/}",
          },
          "VS iftext but no elsetext": {
            prefix: "vsifelse1",
            body: "$1 ${1/(?:(wat)|^.*?$)/${1:+WAT}/}",
          },
          "VS elsetext but no iftext": {
            prefix: "vsifelse2",
            body: "$1 ${1/(?:(wat)|^.*?$)/${1:-nah}/}",
          },
          "VS elsetext but no iftext (alt)": {
            prefix: "vsifelse2a",
            body: "$1 ${1/(?:(wat)|^.*?$)/${1:nah}/}",
          },
          "VS both iftext and elsetext": {
            prefix: "vsifelse3",
            body: "$1 ${1/(?:(wat)|^.*?$)/${1:?WAT:nah}/}",
          },
          "choice syntax": {
            prefix: "choice",
            body: "${1|one, two, three|}",
          },
        },
      });

      Snippets.add(__filename, {
        ".source, .text": {
          "banner with generic comment delimiters": {
            prefix: "bannerGeneric",
            body: "$LINE_COMMENT $1\n$LINE_COMMENT ${1/./=/g}",
          },
        },
      });
    });

    it("parses snippets once, reusing cached ones on subsequent queries", async (testContext) => {
      testContext.mock.method(Snippets, "getBodyParser");

      editor.insertText("t1");
      await simulateTabKeyEvent();

      assert.ok(Snippets.getBodyParser.mock.callCount() > 0);
      assert.equal(editor.lineTextForBufferRow(0), "this is a testvar quicksort = function () {");
      assert.deepEqual(editor.getCursorScreenPosition().toArray(), [0, 14]);

      Snippets.getBodyParser.mock.resetCalls();

      editor.setText("");
      editor.insertText("t1");
      await simulateTabKeyEvent();

      assert.equal(Snippets.getBodyParser.mock.callCount(), 0);
      assert.equal(editor.lineTextForBufferRow(0), "this is a test");
      assert.deepEqual(editor.getCursorScreenPosition().toArray(), [0, 14]);

      Snippets.getBodyParser.mock.resetCalls();

      Snippets.add(__filename, {
        ".source.js": {
          "invalidate previous snippet": {
            prefix: "t1",
            body: "new snippet",
          },
        },
      });

      editor.setText("");
      editor.insertText("t1");
      await simulateTabKeyEvent();

      assert.ok(Snippets.getBodyParser.mock.callCount() > 0);
      assert.equal(editor.lineTextForBufferRow(0), "new snippet");
      assert.deepEqual(editor.getCursorScreenPosition().toArray(), [0, 11]);
    });

    describe("when the snippet body is invalid or missing", () => {
      it("does not register the snippet", async () => {
        editor.setText("");
        editor.insertText("bad1");
        await lumine.commands.dispatch(editorElement, "snippets:expand");
        assert.equal(editor.getText(), "bad1");

        editor.setText("");
        editor.setText("bad2");
        await lumine.commands.dispatch(editorElement, "snippets:expand");
        assert.equal(editor.getText(), "bad2");
      });
    });

    describe("when the letters preceding the cursor trigger a snippet", () => {
      describe("when the snippet contains no tab stops", () => {
        it("replaces the prefix with the snippet text and places the cursor at its end", async () => {
          editor.insertText("t1");
          assert.deepEqual(editor.getCursorScreenPosition().toArray(), [0, 2]);

          await simulateTabKeyEvent();
          assert.equal(
            editor.lineTextForBufferRow(0),
            "this is a testvar quicksort = function () {",
          );
          assert.deepEqual(editor.getCursorScreenPosition().toArray(), [0, 14]);
        });

        it("inserts a real tab the next time a tab is pressed after the snippet is expanded", async () => {
          editor.insertText("t1");
          await simulateTabKeyEvent();
          assert.equal(
            editor.lineTextForBufferRow(0),
            "this is a testvar quicksort = function () {",
          );
          await simulateTabKeyEvent();
          assert.equal(
            editor.lineTextForBufferRow(0),
            "this is a test  var quicksort = function () {",
          );
        });
      });

      describe("when the snippet contains tab stops", () => {
        it("places the cursor at the first tab-stop, and moves the cursor in response to 'next-tab-stop' events", async () => {
          const markerCountBefore = editor.getMarkerCount();
          editor.setCursorScreenPosition([2, 0]);
          editor.insertText("t2");
          await simulateTabKeyEvent();
          assert.equal(editor.lineTextForBufferRow(2), "go here next:() and finally go here:()");
          assert.equal(editor.lineTextForBufferRow(3), "go here first:()");
          assert.equal(editor.lineTextForBufferRow(4), "    if (items.length <= 1) return items;");
          assert.deepEqual(editor.getSelectedBufferRange().serialize(), [
            [3, 15],
            [3, 15],
          ]);

          await simulateTabKeyEvent();
          assert.deepEqual(editor.getSelectedBufferRange().serialize(), [
            [2, 14],
            [2, 14],
          ]);
          editor.insertText("abc");

          await simulateTabKeyEvent();
          assert.deepEqual(editor.getSelectedBufferRange().serialize(), [
            [2, 40],
            [2, 40],
          ]);

          // tab backwards
          await simulateTabKeyEvent({ shift: true });
          assert.deepEqual(editor.getSelectedBufferRange().serialize(), [
            [2, 14],
            [2, 17],
          ]); // should highlight text typed at tab stop

          await simulateTabKeyEvent({ shift: true });
          assert.deepEqual(editor.getSelectedBufferRange().serialize(), [
            [3, 15],
            [3, 15],
          ]);

          // shift-tab on first tab-stop does nothing
          await simulateTabKeyEvent({ shift: true });
          assert.deepEqual(editor.getCursorScreenPosition().toArray(), [3, 15]);

          // tab through all tab stops, then tab on last stop to terminate snippet
          await simulateTabKeyEvent();
          await simulateTabKeyEvent();
          await simulateTabKeyEvent();
          assert.equal(
            editor.lineTextForBufferRow(2),
            "go here next:(abc) and finally go here:(  )",
          );
          assert.equal(editor.getMarkerCount(), markerCountBefore);
        });

        describe("when tab stops are nested", () => {
          it("destroys the inner tab stop if the outer tab stop is modified", async () => {
            editor.setText("");
            editor.insertText("t5");
            await lumine.commands.dispatch(editorElement, "snippets:expand");
            assert.equal(editor.lineTextForBufferRow(0), '"key": value');
            assert.deepEqual(editor.getSelectedBufferRange().serialize(), [
              [0, 0],
              [0, 5],
            ]);
            editor.insertText("foo");
            await simulateTabKeyEvent();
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
            await simulateTabKeyEvent();

            assert.equal(editor.lineTextForBufferRow(0), "something  strange");
            assert.deepEqual(editor.getCursorBufferPosition().toArray(), [0, 10]);

            await simulateTabKeyEvent();
            assert.equal(editor.lineTextForBufferRow(0), "something    strange");
            assert.deepEqual(editor.getCursorBufferPosition().toArray(), [0, 12]);
          });
        });

        describe("when tab stops are separated by blank lines", () => {
          it("correctly places the tab stops (regression)", async () => {
            editor.setText("");
            editor.insertText("t7");
            await lumine.commands.dispatch(editorElement, "snippets:expand");
            await lumine.commands.dispatch(editorElement, "snippets:next-tab-stop");
            assert.deepEqual(editor.getCursorBufferPosition().toArray(), [3, 25]);
          });
        });

        describe("when the cursor is moved beyond the bounds of the current tab stop", () => {
          it("terminates the snippet", async () => {
            editor.setCursorScreenPosition([2, 0]);
            editor.insertText("t2");
            await simulateTabKeyEvent();

            editor.moveUp();
            editor.moveLeft();
            await simulateTabKeyEvent();

            assert.equal(
              editor.lineTextForBufferRow(2),
              "go here next:(  ) and finally go here:()",
            );
            assert.deepEqual(editor.getCursorBufferPosition().toArray(), [2, 16]);

            // test we can terminate with shift-tab
            editor.setCursorScreenPosition([4, 0]);
            editor.insertText("t2");
            await simulateTabKeyEvent();
            await simulateTabKeyEvent();

            editor.moveRight();
            await simulateTabKeyEvent({ shift: true });
            assert.deepEqual(editor.getCursorBufferPosition().toArray(), [4, 15]);
          });
        });

        describe("when the cursor is moved within the bounds of the current tab stop", () => {
          it("should not terminate the snippet", async () => {
            editor.setCursorScreenPosition([0, 0]);
            editor.insertText("t8");
            await simulateTabKeyEvent();

            assert.equal(editor.lineTextForBufferRow(0), "with placeholder test");
            editor.moveRight();
            editor.moveLeft();
            editor.insertText("foo");
            assert.equal(editor.lineTextForBufferRow(0), "with placeholder tesfoot");

            await simulateTabKeyEvent();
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
            await simulateTabKeyEvent();

            assert.equal(editor.lineTextForBufferRow(0), "with placeholder test");
            editor.moveRight();
            editor.backspace();
            editor.insertText("foo");
            assert.equal(editor.lineTextForBufferRow(0), "with placeholder tesfoo");

            await simulateTabKeyEvent();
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

      describe("when the snippet contains hard tabs", () => {
        describe("when the edit session is in soft-tabs mode", () => {
          it("translates hard tabs in the snippet to the appropriate number of spaces", async () => {
            assert.ok(editor.getSoftTabs());
            editor.insertText("t3");
            await simulateTabKeyEvent();
            assert.equal(editor.lineTextForBufferRow(1), "  line 2");
            assert.deepEqual(editor.getCursorBufferPosition().toArray(), [1, 8]);
          });
        });

        describe("when the edit session is in hard-tabs mode", () => {
          it("inserts hard tabs in the snippet directly", async () => {
            editor.setSoftTabs(false);
            editor.insertText("t3");
            await simulateTabKeyEvent();
            assert.equal(editor.lineTextForBufferRow(1), "\tline 2");
            assert.deepEqual(editor.getCursorBufferPosition().toArray(), [1, 7]);
          });
        });
      });

      describe("when the snippet prefix is indented", () => {
        describe("when the snippet spans a single line", () => {
          it("does not indent the next line", async () => {
            editor.setCursorScreenPosition([2, Infinity]);
            editor.insertText(" t1");
            await lumine.commands.dispatch(editorElement, "snippets:expand");
            assert.equal(
              editor.lineTextForBufferRow(3),
              "    var pivot = items.shift(), current, left = [], right = [];",
            );
          });
        });

        describe("when the snippet spans multiple lines", () => {
          it("indents the subsequent lines of the snippet to be even with the start of the first line", async () => {
            assert.ok(editor.getSoftTabs());
            editor.setCursorScreenPosition([2, Infinity]);
            editor.insertText(" t3");
            await lumine.commands.dispatch(editorElement, "snippets:expand");
            assert.equal(
              editor.lineTextForBufferRow(2),
              "    if (items.length <= 1) return items; line 1",
            );
            assert.equal(editor.lineTextForBufferRow(3), "      line 2");
            assert.deepEqual(editor.getCursorBufferPosition().toArray(), [3, 12]);
          });
        });
      });

      describe("when the snippet spans multiple lines", () => {
        beforeEach(async () => {
          editor.update({ autoIndent: true });
          // editor.update() returns a Promise that never gets resolved, so we
          // need to return undefined to avoid a timeout in the spec.
          // TODO: Figure out why `editor.update({autoIndent: true})` never gets resolved.
        });

        it("places tab stops correctly", async () => {
          assert.ok(editor.getSoftTabs());
          editor.setCursorScreenPosition([2, Infinity]);
          editor.insertText(" t3");
          await lumine.commands.dispatch(editorElement, "snippets:expand");
          assert.deepEqual(editor.getCursorBufferPosition().toArray(), [3, 12]);
          await lumine.commands.dispatch(editorElement, "snippets:next-tab-stop");
          assert.deepEqual(editor.getCursorBufferPosition().toArray(), [4, 4]);
        });

        it("indents the subsequent lines of the snippet based on the indent level before the snippet is inserted", async () => {
          editor.setCursorScreenPosition([2, Infinity]);
          editor.insertNewline();
          await editor.whenGrammarSettled();
          editor.insertText("t4b");
          await editor.whenGrammarSettled();
          await lumine.commands.dispatch(editorElement, "snippets:expand");

          assert.equal(editor.lineTextForBufferRow(3), "     = line 1 {"); // 4 + 1 spaces (because the tab stop is invisible)
          assert.equal(editor.lineTextForBufferRow(4), "      line 2");
          assert.equal(editor.lineTextForBufferRow(5), "    }");
          assert.deepEqual(editor.getCursorBufferPosition().toArray(), [3, 4]);
        });

        it("does not change the relative positioning of the tab stops when inserted multiple times", async () => {
          editor.setCursorScreenPosition([2, Infinity]);
          editor.insertNewline();
          await editor.whenGrammarSettled();
          editor.insertText("t4");
          await editor.whenGrammarSettled();
          await lumine.commands.dispatch(editorElement, "snippets:expand");

          assert.deepEqual(editor.getSelectedBufferRange().serialize(), [
            [3, 9],
            [3, 10],
          ]);
          await lumine.commands.dispatch(editorElement, "snippets:next-tab-stop");
          assert.deepEqual(editor.getSelectedBufferRange().serialize(), [
            [4, 6],
            [4, 13],
          ]);

          editor.insertText("t4");
          await editor.whenGrammarSettled();
          await lumine.commands.dispatch(editorElement, "snippets:expand");

          assert.deepEqual(editor.getSelectedBufferRange().serialize(), [
            [4, 11],
            [4, 12],
          ]);
          await lumine.commands.dispatch(editorElement, "snippets:next-tab-stop");
          assert.deepEqual(editor.getSelectedBufferRange().serialize(), [
            [5, 8],
            [5, 15],
          ]);

          editor.setText(""); // Clear editor
          await editor.whenGrammarSettled();
          editor.insertText("t4");
          await editor.whenGrammarSettled();
          await lumine.commands.dispatch(editorElement, "snippets:expand");

          assert.deepEqual(editor.getSelectedBufferRange().serialize(), [
            [0, 5],
            [0, 6],
          ]);
          await lumine.commands.dispatch(editorElement, "snippets:next-tab-stop");
          assert.deepEqual(editor.getSelectedBufferRange().serialize(), [
            [1, 2],
            [1, 9],
          ]);
        });
      });

      describe("when multiple snippets match the prefix", () => {
        it("expands the snippet that is the longest match for the prefix", async () => {
          editor.insertText("t113");
          await editor.whenGrammarSettled();
          assert.deepEqual(editor.getCursorScreenPosition().toArray(), [0, 4]);

          await simulateTabKeyEvent();
          assert.equal(editor.lineTextForBufferRow(0), "t113  var quicksort = function () {");
          assert.deepEqual(editor.getCursorScreenPosition().toArray(), [0, 6]);

          editor.undo();
          editor.undo();

          editor.insertText("tt1");
          await editor.whenGrammarSettled();
          assert.deepEqual(editor.getCursorScreenPosition().toArray(), [0, 3]);

          await simulateTabKeyEvent();
          assert.equal(
            editor.lineTextForBufferRow(0),
            "this is another testvar quicksort = function () {",
          );
          assert.deepEqual(editor.getCursorScreenPosition().toArray(), [0, 20]);

          editor.undo();
          editor.undo();
          await editor.whenGrammarSettled();

          editor.insertText("@t1");
          await editor.whenGrammarSettled();
          assert.deepEqual(editor.getCursorScreenPosition().toArray(), [0, 3]);

          await simulateTabKeyEvent();
          assert.equal(
            editor.lineTextForBufferRow(0),
            "@this is a testvar quicksort = function () {",
          );
          assert.deepEqual(editor.getCursorScreenPosition().toArray(), [0, 15]);
        });
      });
    });

    describe("when the word preceding the cursor ends with a snippet prefix", () => {
      it("inserts a tab as normal", async () => {
        editor.insertText("t1t1t1");
        await simulateTabKeyEvent();
        assert.equal(editor.lineTextForBufferRow(0), "t1t1t1  var quicksort = function () {");
      });
    });

    describe("when the letters preceding the cursor don't match a snippet", () => {
      it("inserts a tab as normal", async () => {
        editor.insertText("xxte");
        assert.deepEqual(editor.getCursorScreenPosition().toArray(), [0, 4]);

        await simulateTabKeyEvent();
        assert.equal(editor.lineTextForBufferRow(0), "xxte  var quicksort = function () {");
        assert.deepEqual(editor.getCursorScreenPosition().toArray(), [0, 6]);
      });
    });

    describe("when text is selected", () => {
      it("inserts a tab as normal", async () => {
        editor.insertText("t1");
        editor.setSelectedBufferRange([
          [0, 0],
          [0, 2],
        ]);

        await simulateTabKeyEvent();
        assert.equal(editor.lineTextForBufferRow(0), "  t1var quicksort = function () {");
        assert.deepEqual(editor.getSelectedBufferRange().serialize(), [
          [0, 0],
          [0, 4],
        ]);
      });
    });

    describe("when a previous snippet expansion has just been undone", () => {
      describe("when the tab stops appear in the middle of the snippet", () => {
        it("expands the snippet based on the current prefix rather than jumping to the old snippet's tab stop", async () => {
          editor.insertText("t6\n");
          editor.setCursorBufferPosition([0, 2]);
          await simulateTabKeyEvent();
          assert.equal(editor.lineTextForBufferRow(0), "first line");
          editor.undo();
          assert.equal(editor.lineTextForBufferRow(0), "t6");
          await simulateTabKeyEvent();
          assert.equal(editor.lineTextForBufferRow(0), "first line");
        });
      });

      describe("when the tab stops appear at the beginning and then the end of snippet", () => {
        it("expands the snippet based on the current prefix rather than jumping to the old snippet's tab stop", async () => {
          editor.insertText("t6b\n");
          editor.setCursorBufferPosition([0, 3]);
          await simulateTabKeyEvent();
          assert.equal(editor.lineTextForBufferRow(0), "expanded");
          editor.undo();
          assert.equal(editor.lineTextForBufferRow(0), "t6b");
          await simulateTabKeyEvent();
          assert.equal(editor.lineTextForBufferRow(0), "expanded");
          assert.deepEqual(editor.getCursorBufferPosition().toArray(), [0, 0]);
        });
      });

      describe("when the tab stops appear at the end and then the beginning of snippet", () => {
        it("expands the snippet based on the current prefix rather than jumping to the old snippet's tab stop", async () => {
          editor.insertText("t6c\n");
          editor.setCursorBufferPosition([0, 3]);
          await simulateTabKeyEvent();
          assert.equal(editor.lineTextForBufferRow(0), "expanded");
          editor.undo();
          assert.equal(editor.lineTextForBufferRow(0), "t6c");
          await simulateTabKeyEvent();
          assert.equal(editor.lineTextForBufferRow(0), "expanded");
          assert.deepEqual(editor.getCursorBufferPosition().toArray(), [0, 8]);
        });
      });
    });

    describe("when the prefix contains non-word characters", () => {
      it("selects the non-word characters as part of the prefix", async () => {
        editor.insertText("@unique");
        assert.deepEqual(editor.getCursorScreenPosition().toArray(), [0, 7]);

        await simulateTabKeyEvent();
        assert.equal(editor.lineTextForBufferRow(0), "@unique seevar quicksort = function () {");
        assert.deepEqual(editor.getCursorScreenPosition().toArray(), [0, 11]);

        editor.setCursorBufferPosition([10, 0]);
        editor.insertText("'@unique");

        await simulateTabKeyEvent();
        assert.equal(editor.lineTextForBufferRow(10), "'@unique see");
        assert.deepEqual(editor.getCursorScreenPosition().toArray(), [10, 12]);
      });

      it("does not select the whitespace before the prefix", async () => {
        editor.insertText("a; @unique");
        assert.deepEqual(editor.getCursorScreenPosition().toArray(), [0, 10]);

        await simulateTabKeyEvent();
        assert.equal(editor.lineTextForBufferRow(0), "a; @unique seevar quicksort = function () {");
        assert.deepEqual(editor.getCursorScreenPosition().toArray(), [0, 14]);
      });
    });

    describe("when snippet contains tabstops with or without placeholder", () => {
      it("should create two markers", async () => {
        editor.setCursorScreenPosition([0, 0]);
        editor.insertText("t8");
        await simulateTabKeyEvent();
        assert.equal(editor.lineTextForBufferRow(0), "with placeholder test");
        assert.equal(
          editor.lineTextForBufferRow(1),
          "without placeholder var quicksort = function () {",
        );

        assert.deepEqual(editor.getSelectedBufferRange().serialize(), [
          [0, 17],
          [0, 21],
        ]);

        await simulateTabKeyEvent();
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
        await simulateTabKeyEvent();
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
        await simulateTabKeyEvent();
        editor.getCursors()[0].destroy();
        editor.getCursorBufferPosition();
        await simulateTabKeyEvent();

        assert.deepEqual(editor.lineTextForBufferRow(1), "without placeholder   ");
      });

      it("terminates the snippet expansion if a new cursor moves outside the bounds of the tab stops", async () => {
        editor.setCursorScreenPosition([0, 0]);
        editor.insertText("t9b");
        await simulateTabKeyEvent();
        editor.insertText("test");

        editor.getCursors()[0].destroy();
        editor.moveDown(); // this should destroy the previous expansion
        editor.moveToBeginningOfLine();

        // this should insert whitespace instead of going through tabstops of the previous destroyed snippet
        await simulateTabKeyEvent();
        assert.equal(editor.lineTextForBufferRow(2).indexOf("  second"), 0);
      });

      it("moves to the second tabstop after a multi-caret tabstop", async () => {
        editor.setCursorScreenPosition([0, 0]);
        editor.insertText("t9b");
        await simulateTabKeyEvent();
        editor.insertText("line 1");

        await simulateTabKeyEvent();
        editor.insertText("line 2");

        await simulateTabKeyEvent();
        editor.insertText("line 3");

        assert.equal(editor.lineTextForBufferRow(2).indexOf("line 2 "), -1);
      });

      it("mirrors input properly when a tabstop's placeholder refers to another tabstop", async () => {
        editor.setText("t17");
        editor.setCursorScreenPosition([0, 3]);
        await simulateTabKeyEvent();
        editor.insertText("foo");
        assert.equal(editor.getText(), "console.log('uh foo', foo);");
        await simulateTabKeyEvent();
        editor.insertText("bar");
        assert.equal(editor.getText(), "console.log('bar', foo);");
      });
    });

    describe("when the snippet contains tab stops with transformations", () => {
      it("transforms the text typed into the first tab stop before setting it in the transformed tab stop", async () => {
        editor.setText("t12");
        editor.setCursorScreenPosition([0, 3]);
        await simulateTabKeyEvent();
        assert.equal(editor.getText(), "[b][/b]");
        await editor.whenGrammarSettled();
        editor.insertText("img src");
        assert.equal(editor.getText(), "[img src][/img]");
      });

      it("bundles the transform mutations along with the original manual mutation for the purposes of undo and redo", async () => {
        editor.setText("t12");
        editor.setCursorScreenPosition([0, 3]);
        await simulateTabKeyEvent();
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
        await simulateTabKeyEvent();
        assert.equal(editor.lineTextForBufferRow(0), "& Q & q");
        assert.deepEqual(editor.getCursorBufferPosition().toArray(), [0, 7]);

        editor.insertText("rst");
        assert.equal(editor.lineTextForBufferRow(0), "& RST & rst");
      });

      it("silently ignores a tab stop without a non-transformed insertion to use as the primary", async () => {
        editor.setText("t15");
        editor.setCursorScreenPosition([0, 3]);
        await simulateTabKeyEvent();
        editor.insertText("a");
        assert.equal(editor.lineTextForBufferRow(0), " & a");
        assert.deepEqual(editor.getCursorBufferPosition().toArray(), [0, 4]);
      });
    });

    describe("when the snippet contains mirrored tab stops and tab stops with transformations", () => {
      it("adds cursors for the mirrors but not the transformations", async () => {
        editor.setText("t13");
        editor.setCursorScreenPosition([0, 3]);
        await simulateTabKeyEvent();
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
        await simulateTabKeyEvent();
        assert.equal(editor.getText(), "// \n// ");
        editor.insertText("TEST");
        assert.equal(editor.getText(), "// TEST\n// =EST");
      });
    });

    describe("when the snippet contains a transformation with a global flag", () => {
      it("should transform all characters", async () => {
        editor.setText("bannerCorrect");
        editor.setCursorScreenPosition([0, 13]);
        await simulateTabKeyEvent();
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
          await simulateTabKeyEvent();
          assert.equal(editor.getText(), "// \n// ");
          editor.insertText("TEST");
          assert.equal(editor.getText(), "// TEST\n// ====");
        });

        describe("and the editor is indented", () => {
          it("traverses newlines properly", async () => {
            editor.setText("  bannerGeneric");
            editor.setCursorScreenPosition([0, 15]);
            await simulateTabKeyEvent();
            assert.equal(editor.getText(), "  // \n  // ");
            editor.insertText("TEST");
            assert.equal(editor.getText(), "  // TEST\n  // ====");
          });
        });
      });

      describe("and the document is HTML", () => {
        beforeEach(() => {
          lumine.grammars.assignLanguageMode(editor, "text.html.basic");
          editor.setText("");
        });

        it("falls back to an empty string, for HTML has no line comment", async () => {
          editor.setText("bannerGeneric");
          editor.setCursorScreenPosition([0, 13]);
          await simulateTabKeyEvent();
          assert.equal(editor.getText(), " \n ");
          editor.insertText("TEST");
          assert.equal(editor.getText(), " TEST\n ====");
        });
      });

      describe("and the document is Python", () => {
        beforeEach(() => {
          lumine.grammars.assignLanguageMode(editor, "source.python");
          editor.setText("");
        });
        it("uses the right delimiters", async () => {
          editor.setText("bannerGeneric");
          editor.setCursorScreenPosition([0, 13]);
          await simulateTabKeyEvent();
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
          await simulateTabKeyEvent();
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
          await simulateTabKeyEvent();
          assert.equal(editor.getText(), `lorem Ipsum Dolor ${expected}`);
        });
      }
    });

    describe("when the snippet contains multiple tab stops, some with transformations and some without", () => {
      it("does not get confused", async () => {
        editor.setText("t14");
        editor.setCursorScreenPosition([0, 3]);
        await simulateTabKeyEvent();
        assert.equal(editor.getCursors().length, 2);
        assert.equal(editor.getText(), "placeholder PLACEHOLDER  ANOTHER another ");
        await simulateTabKeyEvent();
        assert.equal(editor.getCursors().length, 2);
        editor.insertText("FOO");
        assert.equal(editor.getText(), "placeholder PLACEHOLDER  FOO foo FOO");
      });
    });

    describe("when the snippet contains a tab stop with choices", () => {
      it("uses the first option as the placeholder", async () => {
        editor.setText("");
        editor.insertText("choice");
        await simulateTabKeyEvent();

        assert.equal(editor.getText(), "one");
      });
    });

    describe("when the snippet contains VSCode-style if-else syntax", () => {
      it("understands if but no else", async () => {
        editor.setText("");
        editor.insertText("vsifelse1");
        await simulateTabKeyEvent();

        editor.insertText("wat");
        assert.deepEqual(editor.getText(), "wat WAT");
        await simulateTabKeyEvent();

        editor.setText("");
        editor.insertText("vsifelse1");
        await simulateTabKeyEvent();

        editor.insertText("foo");
        assert.deepEqual(editor.getText(), "foo ");
      });

      it("understands else but no if", async () => {
        editor.setText("");
        editor.insertText("vsifelse2");
        await simulateTabKeyEvent();

        editor.insertText("wat");
        assert.deepEqual(editor.getText(), "wat ");
        await simulateTabKeyEvent();

        editor.setText("");
        editor.insertText("vsifelse2");
        await simulateTabKeyEvent();

        editor.insertText("foo");
        assert.deepEqual(editor.getText(), "foo nah");
        await simulateTabKeyEvent();

        // There are two syntaxes for this.
        editor.setText("");
        editor.insertText("vsifelse2a");
        await simulateTabKeyEvent();

        editor.insertText("wat");
        assert.deepEqual(editor.getText(), "wat ");
        await simulateTabKeyEvent();

        editor.setText("");
        editor.insertText("vsifelse2a");
        await simulateTabKeyEvent();

        editor.insertText("foo");
        assert.deepEqual(editor.getText(), "foo nah");
      });

      it("understands both if and else", async () => {
        editor.setText("");
        editor.insertText("vsifelse3");
        await simulateTabKeyEvent();

        editor.insertText("wat");
        assert.deepEqual(editor.getText(), "wat WAT");
        await simulateTabKeyEvent();

        editor.setText("");
        editor.insertText("vsifelse3");
        await simulateTabKeyEvent();

        editor.insertText("foo");
        assert.deepEqual(editor.getText(), "foo nah");
      });
    });

    describe("when the snippet contains TextMate-style if-else syntax", () => {
      it("understands if but no else", async () => {
        editor.setText("");
        editor.insertText("ifelse1");
        await simulateTabKeyEvent();

        editor.insertText("wat");
        assert.deepEqual(editor.getText(), "wat hey");
        await simulateTabKeyEvent();

        editor.setText("");
        editor.insertText("ifelse1");
        await simulateTabKeyEvent();

        editor.insertText("foo");
        assert.deepEqual(editor.getText(), "foo foo");
      });

      it("understands else but no if", async () => {
        editor.setText("");
        editor.insertText("ifelse2");
        await simulateTabKeyEvent();

        editor.insertText("wat");
        assert.deepEqual(editor.getText(), "wat ");
        await simulateTabKeyEvent();

        editor.setText("");
        editor.insertText("ifelse2");
        await simulateTabKeyEvent();

        editor.insertText("foo");
        assert.deepEqual(editor.getText(), "foo hey");
      });

      it("understands both if and else", async () => {
        editor.setText("");
        editor.insertText("ifelse3");
        await simulateTabKeyEvent();

        editor.insertText("something wat");
        assert.deepEqual(editor.getText(), "something wat Y");
        await simulateTabKeyEvent();

        editor.setText("");
        editor.insertText("ifelse3");
        await simulateTabKeyEvent();

        editor.insertText("something foo");
        assert.deepEqual(editor.getText(), "something foo N");
      });
    });

    describe("when the snippet has a transformed tab stop such that it is possible to move the cursor between the ordinary tab stop and its transformed version without an intermediate step", () => {
      it("terminates the snippet upon such a cursor move", async () => {
        editor.setText("t18");
        editor.setCursorScreenPosition([0, 3]);
        await simulateTabKeyEvent();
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
        await simulateTabKeyEvent();
        assert.equal(editor.getText(), "barbaz");
        assert.deepEqual(editor.getSelectedBufferRange().serialize(), [
          [0, 0],
          [0, 3],
        ]);
        editor.insertText("w");
        assert.equal(editor.getText(), "wbaz");
        editor.insertText("at");
        assert.equal(editor.getText(), "watbaz");
        await simulateTabKeyEvent();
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
        await simulateTabKeyEvent();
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
        await simulateTabKeyEvent();
        editor.insertText("meh");
        await simulateTabKeyEvent();
        editor.insertText("yea");
        assert.equal(editor.getText(), "nahmehyea");
      });
    });

    describe("when the snippet contains tab stops with an index >= 10", () => {
      it("parses and orders the indices correctly", async () => {
        editor.setText("t10");
        editor.setCursorScreenPosition([0, 3]);
        await simulateTabKeyEvent();
        assert.equal(editor.getText(), "hello large indices");
        assert.deepEqual(editor.getCursorBufferPosition().toArray(), [0, 19]);
        await simulateTabKeyEvent();
        assert.deepEqual(editor.getCursorBufferPosition().toArray(), [0, 5]);
        await simulateTabKeyEvent();
        assert.deepEqual(editor.getSelectedBufferRange().serialize(), [
          [0, 6],
          [0, 11],
        ]);
      });
    });

    describe("when there are multiple cursors", () => {
      describe("when the cursors share a common snippet prefix", () => {
        it("expands the snippet for all cursors and allows simultaneous editing", async () => {
          editor.insertText("t9");
          editor.setCursorBufferPosition([12, 2]);
          editor.insertText(" t9");
          editor.addCursorAtBufferPosition([0, 2]);
          await simulateTabKeyEvent();

          assert.equal(editor.lineTextForBufferRow(0), "with placeholder test");
          assert.equal(
            editor.lineTextForBufferRow(1),
            "without placeholder var quicksort = function () {",
          );
          assert.equal(editor.lineTextForBufferRow(13), "}; with placeholder test");
          assert.equal(editor.lineTextForBufferRow(14), "without placeholder ");

          editor.insertText("hello");
          assert.equal(editor.lineTextForBufferRow(0), "with placeholder hello");
          assert.equal(
            editor.lineTextForBufferRow(1),
            "without placeholder hellovar quicksort = function () {",
          );
          assert.equal(editor.lineTextForBufferRow(13), "}; with placeholder hello");
          assert.equal(editor.lineTextForBufferRow(14), "without placeholder hello");
        });

        it("applies transformations identically to single-expansion mode", async () => {
          editor.setText("t14\nt14");
          editor.setCursorBufferPosition([1, 3]);
          editor.addCursorAtBufferPosition([0, 3]);
          await simulateTabKeyEvent();

          assert.equal(editor.lineTextForBufferRow(0), "placeholder PLACEHOLDER  ANOTHER another ");
          assert.equal(editor.lineTextForBufferRow(1), "placeholder PLACEHOLDER  ANOTHER another ");

          editor.insertText("testing");

          assert.equal(editor.lineTextForBufferRow(0), "testing TESTING testing ANOTHER another ");
          assert.equal(editor.lineTextForBufferRow(1), "testing TESTING testing ANOTHER another ");

          await simulateTabKeyEvent();
          editor.insertText("AGAIN");

          assert.equal(editor.lineTextForBufferRow(0), "testing TESTING testing AGAIN again AGAIN");
          assert.equal(editor.lineTextForBufferRow(1), "testing TESTING testing AGAIN again AGAIN");
        });

        it("bundles transform-induced mutations into a single history entry along with their triggering edit, even across multiple snippets", async () => {
          editor.setText("t14\nt14");
          editor.setCursorBufferPosition([1, 3]);
          editor.addCursorAtBufferPosition([0, 3]);
          await simulateTabKeyEvent();

          assert.equal(editor.lineTextForBufferRow(0), "placeholder PLACEHOLDER  ANOTHER another ");
          assert.equal(editor.lineTextForBufferRow(1), "placeholder PLACEHOLDER  ANOTHER another ");

          editor.insertText("testing");

          assert.equal(editor.lineTextForBufferRow(0), "testing TESTING testing ANOTHER another ");
          assert.equal(editor.lineTextForBufferRow(1), "testing TESTING testing ANOTHER another ");

          await simulateTabKeyEvent();
          editor.insertText("AGAIN");

          assert.equal(editor.lineTextForBufferRow(0), "testing TESTING testing AGAIN again AGAIN");
          assert.equal(editor.lineTextForBufferRow(1), "testing TESTING testing AGAIN again AGAIN");

          editor.undo();
          assert.equal(editor.lineTextForBufferRow(0), "testing TESTING testing ANOTHER another ");
          assert.equal(editor.lineTextForBufferRow(1), "testing TESTING testing ANOTHER another ");

          editor.undo();
          assert.equal(editor.lineTextForBufferRow(0), "placeholder PLACEHOLDER  ANOTHER another ");
          assert.equal(editor.lineTextForBufferRow(1), "placeholder PLACEHOLDER  ANOTHER another ");

          editor.redo();
          assert.equal(editor.lineTextForBufferRow(0), "testing TESTING testing ANOTHER another ");
          assert.equal(editor.lineTextForBufferRow(1), "testing TESTING testing ANOTHER another ");

          editor.redo();
          assert.equal(editor.lineTextForBufferRow(0), "testing TESTING testing AGAIN again AGAIN");
          assert.equal(editor.lineTextForBufferRow(1), "testing TESTING testing AGAIN again AGAIN");
        });

        describe("when there are many tabstops", () => {
          it("moves the cursors between the tab stops for their corresponding snippet when tab and shift-tab are pressed", async () => {
            editor.addCursorAtBufferPosition([7, 5]);
            editor.addCursorAtBufferPosition([12, 2]);
            editor.insertText("t11");
            await simulateTabKeyEvent();

            const cursors = editor.getCursors();
            assert.deepEqual(cursors.length, 3);

            assert.deepEqual(cursors[0].getBufferPosition().toArray(), [0, 3]);
            assert.deepEqual(cursors[1].getBufferPosition().toArray(), [7, 8]);
            assert.deepEqual(cursors[2].getBufferPosition().toArray(), [12, 5]);
            assert.equal(cursors[0].selection.isEmpty(), true);
            assert.equal(cursors[1].selection.isEmpty(), true);
            assert.equal(cursors[2].selection.isEmpty(), true);

            await simulateTabKeyEvent();
            assert.deepEqual(cursors[0].getBufferPosition().toArray(), [0, 7]);
            assert.deepEqual(cursors[1].getBufferPosition().toArray(), [7, 12]);
            assert.deepEqual(cursors[2].getBufferPosition().toArray(), [12, 9]);
            assert.equal(cursors[0].selection.isEmpty(), false);
            assert.equal(cursors[1].selection.isEmpty(), false);
            assert.equal(cursors[2].selection.isEmpty(), false);
            assert.deepEqual(cursors[0].selection.getText(), "two");
            assert.deepEqual(cursors[1].selection.getText(), "two");
            assert.deepEqual(cursors[2].selection.getText(), "two");

            await simulateTabKeyEvent();
            assert.deepEqual(cursors[0].getBufferPosition().toArray(), [0, 13]);
            assert.deepEqual(cursors[1].getBufferPosition().toArray(), [7, 18]);
            assert.deepEqual(cursors[2].getBufferPosition().toArray(), [12, 15]);
            assert.equal(cursors[0].selection.isEmpty(), true);
            assert.equal(cursors[1].selection.isEmpty(), true);
            assert.equal(cursors[2].selection.isEmpty(), true);

            await simulateTabKeyEvent();
            assert.deepEqual(cursors[0].getBufferPosition().toArray(), [0, 0]);
            assert.deepEqual(cursors[1].getBufferPosition().toArray(), [7, 5]);
            assert.deepEqual(cursors[2].getBufferPosition().toArray(), [12, 2]);
            assert.equal(cursors[0].selection.isEmpty(), true);
            assert.equal(cursors[1].selection.isEmpty(), true);
            assert.equal(cursors[2].selection.isEmpty(), true);
          });
        });
      });

      describe("when the cursors do not share common snippet prefixes", () => {
        it("inserts tabs as normal", async () => {
          editor.insertText("t9");
          editor.setCursorBufferPosition([12, 2]);
          editor.insertText(" t8");
          editor.addCursorAtBufferPosition([0, 2]);
          await simulateTabKeyEvent();
          assert.equal(editor.lineTextForBufferRow(0), "t9  var quicksort = function () {");
          assert.equal(editor.lineTextForBufferRow(12), "}; t8 ");
        });
      });

      describe("when a snippet is triggered within an existing snippet expansion", () => {
        it("ignores the snippet expansion and goes to the next tab stop", async () => {
          editor.addCursorAtBufferPosition([7, 5]);
          editor.addCursorAtBufferPosition([12, 2]);
          editor.insertText("t11");
          await simulateTabKeyEvent();
          await simulateTabKeyEvent();

          editor.insertText("t1");
          await simulateTabKeyEvent();

          const cursors = editor.getCursors();
          assert.deepEqual(cursors.length, 3);

          assert.deepEqual(cursors[0].getBufferPosition().toArray(), [0, 12]);
          assert.deepEqual(cursors[1].getBufferPosition().toArray(), [7, 17]);
          assert.deepEqual(cursors[2].getBufferPosition().toArray(), [12, 14]);
          assert.equal(cursors[0].selection.isEmpty(), true);
          assert.equal(cursors[1].selection.isEmpty(), true);
          assert.equal(cursors[2].selection.isEmpty(), true);
          assert.equal(editor.lineTextForBufferRow(0), "one t1 threevar quicksort = function () {");
          assert.equal(editor.lineTextForBufferRow(7), "    }one t1 three");
          assert.equal(editor.lineTextForBufferRow(12), "};one t1 three");
        });
      });
    });

    describe("when the editor is not a pane item (regression)", () => {
      it("handles tab stops correctly", async () => {
        editor = new TextEditor();
        lumine.grammars.assignLanguageMode(editor, "source.js");
        let languageMode = editor.getBuffer().getLanguageMode();
        editorElement = editor.getElement();
        await languageMode.ready;

        editor.insertText("t2");
        await editor.whenGrammarSettled();
        await simulateTabKeyEvent();
        editor.insertText("ABC");
        await editor.whenGrammarSettled();
        assert.ok(editor.getText().includes("go here first:(ABC)"));

        editor.undo();
        editor.undo();
        await editor.whenGrammarSettled();
        assert.equal(editor.getText(), "t2");
        await simulateTabKeyEvent();
        editor.insertText("ABC");
        assert.ok(editor.getText().includes("go here first:(ABC)"));
      });
    });
  });

  describe("when lumine://.lumine/snippets is opened", () => {
    it("opens ~/.lumine/snippets.json", async (testContext) => {
      Snippets.getUserSnippetsPath.mock.restore();
      await lumine.workspace.destroyActivePaneItem();
      const configDirPath = temp.mkdirSync("lumine-config-dir-");
      testContext.mock.method(lumine, "getConfigDirPath", () => configDirPath);
      const openedEditor = await lumine.workspace.open("lumine://.lumine/snippets");

      assert.equal(openedEditor, lumine.workspace.getActiveTextEditor());
      assert.equal(openedEditor.getURI(), path.join(configDirPath, "snippets.json"));
    });
  });

  describe("snippet insertion API", () => {
    it("will automatically parse snippet definition and replace selection", () => {
      editor.setSelectedBufferRange([
        [0, 4],
        [0, 13],
      ]);
      Snippets.insert("hello ${1:world}", editor);

      assert.equal(editor.lineTextForBufferRow(0), "var hello world = function () {");
      assert.deepEqual(editor.getSelectedBufferRange().serialize(), [
        [0, 10],
        [0, 15],
      ]);
    });
  });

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

    it("complains about a malformed command name", () => {
      assert.ok(
        lumine.notifications.addError.mock.calls.some((call) =>
          require("node:util").isDeepStrictEqual(call.arguments, [
            "Invalid snippet command name",
            {
              description:
                "Command names must be all lowercase and use hyphens between words instead of spaces.",
              detail:
                "Snippet: another snippet with a malformed command name\nCommand: i flout the RULES",
              dismissable: true,
            },
          ]),
        ),
      );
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

        await simulateTabKeyEvent();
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
      beforeEach(() => {
        lumine.grammars.assignLanguageMode(editor, "text.html.basic");
        editor.setText("");
      });

      it("expands tab stops correctly", async () => {
        await lumine.commands.dispatch(editor.element, "snippets:wrap-in-html-tag");
        let cursor = editor.getLastCursor();
        assert.deepEqual(cursor.getBufferPosition().toArray(), [0, 4]);
        assert.deepEqual(editor.getSelectedText(), "div");

        editor.insertText('aside class="wat"');

        assert.equal(editor.getText(), '<aside class="wat"></aside>');

        await simulateTabKeyEvent();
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
      beforeEach(() => {
        lumine.grammars.assignLanguageMode(editor, "source.python");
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
      await simulateTabKeyEvent();

      assert.equal(editor.getText(), "lorem ipsum  dolor sit amet");
    });

    it("interpolates line number variables correctly", async () => {
      editor.insertText("ln");
      await simulateTabKeyEvent();
      assert.equal(editor.getText(), "line is 1 and index is 0");
      editor.setText("");
      editor.insertText("\n\n\nln");
      await simulateTabKeyEvent();
      let cursor = editor.getLastCursor();
      let lineText = editor.lineTextForBufferRow(cursor.getBufferRow());
      assert.equal(lineText, "line is 4 and index is 3");
    });

    it("interpolates WORKSPACE_NAME correctly", async () => {
      lumine.project.setPaths([path.join(__dirname, "../../spec", "fixtures")]);
      editor.insertText("wn");
      await simulateTabKeyEvent();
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
      await simulateTabKeyEvent();
      let filePath = editor.getPath();

      assert.deepEqual(editor.lineTextForBufferRow(0), "file paths:");
      assert.deepEqual(editor.lineTextForBufferRow(1), filePath);
      assert.deepEqual(editor.lineTextForBufferRow(2), "sample.js");
      assert.deepEqual(editor.lineTextForBufferRow(3), "sample");
    });

    it("generates truly random values for RANDOM, RANDOM_HEX, and UUID", async () => {
      let reUUID =
        /^[0-9a-fA-F]{8}\b-[0-9a-fA-F]{4}\b-[0-9a-fA-F]{4}\b-[0-9a-fA-F]{4}\b-[0-9a-fA-F]{12}$/;
      let reRandom = /^\d{6}$/;
      let reRandomHex = /^[0-9a-f]{6}$/;

      editor.insertText("rndm");
      await simulateTabKeyEvent();
      assert.deepEqual(editor.lineTextForBufferRow(0), "random number is:");
      let randomFirst = editor.lineTextForBufferRow(1);
      assert.equal(reRandom.test(randomFirst), true);

      editor.setText("");
      editor.insertText("rndm");
      await simulateTabKeyEvent();

      let randomSecond = editor.lineTextForBufferRow(1);
      assert.equal(reRandom.test(randomSecond), true);
      assert.notDeepEqual(randomSecond, randomFirst);

      editor.setText("");
      editor.insertText("rndmhex");
      await simulateTabKeyEvent();
      let randomHex1 = editor.lineTextForBufferRow(1);
      assert.equal(reRandomHex.test(randomHex1), true);

      editor.setText("");
      editor.insertText("rndmhex");
      await simulateTabKeyEvent();
      let randomHex2 = editor.lineTextForBufferRow(1);
      assert.equal(reRandomHex.test(randomHex2), true);
      assert.notDeepEqual(randomHex2, randomHex1);

      // TODO: These tests will start running when we use a version of Electron
      // that supports `crypto.randomUUID`.
      if (SUPPORTS_UUID) {
        editor.setText("");
        editor.insertText("rndmuuid");
        await simulateTabKeyEvent();
        let randomUUID1 = editor.lineTextForBufferRow(1);
        assert.equal(reUUID.test(randomUUID1), true);

        editor.setText("");
        editor.insertText("rndmuuid");
        await simulateTabKeyEvent();
        let randomUUID2 = editor.lineTextForBufferRow(1);
        assert.equal(reUUID.test(randomUUID2), true);
        assert.notDeepEqual(randomUUID2, randomUUID1);
      }
    });

    describe("and the command is invoked in an HTML document", () => {
      beforeEach(() => {
        lumine.grammars.assignLanguageMode(editor, "text.html.basic");
        editor.setText("");
      });

      it("combines transformations and variable references", async () => {
        editor.insertText("lorem");
        editor.selectToBeginningOfLine();

        await lumine.commands.dispatch(editor.element, "test-package:wrap-in-html-tag");

        assert.equal(editor.getText(), `<div>lorem</div>`);

        editor.insertText('aside class="wat"');

        assert.equal(editor.getText(), '<aside class="wat">lorem</aside>');

        await simulateTabKeyEvent();
        assert.deepEqual(editor.getSelectedText(), "lorem");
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
        insert.mock.calls.map((call) => call.arguments).every(([, target]) => target === editor),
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
