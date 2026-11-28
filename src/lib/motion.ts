import type { Transition, Variants } from "motion/react";

/**
 * Motion rules for a tool people use all day. Page-entrance fades and staggers
 * were removed (team feedback, Nov 2026): content appears at once. The presets
 * stay as no-ops so screens keep their structure; only dialogs, drawers and
 * small state changes still move.
 */
export const EASE_OUT = [0.22, 1, 0.36, 1] as const;

export const DUR = { fast: 0.15, base: 0.22, slow: 0.3 } as const;

export const springSnappy: Transition = { type: "spring", stiffness: 520, damping: 40, mass: 0.8 };

export const fadeUp: Variants = { hidden: {}, show: {} };

export const stagger = (_step = 0.04, _delay = 0): Variants => ({ hidden: {}, show: {} });

export const pageTransition: Variants = { initial: {}, enter: {}, exit: {} };
