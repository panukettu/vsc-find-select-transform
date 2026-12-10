import * as vscode from "vscode";

import { settings } from "../config/config.common";
import type { JumpDirection, JumpMatch, JumpMode } from "./jump";
import {
  accept,
  backspace,
  cycle,
  startState,
  statusText,
  typeText,
  type JumpContext,
  type JumpState,
  type JumpStep,
} from "./session";

type Session = {
  editor: vscode.TextEditor;
  state: JumpState;
  disposables: vscode.Disposable[];
  inputBox?: vscode.InputBox;
};

const jumpMode = (): JumpMode => settings<JumpMode>("jump.mode", "auto") ?? "auto";
const revealType = () =>
  settings<string>("jump.reveal", "center") === "center"
    ? vscode.TextEditorRevealType.InCenter
    : vscode.TextEditorRevealType.InCenterIfOutsideViewport;

/** Absolute offsets of the first..last visible line (folded gaps included, as in panqe). */
const viewport = (editor: vscode.TextEditor): { start: number; end: number } => {
  const doc = editor.document;
  const ranges = editor.visibleRanges;
  if (!ranges.length) return { start: 0, end: doc.getText().length };
  const last = ranges.at(-1)!;
  return {
    start: doc.offsetAt(ranges[0]!.start.with({ character: 0 })),
    end: doc.offsetAt(doc.lineAt(last.end.line).range.end),
  };
};

const contextFor = (editor: vscode.TextEditor): JumpContext => {
  const { start, end } = viewport(editor);
  return {
    text: editor.document.getText(),
    cursor: editor.document.offsetAt(editor.selection.active),
    viewportStart: start,
    viewportEnd: end,
    mode: jumpMode(),
  };
};

/**
 * Multi-char Vim `t`-style jump motion: typed characters narrow the matches and the cursor
 * jumps as soon as one remains. Typing is captured by overriding `type` while active.
 */
export class JumpController implements vscode.Disposable {
  private session: Session | undefined;
  private readonly status = vscode.window.createStatusBarItem(
    vscode.StatusBarAlignment.Left,
    10000,
  );
  private readonly matchDecoration = vscode.window.createTextEditorDecorationType({
    backgroundColor: new vscode.ThemeColor("findSelectTransform.jumpMatchBackground"),
    borderRadius: "2px",
  });
  private readonly primaryDecoration = vscode.window.createTextEditorDecorationType({
    backgroundColor: new vscode.ThemeColor("findSelectTransform.jumpPrimaryMatchBackground"),
    border: "1px solid",
    borderColor: new vscode.ThemeColor("findSelectTransform.jumpPrimaryMatchBorder"),
    borderRadius: "2px",
  });

  /** `setActive` mirrors the active state into a `when`-clause context key. */
  constructor(private readonly setActive: (active: boolean) => unknown) {}

  get active(): boolean {
    return this.session !== undefined;
  }

  /** Start (or restart in another direction) the jump motion in the active editor. */
  start(direction: JumpDirection): void {
    const editor = vscode.window.activeTextEditor;
    if (!editor) return;
    this.end();
    void vscode.commands.executeCommand("hideSuggestWidget");

    const session: Session = {
      editor,
      state: startState(direction, jumpMode()),
      disposables: [],
    };
    this.session = session;

    try {
      // Capture typed characters directly in the editor while the motion is active.
      session.disposables.push(
        vscode.commands.registerCommand("type", (args: { text?: string }) =>
          this.type(args?.text ?? ""),
        ),
      );
    } catch {
      // Another extension (e.g. Vim) owns `type`: read the query from an input box instead.
      session.inputBox = this.openInputBox(session);
    }

    session.disposables.push(
      vscode.window.onDidChangeTextEditorSelection((e) => {
        if (e.textEditor === session.editor) this.end();
      }),
      vscode.window.onDidChangeActiveTextEditor(() => this.end()),
      vscode.workspace.onDidChangeTextDocument((e) => {
        if (e.document === session.editor.document && e.contentChanges.length) this.end();
      }),
      vscode.window.onDidChangeWindowState((e) => {
        if (!e.focused) this.end();
      }),
    );

    void this.setActive(true);
    this.render();
  }

  type(text: string): void {
    const session = this.session;
    if (!session || !text) return;
    if (text === "\n") return this.accept(false);
    this.apply(typeText(session.state, text, contextFor(session.editor)));
  }

  backspace(): void {
    if (this.session) this.apply(backspace(this.session.state, contextFor(this.session.editor)));
  }

  cycle(delta: number): void {
    const session = this.session;
    if (!session || session.state.matches.length === 0) return;
    session.state = cycle(session.state, delta);
    this.reveal(session.editor, session.state.matches[session.state.activeIndex]!);
    this.render();
  }

  accept(extend: boolean): void {
    if (this.session) this.apply(accept(this.session.state), extend);
  }

  /** Leave jump mode without moving the cursor. */
  end(): void {
    const session = this.session;
    if (!session) return;
    this.session = undefined;
    for (const d of session.disposables) d.dispose();
    session.inputBox?.dispose();
    session.editor.setDecorations(this.matchDecoration, []);
    session.editor.setDecorations(this.primaryDecoration, []);
    this.status.hide();
    void this.setActive(false);
  }

  dispose(): void {
    this.end();
    this.status.dispose();
    this.matchDecoration.dispose();
    this.primaryDecoration.dispose();
  }

  private apply(step: JumpStep, extend = false): void {
    const session = this.session;
    if (!session) return;
    if (step.kind === "cancel") return this.end();
    if (step.kind === "jump") return this.jump(session.editor, step.match, extend);
    session.state = step.state;
    this.render();
  }

  private jump(editor: vscode.TextEditor, match: JumpMatch, extend: boolean): void {
    // End first so the selection change below isn't treated as a cancel.
    this.end();
    const head = editor.document.positionAt(match.from);
    const anchor = extend ? editor.selection.anchor : head;
    editor.selection = new vscode.Selection(anchor, head);
    this.reveal(editor, match);
  }

  private reveal(editor: vscode.TextEditor, match: JumpMatch): void {
    const pos = editor.document.positionAt(match.from);
    editor.revealRange(new vscode.Range(pos, pos), revealType());
  }

  private render(): void {
    const session = this.session;
    if (!session) return;
    const { editor, state } = session;
    const toRange = (m: JumpMatch) =>
      new vscode.Range(editor.document.positionAt(m.from), editor.document.positionAt(m.to));
    const primary = state.matches[state.activeIndex];
    editor.setDecorations(
      this.matchDecoration,
      state.matches.filter((m) => m !== primary).map(toRange),
    );
    editor.setDecorations(this.primaryDecoration, primary ? [toRange(primary)] : []);

    const text = statusText(state);
    this.status.text = text;
    this.status.show();
    if (session.inputBox) session.inputBox.prompt = text;
  }

  private openInputBox(session: Session): vscode.InputBox {
    const box = vscode.window.createInputBox();
    box.placeholder = "type to jump…";
    box.onDidChangeValue((value) => {
      if (this.session !== session) return;
      // Recompute from scratch so edits anywhere in the box behave like typing/backspace.
      const fresh = startState(session.state.direction, jumpMode());
      this.apply(
        value
          ? typeText(fresh, value, contextFor(session.editor))
          : { kind: "update", state: fresh },
      );
    });
    box.onDidAccept(() => this.accept(false));
    box.onDidHide(() => {
      if (this.session === session) this.end();
    });
    box.show();
    return box;
  }
}
