import {
  findJumpMatches,
  type JumpDirection,
  type JumpMatch,
  type JumpMode,
  type JumpSearchResult,
} from "./jump";

/** Editor snapshot the jump search runs against. Offsets are absolute character offsets. */
export type JumpContext = {
  text: string;
  cursor: number;
  viewportStart: number;
  viewportEnd: number;
  mode: JumpMode;
};

export type JumpState = {
  direction: JumpDirection;
  mode: JumpMode;
  scope: JumpSearchResult["scope"];
  query: string;
  matches: JumpMatch[];
  activeIndex: number;
};

export type JumpStep =
  | { kind: "update"; state: JumpState }
  | { kind: "jump"; match: JumpMatch }
  | { kind: "cancel" };

export const startState = (direction: JumpDirection, mode: JumpMode): JumpState => ({
  direction,
  mode,
  scope: mode === "full" ? "full" : "viewport",
  query: "",
  matches: [],
  activeIndex: 0,
});

const search = (state: JumpState, query: string, ctx: JumpContext): JumpState => {
  const { matches, scope } = findJumpMatches(
    ctx.text,
    ctx.cursor,
    ctx.viewportStart,
    ctx.viewportEnd,
    query,
    state.direction,
    ctx.mode,
  );
  return { ...state, mode: ctx.mode, scope, query, matches, activeIndex: 0 };
};

/** Append typed text to the query; jumps as soon as a single match remains. */
export const typeText = (state: JumpState, text: string, ctx: JumpContext): JumpStep => {
  const next = search(state, state.query + text, ctx);
  if (next.matches.length === 1) return { kind: "jump", match: next.matches[0]! };
  return { kind: "update", state: next };
};

/** Drop the last query character; an empty query cancels. */
export const backspace = (state: JumpState, ctx: JumpContext): JumpStep => {
  if (!state.query) return { kind: "cancel" };
  return { kind: "update", state: search(state, state.query.slice(0, -1), ctx) };
};

/** Move the active match by `delta`, wrapping around. */
export const cycle = (state: JumpState, delta: number): JumpState => {
  const len = state.matches.length;
  if (len === 0) return state;
  return { ...state, activeIndex: (((state.activeIndex + delta) % len) + len) % len };
};

/** Jump to the active match, or cancel when there is none. */
export const accept = (state: JumpState): JumpStep => {
  const match = state.matches[state.activeIndex];
  return match ? { kind: "jump", match } : { kind: "cancel" };
};

const MAX_STATUS_QUERY = 12;

/** Compact status text: `›` (`‹` backward, `»` whole file), the end of the query and the match count. */
export const statusText = (state: JumpState): string => {
  const { direction, mode, scope, query, matches, activeIndex } = state;
  const arrow =
    mode === "directional" ? (direction === "forward" ? "›" : "‹") : scope === "full" ? "»" : "›";
  if (!query) return arrow;
  const shown = query.length > MAX_STATUS_QUERY ? `…${query.slice(1 - MAX_STATUS_QUERY)}` : query;
  return `${arrow} ${shown} ${matches.length ? activeIndex + 1 : 0}/${matches.length}`;
};
