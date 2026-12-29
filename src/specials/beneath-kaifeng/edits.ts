// Times are distances from the edit, in seconds. Dissolve only to
// change scale at Kaifeng. Never overlay two courses or different rivers.
export const dissolve = (id: string) => (id === 'street' ? 0.76 : id === 'rivers' ? 0.56 : 0);

function ease(t: number) {
  const u = Math.max(0, Math.min(1, t));
  return u * u * (3 - 2 * u);
}

export function framing(id: string, elapsed: number, left: number, aspect: number) {
  // Read straight from film time, including on a paused or backwards seek.
  const opening = (seconds: number) => ease(1 - elapsed / seconds);
  const closing = (seconds: number) => ease(1 - left / seconds);
  const wide = ease((aspect - 0.5) / 0.9);
  const blend = dissolve(id);
  const incoming = blend ? closing(blend) : 0;
  // Tongzhou's leader crosses the approaching sail. Clear it in time
  // to see the whole boat, after the long route overview.
  const clear = id === 'canal' ? 1.25 : blend + 0.1;
  const labels = ease((left - clear) / 0.42);
  let zoom = 1;
  // Screen heights, positive upwards. Dolly distances are model units.
  let lift = 0;
  let forward = 0;
  let right = 0;
  let tilt = 0;
  switch (id) {
    case 'rivers':
      // Pick up the bowl rim with the gold channel and continue out to
      // the globe. Land back on the bend before entering the section.
      zoom += 0.26 * opening(2.3);
      lift = -0.06 * opening(2.3) - 0.04 * closing(1.7);
      break;
    case 'silt':
      // Start close to the suspended sediment, reveal both banks, then
      // look up the confined channel before cutting to the Min fork.
      forward = (4.6 - 1.8 * wide) * opening(3.8);
      lift = 0.09 * opening(3.8) - 0.07 * closing(2.6);
      break;
    case 'dujiangyan':
      // Track right to the narrow intake. Leave the current pointing at
      // the centre of the next frame, where the barge appears.
      right = 2.15 * closing(3.2);
      forward = 1.1 * closing(3.2);
      break;
    case 'canal':
      // Keep the sail clear of the header as it reaches Tongzhou.
      lift = 0.048 - (0.11 + 0.03 * wide) * closing(2.9);
      break;
    case 'siege':
      // Match the sail to the gate tower. Let the wall rise into frame.
      // Centre the roof over the mast on a narrow screen, then track
      // back to the existing descent as the water rises.
      right = 1.08 * opening(5.2);
      zoom -= 0.16 * (1 - wide) * opening(5.2);
      lift = -0.085 * opening(3.5);
      break;
    case 'avulsion':
      // Take the course across the centre of the vessel's sediment bands.
      lift = 0.048 - 0.098 * opening(3);
      zoom += 0.14 * opening(3);
      break;
    case 'wuhan': {
      // From the light beyond the flywheel, move down to the paper.
      // The last sheet catches the same light as the following wheat.
      const paper = closing(4.4);
      forward = (1.8 - 0.65 * wide) * paper;
      right = (0.41 - 0.25 * wide) * paper;
      tilt = -0.17 * paper;
      break;
    }
    case 'breach':
      // Start on the golden heads, reveal the field. Hold the restored
      // route to the last frame, with no Yangtze image underneath it.
      lift = 0.048;
      zoom += 0.21 * opening(2.8);
      break;
    case 'reservoir':
      // Follow the bend upstream to the horizontal band of water, then
      // cut back to the stratum. Leave both street endpoints untouched.
      lift = 0.14 - 0.1 * opening(3) - 0.12 * closing(3.8);
      break;
  }
  return { incoming, labels, zoom, lift, forward, right, tilt };
}
