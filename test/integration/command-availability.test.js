const { describe, beforeEach, afterEach, it } = require("node:test");
const assert = require("node:assert/strict");
describe("Snippet command availability", () => {
  // Processing fixtures use a real grammar; None deliberately disables this package.
  beforeEach(async () => {
    await lumine.packages.activatePackage("language-text");
  });

  let main, editor;
  beforeEach(async () => {
    window.attachToDOM(lumine.workspace.getElement());
    main = (await lumine.packages.activatePackage("snippets")).mainModule;
    editor = await lumine.workspace.open();
    main.add(
      "review-availability",
      {
        ".text.plain": { Plain: { prefix: "plain", body: "plain", command: "in-plain" } },
        ".source.js": { JavaScript: { prefix: "js", body: "js", command: "in-js" } },
      },
      "review",
    );
  });
  afterEach(async () => {
    editor.destroy();
    await lumine.packages.deactivatePackage("snippets");
  });
  it("uses loaded raw scope metadata without loading or parsing snippets", (t) => {
    t.mock.method(main, "ensureStores");
    t.mock.method(main, "getParsedSnippet");
    assert.equal(lumine.commands.canDispatch(editor.element, "review:in-plain"), true);
    assert.equal(lumine.commands.canDispatch(editor.element, "review:in-js"), false);
    assert.equal(main.ensureStores.mock.callCount(), 0);
    assert.equal(main.getParsedSnippet.mock.callCount(), 0);
  });
  it("builds a large named-command catalogue without enumerating each effective snippet set", (t) => {
    const count = 300;
    const declarations = Object.fromEntries(
      Array.from({ length: count }, (_, index) => [
        `Named ${index}`,
        { prefix: `named-${index}`, body: `value ${index}`, command: `named-${index}` },
      ]),
    );
    main.add("review-large-catalogue", { ".text.plain": declarations }, "review-large");
    const store = main.selectorStore;
    const getValue = store.getPropertyValue;
    const proxies = new WeakMap();
    let enumerations = 0;
    t.mock.method(store, "getPropertyValue", function (...args) {
      const raw = getValue.apply(this, args);
      if (!raw || args[1] !== "snippets") return raw;
      if (!proxies.has(raw))
        proxies.set(
          raw,
          new Proxy(raw, {
            ownKeys(target) {
              enumerations++;
              return Reflect.ownKeys(target);
            },
          }),
        );
      return proxies.get(raw);
    });
    const scope = main.getScopeChain(editor.getLastCursor().getScopeDescriptor());
    store.getPropertyValue(scope, "snippets");
    const parseScope = t.mock.method(store, "parseScopeChain");
    const commands = lumine.commands
      .getCommandPresentations({ target: editor.element })
      .filter(({ name }) => name.startsWith("review-large:"));
    assert.equal(commands.length, count);
    assert.equal(
      commands.every(({ enabled }) => enabled),
      true,
    );
    assert.equal(enumerations, 0);
    assert.equal(parseScope.mock.callCount(), 0);
  });
  it("checks prefixless command identity and follows scope overrides and source removal", () => {
    main.add(
      "review-prefixless",
      {
        ".text.plain": { Named: { command: "prefixless", body: "text" } },
      },
      "review",
    );
    assert.equal(lumine.commands.canDispatch(editor.element, "review:prefixless"), true);
    assert.equal(lumine.commands.canDispatch(editor.element, "review:in-plain"), true);
    main.add(
      "review-override",
      {
        ".text.plain": { Disabled: { prefix: "plain", body: null } },
      },
      "review",
    );
    assert.equal(lumine.commands.canDispatch(editor.element, "review:in-plain"), false);
    main.clearSnippetsForPath("review-override");
    assert.equal(lumine.commands.canDispatch(editor.element, "review:in-plain"), true);
    main.clearSnippetsForPath("review-prefixless");
    assert.equal(lumine.commands.canDispatch(editor.element, "review:prefixless"), false);
  });
  it("does not advertise expansion or named insertion in readonly editors", () => {
    editor.setReadOnly(true);
    assert.equal(lumine.commands.canDispatch(editor.element, "snippets:expand"), false);
    assert.deepEqual(
      lumine.keymaps.findKeyBindings({ target: editor.element, command: "snippets:expand" }),
      [],
    );
    assert.equal(lumine.commands.canDispatch(editor.element, "review:in-plain"), false);
    assert.equal(lumine.commands.canDispatch(editor.element, "snippets:next-tab-stop"), true);
  });
  it("keeps a captured editor unchanged when it becomes readonly in the snippets list", async () => {
    const List = require("../../lib/snippets-available");
    const list = new List(main);
    try {
      await list.toggle(editor);
      editor.setReadOnly(true);
      assert.equal((await list.selectList.confirmSelection()).status, "disabled");
      assert.equal(list.selectListHost.isVisible(), true);
      assert.equal(editor.getText(), "");
    } finally {
      list.destroy();
    }
  });
  it("dismisses its own list when the captured editor is destroyed", async () => {
    const List = require("../../lib/snippets-available");
    const list = new List(main);
    try {
      await list.toggle(editor);
      editor.destroy();
      assert.equal(list.selectListHost.isVisible(), false);
    } finally {
      list.destroy();
    }
  });
});
