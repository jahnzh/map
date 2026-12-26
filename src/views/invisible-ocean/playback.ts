import type { SetViewControls } from '../../lib/view-types';
import { lastDay } from './tracks.ts';

/** One play session owns its cadence, its motion listener and at most one pending frame. */
export function startPlayback(
  motion: MediaQueryList,
  readDay: () => number,
  setControls: SetViewControls,
  clock = window,
) {
  const reduced = motion.matches;
  const step = reduced ? 10 : 2;
  let stopped = false;
  let pending: number | undefined;

  function stop() {
    if (stopped) return;
    stopped = true;
    clock.clearInterval(timer);
    if (pending !== undefined) clock.cancelAnimationFrame(pending);
    motion.removeEventListener('change', checkMotion);
  }

  function checkMotion() {
    // A late notification can also arrive after an explicit restart.
    if (stopped || motion.matches === reduced) return;
    stop();
    setControls({ playing: false });
  }

  // matches can change well before the browser dispatches the change event.
  // Check on both sides of the frame wait, even if rendering is stalled.
  function canAdvance() {
    checkMotion();
    return !stopped && !clock.document.hidden;
  }

  const timer = clock.setInterval(() => {
    if (!canAdvance() || pending !== undefined) return;
    // Coalesce ticks while the renderer is busy. Never replay missed steps.
    pending = clock.requestAnimationFrame(() => {
      pending = undefined;
      if (!canAdvance()) return;
      const day = Math.min(lastDay, readDay() + step);
      if (day === lastDay) stop();
      setControls({ day, playing: day < lastDay });
    });
  }, reduced ? 1000 : 140);

  motion.addEventListener('change', checkMotion);
  return stop;
}
