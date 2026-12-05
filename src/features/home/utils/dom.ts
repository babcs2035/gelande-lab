import { MAP_ZOOM_SURFACE_SELECTOR } from "../constants";

export const isKeyboardInputElement = (element: Element | null) =>
  element instanceof HTMLInputElement ||
  element instanceof HTMLTextAreaElement ||
  element instanceof HTMLSelectElement;

export const isEventInsideMapZoomSurface = (event: Event) => {
  const composedPath = event.composedPath();
  return composedPath.some(
    target =>
      target instanceof Element &&
      target.closest(MAP_ZOOM_SURFACE_SELECTOR) !== null,
  );
};
