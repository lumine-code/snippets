const { CompositeDisposable } = require("lumine");

module.exports = class SnippetsAvailable {
  constructor(snippets, window = lumine.workspace.getMainWindow()) {
    this.snippets = snippets;
    this.disposables = new CompositeDisposable();
    this.selectListHost = lumine.workspace.addSelectList(
      {
        items: [],
        getItemId: (snippet) => snippet.id,
        search: {
          getPrimaryText: (snippet) => snippet.prefix ?? "",
          getFilterText: (snippet) => snippet.searchText,
        },
        renderItem: (snippet) => ({
          primary: snippet.prefix,
          secondary: snippet.name,
        }),
        commands: {
          "snippets:insert-selected-snippet": {
            description: "Insert the selected snippet at every cursor.",
            isAvailable: () =>
              Boolean(this.editor && !this.editor.isDestroyed() && !this.editor.isReadOnly()),
            didDispatch: (event) => this.insertSnippet(event.detail.item),
          },
          "snippets:close-empty-list": {
            description: "Close the list when no snippet matches.",
            didDispatch: () => true,
          },
        },
        actions: [
          {
            command: "snippets:insert-selected-snippet",
            context: "item",
            primary: true,
            disposition: "close",
          },
          {
            command: "snippets:close-empty-list",
            context: "dialog",
            when: ({ item }) => item == null,
            primary: true,
            disposition: "complete",
          },
        ],
      },
      { item: this, className: "available-snippets", crumb: "Snippets", window },
    );
    this.selectList = this.selectListHost.getModel();
    this.disposables.add(
      this.selectListHost.onDidHide(() => {
        this.clearEditor();
      }),
      this.selectListHost.onDidCancel(() => {
        this.clearEditor();
      }),
    );
    this.element = this.selectList.getElement();
    this.disposables.add(
      lumine.commands.add(this.element, {
        "snippets:available": () => this.cancel(),
      }),
    );
  }

  async toggle(editor) {
    const target = editor;
    if (this.selectListHost.isVisible()) {
      this.cancel();
    } else {
      this.clearEditor();
      this.editor = editor;
      this.editorDestroySubscription = editor.onDidDestroy(() => {
        if (this.editor === editor) this.cancel();
      });
      await this.populate();
      if (this.selectListHost.isDestroyed() || this.editor !== target || target.isDestroyed())
        return;
      return this.selectListHost.show();
    }
  }

  cancel() {
    this.selectListHost.cancel();
  }

  destroy() {
    this.clearEditor();
    this.disposables.dispose();
    return this.selectListHost.destroy();
  }

  insertSnippet(snippet) {
    if (!this.editor || this.editor.isDestroyed() || this.editor.isReadOnly()) return false;
    for (const cursor of this.editor.getCursors()) {
      this.snippets.insert(snippet.bodyText, this.editor, cursor);
    }
  }

  clearEditor() {
    this.editorDestroySubscription?.dispose();
    this.editorDestroySubscription = null;
    this.editor = null;
  }

  populate() {
    const snippets = [];
    for (const item of Object.values(this.snippets.snippetAttributesForEditor(this.editor))) {
      if (typeof item?.body !== "string") continue;
      const { id, prefix, name, body } = item;
      snippets.push({
        id,
        prefix,
        name,
        bodyText: body,
        searchText: [prefix, name].filter(Boolean).join(" "),
      });
    }
    return this.selectList.setItems(snippets);
  }
};
