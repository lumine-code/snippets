const { describe, beforeEach, afterEach, it } = require("node:test");
const assert = require("node:assert/strict");
describe("available snippets in editor windows", () => {
  // Processing fixtures use a real grammar; None deliberately disables this package.
  beforeEach(async () => {
    await lumine.packages.activatePackage("language-text");
  });

  beforeEach(async () => {
    window.attachToDOM(lumine.workspace.getElement());
    await lumine.packages.activatePackage("snippets");
  });
  afterEach(async () => {
    await lumine.packages.deactivatePackage("snippets");
    await lumine.workspace.discardEditorWindows();
  });
  it("offers insertion only in a writable non-mini editor", async () => {
    const editor = await lumine.workspace.open();
    const command = "snippets:available";
    assert.equal(lumine.commands.canDispatch(lumine.workspace.getElement(), command), false);
    assert.equal(lumine.commands.canDispatch(editor.element, command), true);
    editor.setReadOnly(true);
    assert.equal(lumine.commands.canDispatch(editor.element, command), false);
    const mini = lumine.workspace.buildTextEditor({ mini: true });
    try {
      assert.equal(lumine.commands.canDispatch(mini.element, command), false);
    } finally {
      mini.destroy();
    }
  });
  it("inserts into the captured local editor while another snippets list remains open", async (t) => {
    const workspace = lumine.workspace;
    const first = await workspace.open();
    const extra = await workspace.openEditorWindow({ show: false });
    const second = workspace.buildTextEditor();
    extra.getEditorContainer().getActivePane().activateItem(second, { activatePane: true });
    const main = lumine.packages.getActivePackage("snippets").mainModule;
    await main.waitForSnippetsLoaded();
    main.add(__filename, { ".text.plain": { Example: { prefix: "example", body: "inserted" } } });
    const insert = t.mock.method(main, "insert");
    await lumine.commands.dispatch(first.getElement(), "snippets:available");
    await lumine.commands.dispatch(second.getElement(), "snippets:available");
    const local = main.availableSnippetViews.get(workspace.getMainWindow()).view;
    const remote = main.availableSnippetViews.get(extra).view;
    assert.equal(local.selectListHost.isVisible(), true);
    assert.equal(remote.element.ownerDocument, extra.getDocument());
    await local.selectList.setQuery("local");
    const item = remote.selectList.getItems().find((row) => row.prefix === "example");
    assert.equal(item.bodyText, "inserted");
    await remote.selectList.selectItem(item);
    await remote.selectList.runAction("snippets:insert-selected-snippet");
    assert.equal(insert.mock.calls.at(-1).arguments[1], second);
    assert.equal(second.getText(), "inserted");
    assert.equal(first.getText(), "");
    assert.equal(local.selectList.getQuery(), "local");
  });
});
