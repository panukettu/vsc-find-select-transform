import { describe, expect, test } from "bun:test";

import {
  accept,
  backspace,
  cycle,
  startState,
  statusText,
  typeText,
  type JumpContext,
  type JumpState,
} from "../../src/jump/session";

const text = "foo bar\nfoo baz\nfoo qux";
const ctx = (over: Partial<JumpContext> = {}): JumpContext => ({
  text,
  cursor: 0,
  viewportStart: 0,
  viewportEnd: text.length,
  mode: "auto",
  ...over,
});
const update = (step: ReturnType<typeof typeText>): JumpState => {
  if (step.kind !== "update") throw new Error(`expected update, got ${step.kind}`);
  return step.state;
};

describe("session", () => {
  test("keeps narrowing while several matches remain, jumps on a unique one", () => {
    const s1 = update(typeText(startState("forward", "auto"), "f", ctx()));
    // Cursor sits on the first "foo", which is excluded in auto mode.
    expect(s1.matches.map((m) => m.from)).toEqual([8, 16]);
    const s2 = update(typeText(s1, "o", ctx()));
    expect(s2.query).toBe("fo");
    const s3 = update(typeText(s2, "o ", ctx()));
    expect(s3.matches).toHaveLength(2);
    expect(typeText(s3, "q", ctx())).toEqual({ kind: "jump", match: { from: 16, to: 21 } });
  });

  test("backspace shrinks the query and cancels when empty", () => {
    const s = update(typeText(startState("forward", "auto"), "ba", ctx()));
    const back = update(backspace(s, ctx()));
    expect(back.query).toBe("b");
    expect(backspace(startState("forward", "auto"), ctx())).toEqual({ kind: "cancel" });
  });

  test("cycle wraps and accept jumps to the active match", () => {
    const s = update(typeText(startState("forward", "auto"), "ba", ctx()));
    expect(s.matches).toHaveLength(2);
    expect(cycle(s, -1).activeIndex).toBe(1);
    expect(cycle(cycle(s, 1), 1).activeIndex).toBe(0);
    expect(accept(cycle(s, 1))).toEqual({ kind: "jump", match: s.matches[1]! });
    expect(accept(startState("forward", "auto"))).toEqual({ kind: "cancel" });
  });

  test("status text stays compact", () => {
    expect(statusText(startState("forward", "auto"))).toBe("›");
    expect(statusText(startState("backward", "directional"))).toBe("‹");
    expect(statusText(startState("forward", "full"))).toBe("»");
    const s = update(typeText(startState("forward", "auto"), "ba", ctx()));
    expect(statusText(s)).toBe("› ba 1/2");
    const none = update(typeText(startState("forward", "auto"), "zz", ctx()));
    expect(statusText(none)).toBe("» zz 0/0");
    const long = update(typeText(startState("forward", "auto"), "abcdefghijklmnop", ctx()));
    expect(statusText(long)).toBe("» …fghijklmnop 0/0");
  });
});
