const { describe, beforeEach, afterEach, it } = require("node:test");
const assert = require("node:assert/strict");
const { Disposable } = require("lumine");
const path = require("path");

describe("snippets lifecycle", () => {
  // Processing fixtures use a real grammar; None deliberately disables this package.
  beforeEach(async () => {
    await lumine.packages.activatePackage("language-text");
  });

  let Snippets, loadAll;

  beforeEach(async (t) => {
    await lumine.packages.deactivatePackage("snippets");
    Snippets = require("../../lib/snippets");
    loadAll = Snippets.loadAll;
    t.mock.method(Snippets, "loadAll", () => {});
    t.mock.method(Snippets, "getUserSnippetsPath", () => "");
    t.mock.method(Snippets, "watchUserSnippets", (callback) => callback(new Disposable()));
  });

  afterEach(async () => {
    await lumine.packages.deactivatePackage("snippets");
  });

  it("settles deferred indexing when deactivated before the loading microtask", async () => {
    Snippets.activate({ signal: new AbortController().signal });
    const loading = Snippets.loadingPromise;
    let result = "pending";
    loading.then((value) => (result = value));
    Snippets.deactivate();
    await Promise.resolve();
    await Promise.resolve();

    assert.equal(result, false);
    assert.equal(Snippets.loadAll.mock.callCount(), 0);
    assert.equal(Snippets.watchUserSnippets.mock.callCount(), 0);
  });

  it("does not start indexing or watching after its activation signal is aborted", async () => {
    const controller = new AbortController();
    Snippets.activate({ signal: controller.signal });
    const loading = Snippets.loadingPromise;
    controller.abort();
    let result = "pending";
    loading.then((value) => (result = value));
    await Promise.resolve();
    await Promise.resolve();
    Snippets.deactivate();

    assert.equal(result, false);
    assert.equal(Snippets.loadAll.mock.callCount(), 0);
    assert.equal(Snippets.watchUserSnippets.mock.callCount(), 0);
  });

  it("rebuilds dynamic command ownership on every activation", async () => {
    const editor = await lumine.workspace.open(
      path.join(__dirname, "../../spec", "fixtures", "sample.js"),
    );
    await lumine.packages.activatePackage("language-javascript");
    await lumine.packages.activatePackage("language-python");
    await lumine.packages.activatePackage("language-html");
    await lumine.packages.activatePackage("snippets");
    Snippets.doneLoading();
    assert.equal(Snippets.loaded, true);

    await lumine.packages.deactivatePackage("snippets");
    assert.equal(lumine.packages.getPackageLifecycleState("snippets"), "loaded");

    await lumine.packages.activatePackage("snippets");
    assert.equal(Snippets.loaded, false);

    await lumine.packages.deactivatePackage("snippets");
    await lumine.packages.activatePackage("snippets");
    assert.equal(Snippets.loaded, false);
    editor.destroy();
  });

  it("invalidates an aborted load before its pending callbacks can publish", async (t) => {
    const controller = new AbortController();
    const generation = 100;
    Snippets.activationGeneration = generation;
    let finishBundledLoad;
    t.mock.method(Snippets, "loadBundledSnippets", (callback) => (finishBundledLoad = callback));
    t.mock.method(Snippets, "loadPackageSnippets", () => {});
    t.mock.method(Snippets, "doneLoading", () => {});

    const loading = loadAll.call(Snippets, generation, controller.signal);
    controller.abort();

    assert.equal(await loading, false);
    assert.equal(Snippets.activationGeneration, generation + 1);
    finishBundledLoad({ "/old/snippets.json": { ".source.js": {} } });
    assert.equal(Snippets.loadPackageSnippets.mock.callCount(), 0);
    assert.equal(Snippets.doneLoading.mock.callCount(), 0);
  });
});
