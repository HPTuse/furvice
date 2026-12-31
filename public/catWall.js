import { esc } from './api.js';

// The moving cat pictures behind the log-in page and the shared cat card

const CATS = [
  { src: '/assets/hero-cats/whimsy-wave.jpg', breed: 'Domestic Shorthair', ratio: 'wide', cutout: false },
  { src: '/assets/hero-cats/maine-coon.jpg', breed: 'Maine Coon', ratio: 'square', cutout: true },
  { src: '/assets/hero-cats/whimsy-basket.jpg', breed: 'Himalayan', ratio: 'wide', cutout: false },
  { src: '/assets/hero-cats/tuxedo.jpg', breed: 'Tuxedo', ratio: 'tall', cutout: true },
  { src: '/assets/hero-cats/whimsy-reach.jpg', breed: 'Lynx Point Siamese', ratio: 'tall', cutout: false },
  { src: '/assets/hero-cats/sphynx.jpg', breed: 'Sphynx', ratio: 'square', cutout: true },
  { src: '/assets/hero-cats/scottish-fold.jpg', breed: 'Scottish Fold', ratio: 'tall', cutout: false },
  { src: '/assets/hero-cats/munchkin.jpg', breed: 'Munchkin', ratio: 'wide', cutout: false },
  { src: '/assets/hero-cats/russian-blue.jpg', breed: 'Russian Blue', ratio: 'tall', cutout: true },
  { src: '/assets/hero-cats/tabby.jpg', breed: 'Orange Tabby', ratio: 'wide', cutout: false },
  { src: '/assets/hero-cats/british-shorthair.jpg', breed: 'British Shorthair', ratio: 'tall', cutout: false },
  { src: '/assets/hero-cats/ragdoll.jpg', breed: 'Ragdoll', ratio: 'square', cutout: false },
  { src: '/assets/hero-cats/bengal.jpg', breed: 'Bengal', ratio: 'tall', cutout: false },
  { src: '/assets/hero-cats/persian.jpg', breed: 'Persian', ratio: 'wide', cutout: false },
  { src: '/assets/hero-cats/siamese.jpg', breed: 'Siamese', ratio: 'tall', cutout: false },
  { src: '/assets/hero-cats/abyssinian.jpg', breed: 'Abyssinian', ratio: 'wide', cutout: false },
  { src: '/assets/hero-cats/calico.jpg', breed: 'Calico', ratio: 'square', cutout: false },
  { src: '/assets/hero-cats/whimsy-box.jpg', breed: 'Tabby Kitten', ratio: 'wide', cutout: false }
];

const COLUMNS = [
  { dir: -1, speed: 22, items: [0, 1, 9, 13] },
  { dir: 1, speed: 18, items: [2, 3, 11, 16] },
  { dir: -1, speed: 24, items: [4, 5, 17, 14] },
  { dir: 1, speed: 20, items: [6, 8, 7, 15] },
  { dir: -1, speed: 23, items: [10, 12, 0, 1] },
  { dir: 1, speed: 19, items: [13, 17, 4, 9] },
  { dir: -1, speed: 21, items: [14, 7, 3, 11] },
  { dir: 1, speed: 17, items: [15, 2, 5, 6] }
];

let stopCurrent = () => {};

// "small" uses small copies of the same pictures, loaded only when they are on the screen
export function renderCatWall({ small = false } = {}) {
  const tile = (idx) => {
    const c = CATS[idx];
    const src = small ? c.src.replace('/hero-cats/', '/hero-cats/small/').replace('.jpg', '.webp') : c.src;
    return `
      <figure class="cat-wall-tile cat-tile-${c.ratio} ${c.cutout ? 'cat-tile-cutout' : ''}">
        <img src="${src}" alt="${esc(c.breed)} cat" loading="${small ? 'lazy' : 'eager'}" />
      </figure>
    `;
  };
  return `
    <div class="cat-wall-viewport">
      <div class="cat-wall-grid" aria-hidden="true">
        ${COLUMNS.map((col, colIdx) => {
          const tiles = col.items.map(tile).join('');
          return `
            <div class="cat-wall-col cat-col-${colIdx}">
              <div class="cat-wall-track" data-dir="${col.dir}" data-speed="${col.speed}">
                <div class="cat-wall-set">${tiles}</div>
                <div class="cat-wall-set" aria-hidden="true">${tiles}</div>
              </div>
            </div>
          `;
        }).join('')}
      </div>
    </div>
  `;
}

