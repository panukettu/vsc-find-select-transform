import * as assert from "node:assert";

import * as vscode from "vscode";

import type * as extension from "../../src/extension";

const text = ["foo bar", "foo baz", "foo qux", "bar end"].join("\n");

let ext: extension.SelectTransform;
let editor: vscode.TextEditor;

const type = (s: string) => vscode.commands.executeCommand("type", { text: s });
const run = (name: string) => vscode.commands.executeCommand(`find-select-transform.jump.${name}`);
const jumping = () => ext.getStatus().isJumping;
const cursor = () => editor.document.offsetAt(editor.selection.active);
const anchor = () => editor.document.offsetAt(editor.selection.anchor);
const setCursor = (offset: number) => {
  const pos = editor.document.positionAt(offset);
  editor.selection = new vscode.Selection(pos, pos);
};
const tick = () => new Promise((r) => setTimeout(r, 50));

suite("jump", () => {
  suiteSetup(async () => {
    const found = vscode.extensions.getExtension<extension.SelectTransform>(
      "0xp.find-select-transform",
    );
    assert.ok(found, "Extension not found");
    ext = await found.activate();
    const doc = await vscode.workspace.openTextDocument({ content: text });
    editor = await vscode.window.showTextDocument(doc);
  });

  setup(async () => {
    await run("cancel");
    setCursor(0);
    await tick();
  });

  test("typing narrows and auto-jumps on a unique match without editing", async () => {
    await run("forward");
    assert.ok(jumping());
    await type("f");
    await type("o");
    await type("o ");
    assert.ok(jumping(), "two matches remain");
    await type("q");
    assert.strictEqual(jumping(), false);
    assert.strictEqual(cursor(), text.indexOf("foo qux"));
    assert.strictEqual(editor.document.getText(), text, "typed chars must not be inserted");
  });

  test("Tab cycles, Enter jumps to the active match", async () => {
    await run("forward");
    await type("ba");
    await run("next");
    assert.ok(jumping());
    await run("accept");
    assert.strictEqual(jumping(), false);
    // Nearest first from offset 0 ("foo bar" at 4, "foo baz" at 12, "bar end" at 24).
    assert.strictEqual(cursor(), text.indexOf("baz"));
  });

  test("Shift+Enter extends the selection", async () => {
    await run("forward");
    await type("qu");
    assert.strictEqual(cursor(), text.indexOf("qux"));
    setCursor(0);
    await tick();
    await run("forward");
    await type("ba");
    await run("acceptExtend");
    assert.strictEqual(anchor(), 0);
    assert.strictEqual(cursor(), text.indexOf("bar"));
  });

  test("Escape, empty Backspace and cursor moves cancel", async () => {
    await run("forward");
    await run("cancel");
    assert.strictEqual(jumping(), false);

    await run("forward");
    await type("b");
    await run("backspace");
    assert.ok(jumping());
    await run("backspace");
    assert.strictEqual(jumping(), false);

    await run("forward");
    setCursor(5);
    await tick();
    assert.strictEqual(jumping(), false);
    assert.strictEqual(cursor(), 5);
  });

  test("the type override is released when the motion ends", async () => {
    await run("forward");
    await run("cancel");
    // A leaked registration would throw here and the extension would fall back to an input box.
    const probe = vscode.commands.registerCommand("type", () => {});
    probe.dispose();
    await run("forward");
    await type("qu");
    assert.strictEqual(cursor(), text.indexOf("qux"));
  });

  test("falls back to an input box when another extension owns type", async () => {
    const other = vscode.commands.registerCommand("type", () => {});
    try {
      await run("forward");
      assert.ok(jumping());
      await run("cancel");
      assert.strictEqual(jumping(), false);
    } finally {
      other.dispose();
    }
  });
});
