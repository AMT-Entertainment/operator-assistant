import type { MotionMode } from "../../core/types";

export const MOTION_TOKENS = {
  duration: {
    instant: 90,
    quick: 160,
    base: 240,
    slow: 400,
    ambient: 3200,
  },
  easing: {
    standard: "cubic-bezier(0.2, 0.0, 0.0, 1.0)",
    accelerate: "cubic-bezier(0.4, 0.0, 1.0, 1.0)",
    ambient: "ease-in-out",
  },
} as const;

export function resolveEffectiveMotion(
  settingMode: MotionMode,
  reduceMotionFlag: boolean
): MotionMode {
  if (settingMode === "off") return "off";
  if (reduceMotionFlag || settingMode === "reduced") return "reduced";
  if (
    typeof window !== "undefined" &&
    window.matchMedia?.("(prefers-reduced-motion: reduce)").matches
  ) {
    return "reduced";
  }
  return "full";
}
