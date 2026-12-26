const { describe, beforeEach, afterEach, it } = require("node:test");
const assert = require("node:assert/strict");
const addExamples = require("../helpers/expansion-examples");
const { openSnippetEditor, closeSnippetEditor } = require("../helpers/snippet-editor");

describe("Conditional replacements", () => {
  let editor, Snippets, pressTab;
  beforeEach(async (t) => {
    ({ editor, Snippets, pressTab } = await openSnippetEditor(t));
    addExamples(Snippets, __filename, [
      "ifelse1",
      "ifelse2",
      "ifelse3",
      "vsifelse1",
      "vsifelse2",
      "vsifelse2a",
      "vsifelse3",
    ]);
  });
  afterEach(() => closeSnippetEditor(editor));

  for (const [syntax, trigger, input, match, fallback] of [
    ["VS Code if", "vsifelse1", "", "WAT", ""],
    ["VS Code else", "vsifelse2", "", "", "nah"],
    ["VS Code alternate else", "vsifelse2a", "", "", "nah"],
    ["VS Code if/else", "vsifelse3", "", "WAT", "nah"],
    ["TextMate if", "ifelse1", "", "hey", "foo"],
    ["TextMate else", "ifelse2", "", "", "hey"],
    ["TextMate if/else", "ifelse3", "something ", "Y", "N"],
  ]) {
    it("applies " + syntax + " to matching and nonmatching captures", async () => {
      for (const [word, expected] of [
        ["wat", match],
        ["foo", fallback],
      ]) {
        editor.setText("");
        editor.insertText(trigger);
        await pressTab();
        editor.insertText(input + word);
        assert.equal(editor.getText(), input + word + " " + expected);
        if (word === "wat") await pressTab();
      }
    });
  }
});
