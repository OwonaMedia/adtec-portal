import { flagOn } from "./social-env";

const OFF = new Set(["0", "false", "off", "no"]);

// Standard aus. Nur ein ausdrückliches An legt Reels an und gibt sie an den Worker.
export function reelsEnabled(env: NodeJS.ProcessEnv): boolean {
  return flagOn(env.REELS_ENABLED);
}

// Standard an. Der Worker rendert höchstens zur Vorschau und veröffentlicht nicht.
export function reelsTestMode(env: NodeJS.ProcessEnv): boolean {
  const value = (env.REELS_TEST_MODE ?? "").trim().toLowerCase();
  if (OFF.has(value)) return false;
  return true;
}

export function reelsMode(env: NodeJS.ProcessEnv): "disabled" | "test" | "live" {
  if (!reelsEnabled(env)) return "disabled";
  return reelsTestMode(env) ? "test" : "live";
}
