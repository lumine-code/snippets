const path = require("node:path");
const { Disposable } = require("lumine");

async function openSnippetEditor(t) {
  await lumine.packages.deactivatePackage("snippets");
  const pack = lumine.packages.loadPackage("snippets");
  pack.requireMainModule();
  const Snippets = pack.mainModule;
  t.mock.method(lumine.notifications, "addError", () => {});
  t.mock.method(Snippets, "loadAll", () => {});
  t.mock.method(Snippets, "getUserSnippetsPath", () => "");
  t.mock.method(Snippets, "watchUserSnippets", (callback) => callback(new Disposable()));

  await lumine.packages.activatePackage("language-javascript");
  const editor = await lumine.workspace.open(path.join(__dirname, "../../spec/fixtures/sample.js"));
  await lumine.packages.activatePackage("snippets");
  await editor.getBuffer().getLanguageMode().ready;

  let expand;
  async function pressTab({ shift = false, target = editor } = {}) {
    expand ??= t.mock.method(Snippets, "expandSnippetsUnderCursors");
    const before = expand.mock.callCount();
    const event = lumine.keymaps.constructor.buildKeydownEvent("tab", {
      shift,
      target: target.getElement(),
    });
    lumine.keymaps.handleKeyboardEvent(event);
    await Promise.all(expand.mock.calls.slice(before).map((call) => call.result));
    await target.whenGrammarSettled();
  }
  return { editor, Snippets, pressTab };
}

async function closeSnippetEditor(editor) {
  if (editor && !editor.isDestroyed()) {
    await editor.whenGrammarSettled();
    editor.destroy();
  }
  await lumine.packages.deactivatePackage("snippets");
}

module.exports = { openSnippetEditor, closeSnippetEditor };
