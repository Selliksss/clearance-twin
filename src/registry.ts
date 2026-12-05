/**
 * The probe registry.
 *
 * A probe declares what it needs and what it answers, and the runner asks it
 * whether it applies. The point of the registry is that adding a probe is adding
 * one file and one line, and that "not applicable" is a value a probe can return
 * rather than a silence.
 *
 * See SPEC-probes for the five probes this was built from; four more were added on the
 * same machinery during the window, and the registry is what makes that one file and
 * one line each.
 */
import type { Row } from "./types.ts";
import type { Target } from "./target.ts";

export interface Probe {
  /** "A" through "I". */
  id: string;
  /** One line, what it answers. */
  question: string;
  /**
   * Does this probe apply to this target? Returning false is not an error: it
   * means the probe would have nothing to look at, and the report says so.
   */
  applies(target: Target): boolean;
  /**
   * Run it. Every row carries its evidence, or the contract drops it.
   *
   * May be async: Probe C reads the project's prose, which means the file system.
   * The runner awaits whatever comes back, so a probe that is cheap stays cheap
   * and one that is not is not forced to pretend.
   */
  run(target: Target): Row[] | Promise<Row[]>;
}

/** The probes, in the order they appear in the report. */
export const PROBES: Probe[] = [];

export function register(probe: Probe): void {
  PROBES.push(probe);
}

/** The probes that apply to this target, in registration order. */
export function applicable(target: Target): Probe[] {
  return PROBES.filter((p) => p.applies(target));
}

/** The probes that do not apply, for the report to name rather than hide. */
export function notApplicable(target: Target): Probe[] {
  return PROBES.filter((p) => !p.applies(target));
}
