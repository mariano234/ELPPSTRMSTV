export function watchFullscreenOrientation(container, signal) {
  let locked = false;
  const unlock = () => {
    if (!locked) return;
    locked = false;
    try {
      window.screen?.orientation?.unlock?.();
    } catch { /* Orientation unlock can be unsupported or rejected. */ }
  };
  const onChange = () => {
    const active = document.fullscreenElement || document.webkitFullscreenElement;
    if (active && (!container || active === container || container.contains(active) || active.contains(container))) {
      try {
        const result = window.screen?.orientation?.lock?.('landscape');
        if (result && typeof result.then === 'function') {
          result.then(() => { locked = true; }).catch(() => { /* OS may block orientation lock. */ });
        } else if (window.screen?.orientation?.lock) {
          locked = true;
        }
      } catch { /* Orientation lock may not be allowed in this context. */ }
    } else if (!active) {
      unlock();
    }
  };
  document.addEventListener('fullscreenchange', onChange, { signal });
  document.addEventListener('webkitfullscreenchange', onChange, { signal });
  signal?.addEventListener('abort', unlock, { once: true });
}
