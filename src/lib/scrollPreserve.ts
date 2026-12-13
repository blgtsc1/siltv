/**
 * Preserves window and optional scrollable container scroll positions across
 * DOM deletions (including async Firestore snapshot updates) so mobile browsers
 * never jump to the top or bottom of the page when an item is removed.
 */
export function preserveScrollPosition(
  container?: HTMLElement | null,
  onContainerRestored?: (scrollTop: number) => void
): () => void {
  if (typeof window === 'undefined') {
    return () => {};
  }

  // Blur focused buttons before they unmount to prevent mobile focus-scroll jumps
  const active = document.activeElement as HTMLElement | null;
  if (active && active !== document.body && typeof active.blur === 'function') {
    const tag = active.tagName;
    if (tag === 'BUTTON' || tag === 'A' || tag === 'INPUT') {
      active.blur();
    }
  }

  const savedWindowX = window.scrollX;
  const savedWindowY = window.scrollY;
  const savedContainerTop = container ? container.scrollTop : null;

  return () => {
    let cancelled = false;
    const cancel = () => {
      cancelled = true;
      window.removeEventListener('touchstart', cancel);
      window.removeEventListener('wheel', cancel);
      window.removeEventListener('pointerdown', cancel);
    };

    window.addEventListener('touchstart', cancel, { once: true, passive: true });
    window.addEventListener('wheel', cancel, { once: true, passive: true });
    window.addEventListener('pointerdown', cancel, { once: true, passive: true });

    const applyRestore = () => {
      if (cancelled) return;

      if (container && savedContainerTop !== null && container.isConnected) {
        const maxContainerScroll = Math.max(0, container.scrollHeight - container.clientHeight);
        const targetContainerTop = Math.min(savedContainerTop, maxContainerScroll);
        if (Math.abs(container.scrollTop - targetContainerTop) > 1) {
          container.scrollTop = targetContainerTop;
        }
        onContainerRestored?.(targetContainerTop);
      }

      const maxWindowScroll = Math.max(
        0,
        document.documentElement.scrollHeight - window.innerHeight
      );
      const targetWindowY = Math.min(savedWindowY, maxWindowScroll);
      if (Math.abs(window.scrollY - targetWindowY) > 1) {
        window.scrollTo(savedWindowX, targetWindowY);
      }
    };

    applyRestore();
    window.requestAnimationFrame(() => {
      applyRestore();
      window.requestAnimationFrame(() => {
        applyRestore();
      });
    });

    window.setTimeout(applyRestore, 80);
    window.setTimeout(() => {
      applyRestore();
      cancel();
    }, 220);
  };
}
