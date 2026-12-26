const { describe, beforeEach, afterEach, it } = require("node:test");
const assert = require("node:assert/strict");
const { Disposable } = require("lumine");

describe("Snippet one-character case controls", () => {
  // Processing fixtures use a real grammar; None deliberately disables this package.
  beforeEach(async () => {
    await lumine.packages.activatePackage("language-text");
  });

  let editor, service, main;

  beforeEach(async (t) => {
    await lumine.packages.deactivatePackage("snippets");
    const snippets = require("../../lib/snippets");
    t.mock.method(snippets, "loadAll", () => {});
    t.mock.method(snippets, "getUserSnippetsPath", () => "");
    t.mock.method(snippets, "watchUserSnippets", (callback) => callback(new Disposable()));
    await lumine.packages.activatePackage("snippets");
    main = lumine.packages.getActivePackage("snippets").mainModule;
    service = main.provideSnippets();
    editor = await lumine.workspace.open();
  });

  afterEach(async () => {
    editor?.destroy();
    await lumine.packages.deactivatePackage("snippets");
  });

  it("lowers only the first capture character and leaves the next capture and literal untouched", async () => {
    await service.insertSnippet("${1:FOOBAR} | ${1/(...)(...)/\\l$1$2-END/}", editor);
    assert.equal(editor.getText(), "FOOBAR | fOOBAR-END");
  });

  it("consumes lowercase-next on a literal before later captures", async () => {
    await service.insertSnippet("${1:FOOBAR} | ${1/(...)(...)/\\lPREFIX$1$2/}", editor);
    assert.equal(editor.getText(), "FOOBAR | pREFIXFOOBAR");
  });

  it("keeps the matching one-shot uppercase control", async () => {
    await service.insertSnippet("${1:foobar} | ${1/(...)(...)/\\u$1$2-end/}", editor);
    assert.equal(editor.getText(), "foobar | Foobar-end");
  });

  it("applies lowercase-next independently to each global match", async () => {
    await service.insertSnippet("${1:FOOBARBAZQUX} | ${1/(...)(...)/\\l$1$2-Tail/g}", editor);
    assert.equal(editor.getText(), "FOOBARBAZQUX | fOOBAR-TailbAZQUX-Tail");
  });

  it("preserves full-case regions and the end escape", async () => {
    await service.insertSnippet(
      "${1:FooBar} | ${1/(...)(...)/\\L$1$2\\E-END/} | ${1/(...)(...)/\\U$1$2\\E-end/}",
      editor,
    );
    assert.equal(editor.getText(), "FooBar | foobar-END | FOOBAR-end");
  });

  it("keeps transformed mirrors in the same edit history entry", async () => {
    main.add(
      "case-control-spec",
      {
        ".text.plain": {
          "Case control": {
            prefix: "caseone",
            body: "${1:FOOBAR} | ${1/(...)(...)/\\l$1$2-END/} | $1",
          },
        },
      },
      "case-control-spec",
    );
    editor.setText("caseone");
    editor.setCursorBufferPosition([0, 7]);
    await lumine.commands.dispatch(editor.getElement(), "snippets:expand");
    assert.equal(editor.getCursors().length, 2);
    editor.insertText("BAZQUX");
    assert.equal(editor.getText(), "BAZQUX | bAZQUX-END | BAZQUX");
    editor.insertText("END");
    assert.equal(editor.getText(), "BAZQUXEND | bAZQUX-ENDEND | BAZQUXEND");
    editor.undo();
    assert.equal(editor.getText(), "BAZQUX | bAZQUX-END | BAZQUX");
    editor.redo();
    assert.equal(editor.getText(), "BAZQUXEND | bAZQUX-ENDEND | BAZQUXEND");
  });

  it("uses the same one-shot control for parsed variable replacements", async (t) => {
    t.mock.method(lumine.clipboard, "read", () => "FOOBAR");
    await service.insertSnippet("${CLIPBOARD/(...)(...)/\\l$1$2-END/}", editor);
    assert.equal(editor.getText(), "fOOBAR-END");
  });
});
