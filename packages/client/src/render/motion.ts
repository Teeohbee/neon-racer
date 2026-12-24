/** The player's system asks for less movement: no camera shake and no bending picture. */
export const reducedMotion = () => typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;
