import type { JumpController } from "../jump/controller";
import { Command } from "./command";

/** Jump motion commands; the in-motion keys are bound under `find-select-transform.jumpActive`. */
export const createJumpCommands = (jump: JumpController) => [
  new Command("jump.forward", () => jump.start("forward")),
  new Command("jump.backward", () => jump.start("backward")),
  new Command("jump.cancel", () => jump.end(), { editor: false }),
  new Command("jump.accept", () => jump.accept(false), { editor: false }),
  new Command("jump.acceptExtend", () => jump.accept(true), { editor: false }),
  new Command("jump.next", () => jump.cycle(1), { editor: false }),
  new Command("jump.previous", () => jump.cycle(-1), { editor: false }),
  new Command("jump.backspace", () => jump.backspace(), { editor: false }),
];
