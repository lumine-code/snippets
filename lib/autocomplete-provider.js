module.exports = class SnippetsProvider {
  constructor(snippets) {
    this.snippets = snippets;
    this.activationGeneration = snippets.activationGeneration;
    this.scopeSelector = "*";
    this.inclusionPriority = 1;
    this.suggestionPriority = 2;
    this.filterSuggestions = true;
    this.byScope = new WeakMap();
  }

  isAvailable(scopeDescriptor) {
    return (
      this.activationGeneration === this.snippets.activationGeneration &&
      this.snippets.subscriptions != null &&
      lumine.config.get("snippets.enableAutocomplete", { scope: scopeDescriptor }) !== false
    );
  }

  async getSuggestions({ editor, scopeDescriptor, prefix, signal }) {
    if (editor?.getGrammar() === lumine.grammars.nullGrammar) return [];
    if (!prefix || signal?.aborted || !this.isAvailable(scopeDescriptor)) return [];
    if (
      !(await this.snippets.waitForSnippetsLoaded()) ||
      signal?.aborted ||
      editor?.getGrammar() === lumine.grammars.nullGrammar ||
      !this.isAvailable(scopeDescriptor)
    ) {
      return [];
    }

    // Cache only matching metadata. The request-specific suggestions belong
    // to the caller, which can mutate or filter them independently.
    const table = this.snippets.snippetAttributesForScopes(scopeDescriptor);
    if (!table || typeof table !== "object") return [];
    let groups = this.byScope.get(table);
    if (!groups) {
      groups = new Map();
      this.byScope.set(table, groups);
    }
    const first = prefix[0].toLowerCase();
    let matches = groups.get(first);
    if (!matches) {
      matches = Object.values(table).filter(
        (snippet) =>
          typeof snippet?.body === "string" &&
          snippet.prefix &&
          snippet.prefix[0].toLowerCase() === first,
      );
      matches.sort((a, b) => a.prefix.localeCompare(b.prefix));
      groups.set(first, matches);
    }
    return matches.map((snippet) => ({
      type: "snippet",
      text: snippet.prefix,
      replacementPrefix: prefix,
      rightLabel: snippet.name,
      rightLabelHTML: snippet.rightLabelHTML,
      leftLabel: snippet.leftLabel,
      leftLabelHTML: snippet.leftLabelHTML,
      description: snippet.description,
      descriptionMoreURL: snippet.descriptionMoreURL,
    }));
  }

  onDidInsertSuggestion({ editor }) {
    if (editor.getGrammar() === lumine.grammars.nullGrammar) return;
    const scope = editor.getLastCursor()?.getScopeDescriptor();
    if (!this.isAvailable(scope)) return;
    return lumine.commands.dispatch(lumine.views.getView(editor), "snippets:expand");
  }
};
