const { describe, beforeEach, afterEach, it } = require("node:test");
const assert = require("node:assert/strict");
const path = require("path");

describe("Snippet autocomplete", () => {
  // Processing fixtures use a real grammar; None deliberately disables this package.
  beforeEach(async () => {
    await lumine.packages.activatePackage("language-text");
  });

  let snippets, provider, autocomplete, editor, editorElement, scopeDescriptor;

  const addTestSnippets = () => {
    snippets.add("autocomplete-spec.json", {
      ".source.js": {
        "Loop snippet": {
          prefix: "zzdo",
          body: "do {\n\t${1:work};\n} while (${2:true});$0",
          leftLabel: "loop",
          rightLabelHTML: "<b>Loop</b>",
          description: "Repeat a block.",
          descriptionMoreURL: "https://example.com/loop",
        },
        "Later prefix": { prefix: "zzad", body: "later" },
        "First prefix": { prefix: "zza", body: "first" },
        "Middle prefix": { prefix: "zzab", body: "middle" },
        "Command snippet": { command: "autocomplete-test-command", body: "command only" },
      },
      ".source.python": {
        "Python snippet": { prefix: "zzpython", body: "python only" },
      },
    });
  };

  beforeEach(async () => {
    await lumine.packages.deactivatePackage("snippets");
    lumine.config.set("snippets.enableAutocomplete", true);
    lumine.config.set("autocomplete.enableBuiltinProvider", false);
    lumine.config.set("autocomplete.enableAutoActivation", true);
    lumine.config.set("autocomplete.autoActivationDelay", 100);

    window.attachToDOM(lumine.views.getView(lumine.workspace));
    await lumine.packages.activatePackage("language-javascript");
    editor = await lumine.workspace.open(
      path.join(__dirname, "../../spec", "fixtures", "sample.js"),
    );
    editorElement = lumine.views.getView(editor);
    await editor.getBuffer().getLanguageMode().ready;
    editor.setText("");
    scopeDescriptor = editor.getLastCursor().getScopeDescriptor();

    const pack = await lumine.packages.activatePackage("snippets");
    snippets = pack.mainModule;
    await snippets.waitForSnippetsLoaded();
    addTestSnippets();
    provider = snippets.provideAutocomplete();
    autocomplete = (await lumine.packages.activatePackage("autocomplete")).mainModule;
    editorElement.focus();
    await waitForFrames(() => autocomplete.autocompleteManager.editor === editor, {
      description: "autocomplete to observe the focused editor",
    });
  });

  afterEach(async () => {
    await lumine.packages.deactivatePackage("autocomplete");
    await lumine.packages.deactivatePackage("snippets");
    editor.destroy();
  });

  it("offers scoped prefixes in alphabetical order with their metadata", async () => {
    const suggestions = await provider.getSuggestions({ scopeDescriptor, prefix: "ZZ" });
    const testSuggestions = suggestions.filter((suggestion) => suggestion.text.startsWith("zz"));
    assert.deepEqual(
      testSuggestions.map((suggestion) => suggestion.text),
      ["zza", "zzab", "zzad", "zzdo"],
    );
    assert.deepEqual(testSuggestions.at(-1), {
      type: "snippet",
      text: "zzdo",
      replacementPrefix: "ZZ",
      rightLabel: "Loop snippet",
      rightLabelHTML: "<b>Loop</b>",
      leftLabel: "loop",
      leftLabelHTML: undefined,
      description: "Repeat a block.",
      descriptionMoreURL: "https://example.com/loop",
    });
    assert.deepEqual(await provider.getSuggestions({ scopeDescriptor, prefix: "" }), []);
  });

  it("does not offer command-only snippets as prefixes", async () => {
    const suggestions = await provider.getSuggestions({ scopeDescriptor, prefix: "c" });
    assert.equal(
      suggestions.every((suggestion) => typeof suggestion.text === "string"),
      true,
    );
    assert.equal(
      suggestions.some((suggestion) => suggestion.rightLabel === "Command snippet"),
      false,
    );
  });

  it("reuses matching metadata while keeping requests and source revisions independent", async (t) => {
    const raw = snippets.snippetAttributesForScopes(scopeDescriptor);
    let enumerations = 0;
    const watched = new Proxy(raw, {
      ownKeys(target) {
        enumerations++;
        return Reflect.ownKeys(target);
      },
    });
    const lookup = t.mock.method(snippets, "snippetAttributesForScopes", () => watched);
    const first = await provider.getSuggestions({ scopeDescriptor, prefix: "Z" });
    const match = first.find((item) => item.text === "zzdo");
    match.rightLabel = "modified by a consumer";
    const second = await provider.getSuggestions({ scopeDescriptor, prefix: "zz" });
    const next = second.find((item) => item.text === "zzdo");
    assert.equal(next.rightLabel, "Loop snippet");
    assert.equal(next.replacementPrefix, "zz");
    assert.equal(enumerations, 1);
    lookup.mock.restore();
    snippets.clearSnippetsForPath("autocomplete-spec.json");
    const removed = await provider.getSuggestions({ scopeDescriptor, prefix: "zz" });
    assert.ok(!removed.some((item) => item.text === "zzdo"));
    addTestSnippets();
    const restored = await provider.getSuggestions({ scopeDescriptor, prefix: "zz" });
    assert.ok(restored.some((item) => item.text === "zzdo"));
  });

  it("builds menu entries from metadata without parsing any snippet bodies", async (testContext) => {
    testContext.mock.method(snippets, "getParsedSnippet");
    testContext.mock.method(snippets, "getBodyParser");
    const results = await provider.getSuggestions({ scopeDescriptor, prefix: "zz" });
    assert.equal(results.length, 4);
    assert.equal(snippets.getParsedSnippet.mock.callCount(), 0);
    assert.equal(snippets.getBodyParser.mock.callCount(), 0);
    editor.setText("zzdo");
    editor.moveToEndOfLine();
    await lumine.commands.dispatch(editorElement, "snippets:expand");
    assert.equal(editor.getSelectedText(), "work");
    assert.ok(snippets.getBodyParser.mock.callCount() > 0);
  });

  it("does not query metadata for a request cancelled while snippets load", async (testContext) => {
    let loaded;
    const pendingResponse = new Promise((resolve) => {
      loaded = resolve;
    });
    testContext.mock.method(snippets, "waitForSnippetsLoaded", () => pendingResponse);
    testContext.mock.method(snippets, "snippetAttributesForScopes");
    const controller = new AbortController();
    const pending = provider.getSuggestions({
      scopeDescriptor,
      prefix: "zz",
      signal: controller.signal,
    });
    controller.abort();
    loaded(true);
    assert.deepEqual(await pending, []);
    assert.equal(snippets.snippetAttributesForScopes.mock.callCount(), 0);
  });

  it("shows suggestions and expands the confirmed snippet with live tab stops", async () => {
    assert.equal(
      autocomplete.autocompleteManager.providerManager.isProviderRegistered(provider),
      true,
    );
    for (const text of "zzdo")
      await editor.dispatchTextInput({ kind: "insert", text }, () => editor.insertText(text));
    await waitForFrames(() => editorElement.querySelector(".autocomplete span.word"), {
      description: "snippet suggestion to appear",
    });
    assert.equal(editorElement.querySelector(".autocomplete span.word").textContent, "zzdo");
    assert.equal(editorElement.querySelector(".autocomplete span.right-label").textContent, "Loop");

    await lumine.commands.dispatch(editorElement, "autocomplete:confirm");
    assert.ok(editor.getText().includes("} while (true)"));
    assert.equal(editor.getSelectedText(), "work");
    await lumine.commands.dispatch(editorElement, "snippets:next-tab-stop");
    assert.equal(editor.getSelectedText(), "true");
  });

  it("toggles suggestions independently of prefix expansion", async () => {
    lumine.config.set("snippets.enableAutocomplete", false);
    assert.deepEqual(await provider.getSuggestions({ scopeDescriptor, prefix: "zz" }), []);

    editor.setText("zzdo");
    editor.moveToEndOfLine();
    await lumine.commands.dispatch(editorElement, "snippets:expand");
    assert.ok(editor.getText().includes("} while (true)"));

    lumine.config.set("snippets.enableAutocomplete", true);
    assert.equal((await provider.getSuggestions({ scopeDescriptor, prefix: "zz" })).length, 4);
  });

  it("discards suggestions requested before the package is deactivated", async (testContext) => {
    let finishLoading;
    const pendingResponse = new Promise((resolve) => (finishLoading = resolve));
    testContext.mock.method(snippets, "waitForSnippetsLoaded", () => pendingResponse);
    const suggestions = provider.getSuggestions({ scopeDescriptor, prefix: "zz" });
    await lumine.packages.deactivatePackage("snippets");
    finishLoading(true);
    assert.deepEqual(await suggestions, []);
    assert.equal(
      autocomplete.autocompleteManager.providerManager.isProviderRegistered(provider),
      false,
    );
  });

  it("waits for the snippet scan before answering a request", async () => {
    let finishLoading;
    snippets.loaded = false;
    snippets.loadingPromise = new Promise((resolve) => (finishLoading = resolve));
    let settled = false;
    const suggestions = provider.getSuggestions({ scopeDescriptor, prefix: "zz" });
    suggestions.then(() => (settled = true));
    await flushMicrotasks();
    assert.equal(settled, false);

    snippets.doneLoading();
    finishLoading(true);
    assert.equal((await suggestions).length, 4);
  });

  it("replaces the provider when snippets is reactivated", async () => {
    const oldProvider = provider;
    await lumine.packages.deactivatePackage("snippets");
    assert.equal(
      autocomplete.autocompleteManager.providerManager.isProviderRegistered(oldProvider),
      false,
    );

    snippets = (await lumine.packages.activatePackage("snippets")).mainModule;
    await snippets.waitForSnippetsLoaded();
    addTestSnippets();
    provider = snippets.provideAutocomplete();
    assert.notEqual(provider, oldProvider);
    assert.equal(
      autocomplete.autocompleteManager.providerManager.isProviderRegistered(provider),
      true,
    );
    assert.deepEqual(await oldProvider.getSuggestions({ scopeDescriptor, prefix: "zz" }), []);
    assert.equal((await provider.getSuggestions({ scopeDescriptor, prefix: "zz" })).length, 4);
  });

  it("registers the same provider again after autocomplete is reactivated", async () => {
    await lumine.packages.deactivatePackage("autocomplete");
    editor.setText("zzdo");
    editor.moveToEndOfLine();
    await lumine.commands.dispatch(editorElement, "snippets:expand");
    assert.equal(editor.getSelectedText(), "work");

    autocomplete = (await lumine.packages.activatePackage("autocomplete")).mainModule;
    assert.equal(
      autocomplete.autocompleteManager.providerManager.isProviderRegistered(provider),
      true,
    );
    assert.equal((await provider.getSuggestions({ scopeDescriptor, prefix: "zz" })).length, 4);
  });
});
