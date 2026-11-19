/** Shared motion tokens (keep in sync with --ease-out-expo in globals.css). */
export const EASE_OUT_EXPO = [0.16, 1, 0.3, 1] as const;

export const DURATION = {
  fast: 0.18,
  base: 0.3,
  slow: 0.4,
} as const;

/** Side drawers (menu, bag, filters) and their scrims share one rhythm. */
export const DRAWER_TRANSITION = { duration: 0.36, ease: EASE_OUT_EXPO } as const;
export const SCRIM_TRANSITION = { duration: 0.24, ease: EASE_OUT_EXPO } as const;

/** Triggers in-view animations a little before elements are fully on screen. */
export const IN_VIEW = { once: true, margin: "0px 0px -8% 0px" } as const;
