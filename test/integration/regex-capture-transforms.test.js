const { describe, beforeEach, afterEach, it } = require("node:test");
const assert = require("node:assert/strict");
describe("Snippet regex capture transforms", () => {
  // Processing fixtures use a real grammar; None deliberately disables this package.
  beforeEach(async () => {
    await lumine.packages.activatePackage("language-text");
  });

  let main, service, editor;

  beforeEach(async (t) => {
    for (const method of ["openExternal", "openPath", "showItemInFolder", "openApplication"])
      t.mock.method(lumine.shell, method, () => Promise.resolve());
    t.mock.method(lumine.application, "openWindow", () => Promise.resolve());
    t.mock.method(lumine.clipboard, "read", () => Promise.resolve(""));
    main = (await lumine.packages.activatePackage("snippets")).mainModule;
    await main.waitForSnippetsLoaded();
    service = main.provideSnippets();
    editor = await lumine.workspace.open();
  });

  afterEach(async () => {
    editor?.destroy();
    if (lumine.packages.isPackageActive("snippets"))
      await lumine.packages.deactivatePackage("snippets");
    if (lumine.packages.isPackageLoaded("snippets"))
      await lumine.packages.unloadPackage("snippets");
    await lumine.fileWatchClient.settlePendingTeardown();
    main = service = editor = null;
  });

  it("uses regex capture zero as the entire matched text", async () => {
    await service.insertSnippet("${1:hello}-${1/(.*)/$0/}", editor);
    assert.equal(editor.getText(), "hello-hello");
  });

  for (const transform of ["camelcase", "pascalcase", "snakecase", "kebabcase"]) {
    it(`treats an unmatched capture as empty for ${transform}`, async () => {
      await service.insertSnippet(`\${1:foo}-\${1/foo|(bar)/\${1:/${transform}}/}`, editor);
      assert.equal(editor.getText(), "foo-");
    });
  }

  it("preserves an ordinary matched capture", async () => {
    await service.insertSnippet("${1:hello world}-${1/(.*)/$1/}", editor);
    assert.equal(editor.getText(), "hello world-hello world");
  });
});
