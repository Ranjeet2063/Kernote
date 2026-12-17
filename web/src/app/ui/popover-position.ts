export interface ViewportBounds {
  left: number;
  top: number;
  right: number;
  bottom: number;
  width: number;
  height: number;
}

export interface PopoverPlacement {
  width: number;
  minWidth?: number;
  maxHeight?: number;
  padding?: number;
  gap?: number;
}

/** Visible viewport, accounting for the mobile keyboard via visualViewport. */
export function visibleViewport(): ViewportBounds {
  const viewport = typeof window !== 'undefined' ? window.visualViewport : null;
  const left = viewport?.offsetLeft ?? 0;
  const top = viewport?.offsetTop ?? 0;
  const width = viewport?.width ?? (typeof window !== 'undefined' ? window.innerWidth : 0);
  const height = viewport?.height ?? (typeof window !== 'undefined' ? window.innerHeight : 0);
  return { left, top, right: left + width, bottom: top + height, width, height };
}

/** Keeps a top-layer popover attached to its trigger and inside the visible viewport. */
export function positionPopover(
  panel: HTMLElement,
  trigger: HTMLElement,
  placement: PopoverPlacement,
): void {
  const viewport = visibleViewport();
  const padding = placement.padding ?? 8;
  const gap = placement.gap ?? 4;
  const maxWidth = Math.max(0, viewport.width - padding * 2);
  const width = Math.min(Math.max(placement.width, placement.minWidth ?? 0), maxWidth);
  const availableHeight = Math.max(0, viewport.height - padding * 2);
  const maxHeight =
    placement.maxHeight != null ? Math.min(placement.maxHeight, availableHeight) : availableHeight;

  panel.style.width = `${width}px`;
  panel.style.maxHeight = `${maxHeight}px`;

  const height = panel.getBoundingClientRect().height;
  const triggerRect = trigger.getBoundingClientRect();
  const minLeft = viewport.left + padding;
  const maxLeft = Math.max(minLeft, viewport.right - width - padding);
  const left = Math.min(Math.max(minLeft, triggerRect.left), maxLeft);

  const spaceBelow = viewport.bottom - triggerRect.bottom;
  const spaceAbove = triggerRect.top - viewport.top;
  let top: number;
  if (spaceBelow >= height + padding) {
    top = triggerRect.bottom + gap;
  } else if (spaceAbove >= height + padding) {
    top = triggerRect.top - height - gap;
  } else if (spaceBelow >= spaceAbove) {
    top = triggerRect.bottom + gap;
  } else {
    top = triggerRect.top - height - gap;
  }
  const minTop = viewport.top + padding;
  const maxTop = Math.max(minTop, viewport.bottom - padding - height);
  top = Math.min(Math.max(top, minTop), maxTop);

  panel.style.left = `${left}px`;
  panel.style.top = `${top}px`;
}

/** Scrolls just enough to keep a focused control visible inside a scrollable panel. */
export function keepElementVisibleInContainer(container: HTMLElement, element: HTMLElement): void {
  const containerRect = container.getBoundingClientRect();
  const elementRect = element.getBoundingClientRect();
  const inset = 8;
  if (elementRect.bottom > containerRect.bottom - inset) {
    container.scrollTop += elementRect.bottom - containerRect.bottom + inset;
  } else if (elementRect.top < containerRect.top + inset) {
    container.scrollTop -= containerRect.top + inset - elementRect.top;
  }
}

/**
 * Subscribes to viewport and scroll changes (including visualViewport changes
 * caused by the mobile keyboard) and returns an unsubscribe function.
 */
export function observeViewport(callback: () => void): () => void {
  if (typeof window === 'undefined') return () => {};
  const visualViewport = window.visualViewport;
  window.addEventListener('resize', callback);
  window.addEventListener('scroll', callback, true);
  visualViewport?.addEventListener('resize', callback);
  visualViewport?.addEventListener('scroll', callback);
  return () => {
    window.removeEventListener('resize', callback);
    window.removeEventListener('scroll', callback, true);
    visualViewport?.removeEventListener('resize', callback);
    visualViewport?.removeEventListener('scroll', callback);
  };
}
