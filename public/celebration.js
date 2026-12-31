import { playSound, prepareSound } from './sounds.js';

// The celebration for new kittens: party poppers, fireworks, then confetti that falls slowly.
// The confetti code is loaded only the first time it is needed.

const [ORANGE, CORAL, CREAM, GOLD, GREEN, BLUE] = ['#F2994A', '#E8715A', '#FFF1D6', '#F0BE4A', '#7FA36B', '#8FC1DC'];
const COLORS = [ORANGE, CORAL, CREAM, GOLD, GREEN, BLUE];
const LASTS_MS = 3900;
const LASTS_CALM_MS = 1400;
const FADE_MS = 500;
const SOUND_WAIT_MS = 500; // a slow sound does not hold the confetti back

const ellipse = (cx, cy, rx, ry, turn) => {
  const x = (rx * Math.cos((turn * Math.PI) / 180));
  const y = (rx * Math.sin((turn * Math.PI) / 180));
  return `M${cx - x} ${cy - y}a${rx} ${ry} ${turn} 1 0 ${2 * x} ${2 * y}a${rx} ${ry} ${turn} 1 0 ${-2 * x} ${-2 * y}Z`;
};
// The same paw as in the rest of the app, moved so that it turns around its middle
const PAW = {
  type: 'path',
  path: [
    ellipse(4.9, 11.2, 2.1, 2.8, -24),
    ellipse(9.2, 6, 2.2, 3.1, -6),
    ellipse(14.8, 6, 2.2, 3.1, 6),
    ellipse(19.1, 11.2, 2.1, 2.8, 24),
    'M12 11c-3.2 0-6.4 3.6-6.4 6.6 0 2 1.4 3.2 3.2 3.2 1.2 0 2.1-.6 3.2-.6s2 .6 3.2.6c1.8 0 3.2-1.2 3.2-3.2 0-3-3.2-6.6-6.4-6.6Z'
  ].join(''),
  matrix: [0.5, 0, 0, 0.5, -6, -6]
};

let stop = () => {}; // ends the celebration that is running now
let run = 0;

export async function celebrate() {
  run += 1;
  const thisRun = run;
  stop();
  let confetti;
  try {
    [confetti] = await Promise.all([
      import('./vendor/canvas-confetti/confetti.js'),
      Promise.race([prepareSound('birth'), new Promise((resolve) => { window.setTimeout(resolve, SOUND_WAIT_MS); })])
    ]);
  } catch {
    return; // the form works without it
  }
  if (thisRun !== run) return;

  const calm = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const canvas = document.createElement('canvas');
  canvas.className = 'celebration';
  canvas.setAttribute('aria-hidden', 'true');
  // Drawn at the sharpness of the screen, so every size and speed below is multiplied by k
  const k = Math.min(window.devicePixelRatio || 1, 2);
  canvas.width = window.innerWidth * k;
  canvas.height = window.innerHeight * k;
  document.body.append(canvas);
  const fire = confetti.create(canvas, { useWorker: true });
  const shoot = ({ scalar = 1, startVelocity, gravity = 1, ...options }) => fire({
    colors: COLORS,
    disableForReducedMotion: false, // the calm version below takes care of it
    ...options,
    scalar: scalar * k,
    startVelocity: startVelocity * k,
    gravity: gravity * k
  });

  const timers = [];
  const at = (ms, fn) => timers.push(window.setTimeout(fn, ms));
  stop = () => {
    stop = () => {};
    timers.forEach((id) => window.clearTimeout(id));
    fire.reset();
    canvas.remove();
  };

  const tall = window.innerHeight > window.innerWidth;
  const size = Math.min(Math.max(window.innerWidth / 950, 0.8), 1.5); // bigger pieces on a bigger screen
  const popper = (side, particleCount, power) => shoot({
    particleCount: Math.round(particleCount * size),
    angle: side === 'left' ? (tall ? 74 : 58) : (tall ? 106 : 122),
    spread: tall ? 34 : 52,
    startVelocity: window.innerHeight * power,
    origin: { x: side === 'left' ? 0 : 1, y: 1 },
    shapes: ['square', 'circle', 'square', PAW],
    scalar: 1.25 * size,
    ticks: 260
  });
  const poppers = (count, power) => ['left', 'right'].forEach((side) => popper(side, count, power));
  const firework = (x, y, color, sparkle) => {
    const burst = { origin: { x, y }, spread: 360, gravity: 0.45, flat: true };
    shoot({ ...burst, colors: [color], shapes: ['circle'], particleCount: 80, startVelocity: 26 * size, decay: 0.91, scalar: 0.7 * size, ticks: 80 });
    shoot({ ...burst, colors: [sparkle], shapes: ['star'], particleCount: 32, startVelocity: 14 * size, decay: 0.91, scalar: 0.95 * size, ticks: 65 });
  };

  playSound('birth', calm ? { seconds: LASTS_CALM_MS / 1000 } : {});
  if (calm) {
    poppers(12, 0.03);
  } else {
    poppers(75, 0.082);
    at(280, () => poppers(40, 0.062));
    // The same moments as the bangs in birth.mp3
    at(800, () => firework(0.27, 0.24, ORANGE, GOLD));
    at(1250, () => firework(0.75, 0.2, BLUE, CREAM));
    at(1700, () => firework(0.5, 0.17, CORAL, GOLD));
    at(2150, () => {
      firework(0.18, 0.3, GREEN, GOLD);
      firework(0.84, 0.3, GOLD, CREAM);
    });
    for (let ms = 1200; ms <= 2700; ms += 100) {
      at(ms, () => {
        const falling = (options) => shoot({
          particleCount: 1,
          angle: 270,
          spread: 60,
          startVelocity: 7,
          gravity: 1.1,
          drift: (Math.random() - 0.5) * k,
          origin: { x: Math.random(), y: -0.03 },
          colors: [COLORS[Math.floor(Math.random() * COLORS.length)]],
          ticks: 400,
          ...options
        });
        for (let i = 0; i < 4 * size; i += 1) falling({ shapes: ['circle', 'square'], scalar: 1.3 * size });
        for (let i = 0; i < 2 * size; i += 1) falling({ shapes: [PAW], scalar: 2.1 * size, flat: true });
      });
    }
  }
  const lasts = calm ? LASTS_CALM_MS : LASTS_MS;
  at(lasts, () => canvas.animate([{ opacity: 1 }, { opacity: 0 }], { duration: FADE_MS, fill: 'forwards' }));
  at(lasts + FADE_MS, () => stop());
}
