const { describe, beforeEach, afterEach, it } = require("node:test");
const assert = require("node:assert/strict");
const path = require("path");
const fs = require("fs");
const wait = timeoutPromise;

describe("Snippet Loading", () => {
  let configDirPath, snippetsService;

  beforeEach(async (testContext) => {
    await lumine.packages.deactivatePackage("snippets");
    configDirPath = globalThis.createTempDirectory("lumine-config-dir-");
    testContext.mock.method(lumine, "getConfigDirPath", () => configDirPath);

    testContext.mock.method(console, "warn", () => {});
    if (lumine.notifications != null) {
      testContext.mock.method(lumine.notifications, "addError", () => {});
    }

    testContext.mock.method(lumine.packages, "getLoadedPackages", () => [
      lumine.packages.loadPackage(
        path.join(__dirname, "../../spec", "fixtures", "package-with-snippets"),
      ),
      lumine.packages.loadPackage(
        path.join(__dirname, "../../spec", "fixtures", "package-with-broken-snippets"),
      ),
    ]);
  });

  afterEach(async () => {
    await lumine.packages.deactivatePackage("snippets");
    lumine.packages.getLoadedPackages.mock.restore();
    // Give `pathwatcher` some room to breathe.
    await wait(50);
  });

  // Activation readiness includes bundled, package, and user snippets.
  async function activateSnippetsPackage() {
    const { mainModule } = await lumine.packages.activatePackage("snippets");
    snippetsService = mainModule.provideSnippets();

    await conditionPromise(
      () => snippetsService.bundledSnippetsLoaded(),
      "all snippets to load",
      3000,
    );
  }

  it("loads the bundled snippet template snippets", async () => {
    await activateSnippetsPackage();

    const jsonSnippet = snippetsService.snippetsForScopes([".source.json"])["snip"];
    assert.equal(jsonSnippet.name, "Lumine Snippet");
    assert.equal(jsonSnippet.prefix, "snip");
    assert.ok(jsonSnippet.body.includes('"prefix":'));
    assert.ok(jsonSnippet.body.includes('"body":'));
    assert.ok(jsonSnippet.tabStopList.length > 0);

    const csonSnippet = snippetsService.snippetsForScopes([".source.coffee"])["snip"];
    assert.equal(csonSnippet.name, "Lumine Snippet");
    assert.equal(csonSnippet.prefix, "snip");
    assert.ok(csonSnippet.body.includes("'prefix':"));
    assert.ok(csonSnippet.body.includes("'body':"));
    assert.ok(csonSnippet.tabStopList.length > 0);
  });

  it("settles an empty package catalogue synchronously", async (testContext) => {
    await activateSnippetsPackage();
    lumine.packages.getLoadedPackages.mock.mockImplementation(() => []);
    const main = lumine.packages.getActivePackage("snippets").mainModule;
    let returned = false;
    const callback = testContext.mock.fn((snippets) => {
      assert.equal(returned, false);
      assert.deepEqual(snippets, {});
    });
    main.loadPackageSnippets(callback);
    returned = true;
    assert.equal(callback.mock.callCount(), 1);
  });

  it("keeps package precedence when parallel snippet directories finish in reverse order", async (testContext) => {
    await activateSnippetsPackage();
    const main = lumine.packages.getActivePackage("snippets").mainModule;
    lumine.packages.getLoadedPackages.mock.mockImplementation(() => [
      { name: "first", path: path.join(configDirPath, "first") },
      { name: "second", path: path.join(configDirPath, "second") },
    ]);
    const reads = [];
    testContext.mock.method(main, "loadSnippetsDirectory", (_directory, done) => reads.push(done));
    const callback = testContext.mock.fn();
    main.loadPackageSnippets(callback);
    assert.equal(reads.length, 2);
    reads[1](null, { shared: "second" });
    assert.equal(callback.mock.callCount(), 0);
    reads[0](null, { shared: "first" });
    assert.deepEqual(globalThis.callArgs(callback), [[{ shared: "second" }]]);
  });

  it("loads non-hidden snippet files from lumine packages with snippets directories", async () => {
    await activateSnippetsPackage();

    let snippet = snippetsService.snippetsForScopes([".test"])["test"];
    assert.equal(snippet.prefix, "test");
    assert.equal(snippet.body, "testing 123");

    snippet = snippetsService.snippetsForScopes([".test"])["testd"];
    assert.equal(snippet.prefix, "testd");
    assert.equal(snippet.body, "testing 456");
    assert.equal(snippet.description, "a description");
    assert.equal(snippet.descriptionMoreURL, "http://google.com");

    snippet = snippetsService.snippetsForScopes([".test"])["testlabelleft"];
    assert.equal(snippet.prefix, "testlabelleft");
    assert.equal(snippet.body, "testing 456");
    assert.equal(snippet.leftLabel, "a label");

    snippet = snippetsService.snippetsForScopes([".test"])["testhtmllabels"];
    assert.equal(snippet.prefix, "testhtmllabels");
    assert.equal(snippet.body, "testing 456");
    assert.equal(snippet.leftLabelHTML, '<span style="color:red">Label</span>');
    assert.equal(snippet.rightLabelHTML, '<span style="color:white">Label</span>');
  });

  it("registers a command if a package snippet defines one", async () => {
    const pack = await lumine.packages.activatePackage("snippets");
    await pack.mainModule.waitForSnippetsLoaded();

    assert.equal(
      "package-with-snippets:test-command-name" in lumine.commands.registeredCommands,
      true,
    );
  });

  it("logs a warning if package snippets files cannot be parsed", async () => {
    await activateSnippetsPackage();

    // Warn about invalid-file, but don't even try to parse a hidden file
    assert.ok(console.warn.mock.callCount() > 0);
    assert.match(
      console.warn.mock.calls.at(-1).arguments[0],
      /Error reading.*package-with-broken-snippets/,
    );
  });

  describe("::loadPackageSnippets(callback)", () => {
    const jsPackage = () => {
      const pack = lumine.packages.loadPackage("language-javascript");
      assert.equal(lumine.packages.isBundledPackage(pack.name), true);
      return pack;
    };

    beforeEach(async () => {
      // simulate a list of packages where the javascript core package is returned at the end
      lumine.packages.getLoadedPackages.mock.mockImplementation(() => [
        lumine.packages.loadPackage(
          path.join(__dirname, "../../spec", "fixtures", "package-with-snippets"),
        ),
        jsPackage(),
      ]);
    });

    it("allows other packages to override core packages' snippets", async () => {
      await lumine.packages.activatePackage("language-javascript");

      await activateSnippetsPackage();

      const snippet = snippetsService.snippetsForScopes([".source.js"])["log"];
      assert.equal(snippet.body, "from-a-community-package");
    });
  });

  describe("::onDidLoadSnippets(callback)", () => {
    it("publishes a disposable readiness subscription that sees the complete inventory", async (testContext) => {
      let reportReady;
      const ready = new Promise((resolve) => (reportReady = resolve));
      const cancelled = testContext.mock.fn();
      const consumer = lumine.packages.serviceHub.consume("snippets", "^1.0.0", (service) => {
        assert.equal(service.bundledSnippetsLoaded(), false);
        service.onDidLoadSnippets(cancelled).dispose();
        return service.onDidLoadSnippets(() => reportReady(service));
      });

      try {
        await lumine.packages.activatePackage("snippets");
        const service = await ready;
        assert.equal(service.bundledSnippetsLoaded(), true);
        assert.equal(service.snippetsForScopes([".test"]).test.body, "testing 123");
        assert.equal(cancelled.mock.callCount(), 0);
      } finally {
        consumer.dispose();
      }
    });
  });

  describe("when ~/.lumine/snippets.json exists", () => {
    let snippet;
    beforeEach(async () => {
      fs.mkdirSync(configDirPath, { recursive: true });
      fs.writeFileSync(
        path.join(configDirPath, "snippets.json"),
        `\
{
  // JSON comments are supported in user configuration files.
  ".foo": {
    "foo snippet": {
      "prefix": "foo",
      "body": "bar1"
    }
  }
}\
`,
      );
      await activateSnippetsPackage();
    });

    it("loads the snippets from that file", () => {
      snippet = snippetsService.snippetsForScopes([".foo"])["foo"];

      assert.equal(snippet.name, "foo snippet");
      assert.equal(snippet.prefix, "foo");
      assert.equal(snippet.body, "bar1");
    });

    describe("when that file changes", () => {
      it("reloads the snippets", async () => {
        fs.mkdirSync(configDirPath, { recursive: true });
        // The user snippets watcher arms asynchronously after activation, so
        // rewrite until the change is observed: a single write could land
        // before the watcher is armed and would never be reported.
        await conditionPromise(() => {
          fs.writeFileSync(
            path.join(configDirPath, "snippets.json"),
            `\
{
".foo": {
  "foo snippet": {
    "prefix": "foo",
    "body": "bar2"
  }
}
}\
`,
          );
          const snippet = snippetsService.snippetsForScopes([".foo"])["foo"];
          return snippet && snippet.body === "bar2";
        }, "snippets to be changed");

        fs.mkdirSync(configDirPath, { recursive: true });
        fs.writeFileSync(path.join(configDirPath, "snippets.json"), "");

        await conditionPromise(() => {
          let result = snippetsService.snippetsForScopes([".foo"])["foo"];
          return !result;
        }, "snippets to be removed");
      });
    });
  });

  describe("when ~/.lumine/snippets.cson exists", () => {
    beforeEach(async () => {
      fs.mkdirSync(configDirPath, { recursive: true });
      fs.writeFileSync(
        path.join(configDirPath, "snippets.cson"),
        `\
".foo":
  "foo snippet":
    "prefix": "foo"
    "body": "bar1"\
`,
      );
      await activateSnippetsPackage();
    });

    it("loads the snippets from that file", async () => {
      let snippet;

      await conditionPromise(() => {
        snippet = snippetsService.snippetsForScopes([".foo"])["foo"];
        return snippet;
      });

      assert.equal(snippet.name, "foo snippet");
      assert.equal(snippet.prefix, "foo");
      assert.equal(snippet.body, "bar1");
    });

    describe("when that file changes", () => {
      it("reloads the snippets", async () => {
        fs.mkdirSync(configDirPath, { recursive: true });
        // See the snippets.json twin above: rewrite until observed, because
        // the watcher arms asynchronously after activation.
        await conditionPromise(() => {
          fs.writeFileSync(
            path.join(configDirPath, "snippets.cson"),
            `\
".foo":
  "foo snippet":
    "prefix": "foo"
    "body": "bar2"\
`,
          );
          const snippet = snippetsService.snippetsForScopes([".foo"])["foo"];
          return snippet && snippet.body === "bar2";
        }, "snippets to be changed");

        fs.mkdirSync(configDirPath, { recursive: true });
        fs.writeFileSync(path.join(configDirPath, "snippets.cson"), "");

        await conditionPromise(() => {
          const snippet = snippetsService.snippetsForScopes([".foo"])["foo"];
          return snippet == null;
        }, "snippets to be removed");
      });
    });
  });

  it("notifies the user when the user snippets file cannot be loaded", async () => {
    fs.writeFileSync(path.join(configDirPath, "snippets.cson"), '".junk":::');

    await activateSnippetsPackage();

    assert.ok(console.warn.mock.callCount() > 0);
    if (lumine.notifications != null) {
      assert.ok(lumine.notifications.addError.mock.callCount() > 0);
    }
  });

  it("observes an absent user file and removes and restores snippets without reporting missing-file errors", async (testContext) => {
    lumine.packages.getLoadedPackages.mock.mockImplementation(() => []);
    const userPath = path.join(configDirPath, "snippets.json");
    const createWatch = lumine.fileWatchClient.watchFile.bind(lumine.fileWatchClient);
    let watcher;
    testContext.mock.method(lumine.fileWatchClient, "watchFile", (filePath) => {
      const handle = createWatch(filePath);
      if (filePath === userPath) watcher = handle;
      return handle;
    });
    await activateSnippetsPackage();
    await watcher.ready;
    const mainModule = lumine.packages.getActivePackage("snippets").mainModule;
    await conditionPromise(() => !mainModule.isHandlingUserSnippetsChange);
    assert.equal(console.warn.mock.callCount(), 0);
    assert.equal(lumine.notifications.addError.mock.callCount(), 0);

    const current = () => snippetsService.snippetsForScopes([".watch-spec"])["watch-spec"];
    const write = (body) =>
      fs.writeFileSync(
        userPath,
        JSON.stringify({
          ".watch-spec": { "watched snippet": { prefix: "watch-spec", body } },
        }),
      );
    write("first");
    await conditionPromise(() => current()?.body === "first");
    fs.unlinkSync(userPath);
    await conditionPromise(() => !current());
    write("recreated");
    await conditionPromise(() => current()?.body === "recreated");
    assert.equal(console.warn.mock.callCount(), 0);
    assert.equal(lumine.notifications.addError.mock.callCount(), 0);
  });

  describe("packages-with-snippets-disabled feature", () => {
    it("keeps exactly one independent inventory entry across disable and re-enable cycles", async (t) => {
      const original = lumine.config.get("core.packagesWithSnippetsDisabled");
      t.after(() => lumine.config.set("core.packagesWithSnippetsDisabled", original));
      lumine.config.set("core.packagesWithSnippetsDisabled", []);
      await activateSnippetsPackage();
      const selector = ".package-with-snippets-unique-scope";
      for (const disabled of [true, false, true, false]) {
        lumine.config.set(
          "core.packagesWithSnippetsDisabled",
          disabled ? ["package-with-snippets"] : [],
        );
        const rows = snippetsService
          .getUnparsedSnippets()
          .filter((row) => row.selectorString === selector);
        assert.equal(rows.length, 1);
        const [raw] = Object.values(rows[0].properties.snippets);
        const effective = snippetsService.snippetsForScopes([selector]);
        assert.equal(Object.keys(effective).length, disabled ? 0 : 1);
        if (!disabled) assert.equal(effective[raw.prefix].bodyText, raw.body);
        raw.body = "modified outside the package";
        assert.notEqual(
          snippetsService.getUnparsedSnippets().find((row) => row.selectorString === selector)
            .properties.snippets[raw.prefix].body,
          raw.body,
        );
      }
    });
    it("disables no snippets if the config option is empty", async () => {
      const originalConfig = lumine.config.get("core.packagesWithSnippetsDisabled");
      lumine.config.set("core.packagesWithSnippetsDisabled", []);

      await activateSnippetsPackage();
      const snippets = snippetsService.snippetsForScopes([".package-with-snippets-unique-scope"]);
      assert.equal(Object.keys(snippets).length, 1);
      lumine.config.set("core.packagesWithSnippetsDisabled", originalConfig);
    });

    it("still includes a disabled package's snippets in the list of unparsed snippets", async () => {
      let originalConfig = lumine.config.get("core.packagesWithSnippetsDisabled");
      lumine.config.set("core.packagesWithSnippetsDisabled", []);

      await activateSnippetsPackage();
      lumine.config.set("core.packagesWithSnippetsDisabled", ["package-with-snippets"]);
      const allSnippets = snippetsService.getUnparsedSnippets();
      const scopedSnippet = allSnippets.find(
        (s) => s.selectorString === ".package-with-snippets-unique-scope",
      );
      assert.notEqual(scopedSnippet, undefined);
      lumine.config.set("core.packagesWithSnippetsDisabled", originalConfig);
    });

    it("never loads a package's snippets when that package is disabled in config", async () => {
      const originalConfig = lumine.config.get("core.packagesWithSnippetsDisabled");
      lumine.config.set("core.packagesWithSnippetsDisabled", ["package-with-snippets"]);

      await activateSnippetsPackage();
      const snippets = snippetsService.snippetsForScopes([".package-with-snippets-unique-scope"]);
      assert.equal(Object.keys(snippets).length, 0);
      lumine.config.set("core.packagesWithSnippetsDisabled", originalConfig);
    });

    it("unloads and/or reloads snippets from a package if the config option is changed after activation", async () => {
      const originalConfig = lumine.config.get("core.packagesWithSnippetsDisabled");
      lumine.config.set("core.packagesWithSnippetsDisabled", []);

      await activateSnippetsPackage();
      let snippets = snippetsService.snippetsForScopes([".package-with-snippets-unique-scope"]);
      assert.equal(Object.keys(snippets).length, 1);

      // Disable it.
      lumine.config.set("core.packagesWithSnippetsDisabled", ["package-with-snippets"]);
      snippets = snippetsService.snippetsForScopes([".package-with-snippets-unique-scope"]);
      assert.equal(Object.keys(snippets).length, 0);

      // Re-enable it.
      lumine.config.set("core.packagesWithSnippetsDisabled", []);
      snippets = snippetsService.snippetsForScopes([".package-with-snippets-unique-scope"]);
      assert.equal(Object.keys(snippets).length, 1);

      lumine.config.set("core.packagesWithSnippetsDisabled", originalConfig);
    });
  });
});