export function renderMotionButton() {
  return `
    <div class="cat-wall-bottom-left">
      <button type="button" class="cat-wall-mini-pill" data-wall-motion aria-pressed="false">
        <span aria-hidden="true">&#10074;&#10074;</span>
        <span>Pause motion</span>
      </button>
    </div>
  `;
}

// Moves the pictures until the page changes. "calm" starts paused and does not follow the mouse.
// The motion button can be anywhere on the page.
export function startCatWall(stageEl, { calm = false } = {}) {
  stopCurrent();
  const gridEl = stageEl.querySelector('.cat-wall-grid');
  const toggleBtn = document.querySelector('[data-wall-motion]');
  const tracks = [...stageEl.querySelectorAll('.cat-wall-track')].map((el) => ({
    el,
    firstSet: el.querySelector('.cat-wall-set'),
    dir: Number(el.dataset.dir),
    speed: Number(el.dataset.speed),
    offset: 0,
    initialized: false
  }));

  let isPaused = calm;
  let lastTs = 0;
  let targetX = 0;
  let targetY = 0;
  let curX = 0;
  let curY = 0;
  let rafId = null;

  const showButton = () => {
    const [iconEl, labelEl] = toggleBtn.children;
    toggleBtn.setAttribute('aria-pressed', String(isPaused));
    iconEl.innerHTML = isPaused ? '&#9654;' : '&#10074;&#10074;';
    labelEl.textContent = isPaused ? 'Play motion' : 'Pause motion';
  };
  showButton();
  toggleBtn.addEventListener('click', () => {
    isPaused = !isPaused;
    showButton();
  });

  const onMouseMove = (e) => {
    targetX = (e.clientX / window.innerWidth - 0.5) * 2;
    targetY = (e.clientY / window.innerHeight - 0.5) * 2;
  };
  const onMouseLeave = () => {
    targetX = 0;
    targetY = 0;
  };
  if (!calm) {
    window.addEventListener('mousemove', onMouseMove, { passive: true });
    document.addEventListener('mouseleave', onMouseLeave);
  }

  const stop = () => {
    stopCurrent = () => {};
    window.removeEventListener('mousemove', onMouseMove);
    document.removeEventListener('mouseleave', onMouseLeave);
    window.cancelAnimationFrame(rafId);
  };
  stopCurrent = stop;

  const tick = (ts) => {
    if (!stageEl.isConnected) {
      stop();
      return;
    }
    const dt = lastTs ? Math.min(0.05, (ts - lastTs) / 1000) : 0;
    lastTs = ts;

    curX += (targetX - curX) * 0.05;
    curY += (targetY - curY) * 0.05;
    gridEl.style.transform = `translate3d(${(-curX * 26).toFixed(2)}px, ${(-curY * 16).toFixed(2)}px, 0)`;

    for (const t of tracks) {
      if (isPaused && t.initialized) continue;
      const setH = t.firstSet.offsetHeight;
      if (setH <= 0) continue;
      if (!t.initialized) {
        t.offset = t.dir > 0 ? -setH * 0.5 : 0;
        t.initialized = true;
      }
      t.offset += t.dir * t.speed * dt;
      if (t.dir < 0 && t.offset <= -setH) {
        t.offset += setH;
      } else if (t.dir > 0 && t.offset >= 0) {
        t.offset -= setH;
      }
      t.el.style.transform = `translate3d(0, ${t.offset.toFixed(2)}px, 0)`;
    }
    rafId = window.requestAnimationFrame(tick);
  };
  rafId = window.requestAnimationFrame(tick);
}
