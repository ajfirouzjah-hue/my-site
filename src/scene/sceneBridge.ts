/**
 * Tiny bridge between the R3F scene and the DOM card layer.
 * Cards are plain DOM nodes positioned every frame by <CardProjector />,
 * which avoids per-card React portals and keeps Persian text crisp.
 */
export const cardEls = new Map<string, HTMLDivElement>();

export const bridge = {
  /** current rotation.y of the carousel ring (radians) */
  carouselRot: 0,
};
