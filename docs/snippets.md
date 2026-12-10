# snippets

Query the loaded snippets and expand one into an editor.

|             |                                                   |
| ----------- | ------------------------------------------------- |
| Version     | `1.0.0`                                           |
| Provided by | `provideSnippets()` returning the snippet service |
| Consumed by | `consumeSnippets(service)`                        |
| Owner       | `snippets` (bundled)                              |

Consumed by completion providers that want snippets in their suggestion list, and by settings UIs that list what is available. A package that only wants to _ship_ snippets does not need this service — it puts a `snippets/` directory in its package instead.

## Registration

In your `package.json`:

```json
{
  "consumedServices": {
    "snippets": {
      "versions": { "^1.0.0": "consumeSnippets" }
    }
  }
}
```

## Contract

```ts
type PreparedSnippet = {
  cursors: Cursor[];
  isCurrent(): boolean;
  insert(
    cursor: Cursor,
    options?: { method?: string; adjustIndentation?: boolean },
  ): SnippetExpansion | undefined;
};

type UnparsedSnippet = {
  name: string;
  selector: string;
  body: string;
  packageName: string;
  prefix?: string | null;
  command?: string | null;
};

type SnippetInventoryRecord = {
  name: string; // Source file path.
  properties: { snippets: Record<string, UnparsedSnippet | null> };
};

type Snippets = {
  prepareSnippet?(
    body: string,
    editor: TextEditor,
    cursors?: Cursor[],
    options?: {
      method?: string;
      adjustIndentation?: boolean;
      positions?: Point[];
      signal?: AbortSignal;
    },
  ): PreparedSnippet | null | Promise<PreparedSnippet | null>;
  bundledSnippetsLoaded(): boolean;
  onDidLoadSnippets(callback: () => void): Disposable;
  snippetsForScopes(scopeDescriptor: ScopeDescriptor): Record<string, Snippet>;
  getUnparsedSnippets(): SnippetInventoryRecord[];
  getUserSnippetsPath(): string;
  insertSnippet(
    body: string,
    editor: TextEditor,
    cursor?: Cursor,
    options?: { method?: string },
  ): Promise<SnippetExpansion>;
};
```

| Member                                | Description                                                                                    |
| ------------------------------------- | ---------------------------------------------------------------------------------------------- |
| `bundledSnippetsLoaded()`             | Whether initial loading has finished for this provider activation.                             |
| `onDidLoadSnippets(callback)`         | Subscribe to completion of initial loading for this provider activation. Returns a disposable. |
| `snippetsForScopes(scopeDescriptor)`  | The snippets applying to a scope, keyed by prefix, with the body already parsed.               |
| `getUnparsedSnippets()`               | Every snippet as loaded from disk, before parsing. For listing and editing, not for expansion. |
| `getUserSnippetsPath()`               | The path of the user's own snippets file.                                                      |
| `insertSnippet(body, editor, cursor)` | Expands a snippet body at the cursor and resolves to the live expansion.                       |
| `previewSnippet(body)`                | Parses the template into preview text with default placeholders and performs no editor edits.  |

`insertSnippet` also accepts a fourth `{ method }` argument, which records how the expansion was triggered. Leave it out unless you are reproducing one of the package's own commands.

For a batch, call `prepareSnippet` before changing any text. It parses the body once and resolves clipboard and syntax-dependent comment variables for every supplied cursor. Check `isCurrent()` immediately before the transaction, then call `insert(cursor)` once per captured cursor. Selection ranges may be adjusted during that transaction. `positions` supplies optional lookup locations for comment variables, such as the ends of completion edit ranges. Use `signal` to cancel preparation or retire a prepared expansion. Preparation returns `null` after cancellation or a change to the source, cursor or owner.

## Minimal example

```js
const { Disposable } = require("lumine");

module.exports = {
  consumeSnippets(service) {
    this.snippets = service;
    return new Disposable(() => (this.snippets = null));
  },

  getSuggestions({ editor, bufferPosition, prefix }) {
    if (!this.snippets?.bundledSnippetsLoaded()) return [];
    const scope = editor.scopeDescriptorForBufferPosition(bufferPosition);
    return Object.entries(this.snippets.snippetsForScopes(scope))
      .filter(([snippetPrefix]) => snippetPrefix.startsWith(prefix))
      .map(([snippetPrefix, snippet]) => ({
        snippet: snippet.body,
        replacementPrefix: prefix,
        displayText: snippetPrefix,
        type: "snippet",
      }));
  },
};
```

## Behavior

Snippets load asynchronously from several directories. Inventory queries return the records available so far. To render a complete inventory, subscribe with `onDidLoadSnippets(callback)`, then check `bundledSnippetsLoaded()` to handle a provider that is already ready. The event reaches subscribers registered when the initial inventory becomes available.

`snippetsForScopes` resolves the whole scope chain, so a snippet declared for `.source.js` is returned for a position inside `.source.js .string` too. The keys are prefixes and later sources override earlier ones under the same prefix, with the user's file winning.

`insertSnippet` performs a real expansion with tab stops and mirrors — it is not a text insertion. It returns a Promise because resolving `$CLIPBOARD` crosses to Electron's main process; the resolved expansion stays live until the user tabs out of it or the buffer change invalidates it.

`getUnparsedSnippets` returns one raw record per source path and scope, including inventory for disabled packages. Each record's `name` is its source file path. Its `properties.snippets` table contains entries keyed by prefix or by a generated key for command-only snippets. A `null` value disables the corresponding snippet.

## Teardown

When a provider disappears, dispose its readiness subscriptions and drop the reference to its service. Dispose a view's readiness subscription as soon as the view closes. A later provider activation publishes a new service and has its own readiness. The editor owns any expansion started with `insertSnippet`.

## Versioning

`1.0.0` provided, `^1.0.0` consumed. A change that breaks this shape gets a new service name rather than a new major version, and both sides move in the same release.
