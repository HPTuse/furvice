// Dragging on the Catalog's By Litter page: litters by their handle, cats by their card.
// It only shows the move. What happens after a drop is decided by the page.

const START_PX = 6; // a mouse that moves less than this is a click
const HOLD_MS = 320; // a finger must rest this long, so that scrolling still works
const OPEN_MS = 600; // a closed litter opens after this
const EDGE_PX = 90; // the page scrolls this close to the top or the bottom
const TOP_BAR_PX = 61; // the dark bar over the page on phones and tablets

const visibleTiles = (grid) => [...grid.querySelectorAll('.cat-tile:not(.is-picked)')];
const idOf = (el, key) => (el ? Number(el.dataset[key]) : null);
const isCalm = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

// renderEmptyBox: the box of cats without a litter, for when the page does not show it
// openLitter(card): opens a closed litter
// onCatDrop({ catId, litterId, prevId, nextId, top }) and onLitterDrop({ litterId, prevId, nextId, top }):
// the neighbors it was dropped beside, and where it is on the screen
export function bindCatalogDrag({ stack, renderEmptyBox, openLitter, onCatDrop, onLitterDrop }) {
  let press = null; // the finger or the mouse button that is down
  let drag = null; // what is being moved

  function makeGhost(el, className) {
    const box = el.getBoundingClientRect();
    const ghost = document.createElement('div');
    ghost.className = `catalog-ghost ${className}`;
    ghost.setAttribute('aria-hidden', 'true');
    ghost.style.cssText = `left:${box.left}px; top:${box.top}px; width:${box.width}px; height:${box.height}px;`;
    ghost.append(el.cloneNode(true));
    stack.parentElement.append(ghost);
    return ghost;
  }

  // --- A cat ---
  function pickUpCat(tile) {
    const height = tile.offsetHeight;
    const isList = stack.classList.contains('is-list');
    const ghost = makeGhost(tile, isList ? 'is-list' : '');
    const slot = document.createElement('div');
    slot.className = 'cat-drop-slot';
    slot.style.height = `${height}px`;
    tile.after(slot);
    tile.classList.add('is-picked');
    if (!stack.querySelector('.is-adults')) stack.insertAdjacentHTML('beforeend', renderEmptyBox());

    const cards = [...stack.querySelectorAll('.litter-shelf-card')];
    const homeCard = tile.closest('.litter-shelf-card');
    const neighbors = () => {
      const row = [...slot.parentElement.children].filter((el) => el === slot || el.matches('.cat-tile:not(.is-picked)'));
      const at = row.indexOf(slot);
      return { prevId: idOf(row[at - 1], 'cat'), nextId: idOf(row[at + 1], 'cat') };
    };
    const home = neighbors();
    let card = null; // the litter under the cat
    let openTimer = null;
    let lastSwap = null;

    // A box never gets smaller while dragging, or the litters below it would slide away
    const keepHeights = () => stack.querySelectorAll('.litter-cat-grid').forEach((grid) => {
      if (grid.offsetHeight) grid.style.minHeight = `${grid.offsetHeight}px`;
    });
    keepHeights();

    // Puts the dashed box somewhere, and slides the cards that make room
    function putSlot(grid, before) {
      const tiles = [...new Set([...visibleTiles(grid), ...(slot.isConnected ? visibleTiles(slot.parentElement) : [])])];
      const was = new Map(tiles.map((el) => [el, [el.offsetLeft, el.offsetTop, el.parentElement]]));
      grid.insertBefore(slot, before);
      keepHeights();
      if (isCalm()) return;
      for (const [el, [left, top]] of was) {
        const dx = left - el.offsetLeft;
        const dy = top - el.offsetTop;
        if (dx || dy) el.animate([{ transform: `translate(${dx}px, ${dy}px)` }, { transform: 'none' }], { duration: 160, easing: 'ease-out' });
      }
    }

    function placeIn(grid, point) {
      const box = grid.getBoundingClientRect();
      const x = point.x - box.left + grid.offsetLeft;
      const y = point.y - box.top + grid.offsetTop;
      const cells = [...grid.children].filter((el) => !el.classList.contains('is-picked'));
      if (!cells.length) {
        putSlot(grid, null);
        return;
      }
      const far = (el) => Math.hypot(el.offsetLeft + el.offsetWidth / 2 - x, el.offsetTop + el.offsetHeight / 2 - y);
      const nearest = cells.reduce((best, el) => (far(el) < far(best) ? el : best));
      if (nearest === slot) return;
      const isHere = slot.parentElement === grid;
      // Cards can differ in height: do not swap back and forth with the same one
      if (isHere && lastSwap?.el === nearest && Math.hypot(point.x - lastSwap.x, point.y - lastSwap.y) < 24) return;
      const isAfter = isHere && cells.indexOf(slot) < cells.indexOf(nearest) && nearest.matches('.cat-tile');
      const before = isAfter ? nearest.nextSibling : nearest;
      if (isHere && slot.nextElementSibling === before) return;
      putSlot(grid, before);
      lastSwap = { el: nearest, x: point.x, y: point.y };
    }

    function move(point) {
      const under = cards.find((el) => {
        const box = el.getBoundingClientRect();
        return point.y >= box.top && point.y <= box.bottom;
      }) || card || homeCard;
      if (under !== card) {
        clearTimeout(openTimer);
        card?.classList.remove('is-drop-target');
        card = under;
        card.classList.add('is-drop-target');
        lastSwap = null;
        if (card.classList.contains('is-collapsed')) {
          slot.remove();
          openTimer = setTimeout(() => {
            openLitter(card);
            keepHeights();
            placeIn(card.querySelector('.litter-cat-grid'), press.point);
          }, OPEN_MS);
        }
      }
      if (!card.classList.contains('is-collapsed')) placeIn(card.querySelector('.litter-cat-grid'), point);
    }

    function end(isDropped) {
      clearTimeout(openTimer);
      let drop = null;
      if (isDropped && card) {
        const litterId = idOf(card, 'litter') || null;
        if (slot.isConnected) {
          drop = { ...neighbors(), top: slot.getBoundingClientRect().top };
        } else { // a closed litter: after its last cat
          drop = {
            prevId: idOf([...card.querySelectorAll('.cat-tile:not(.is-picked)')].pop(), 'cat'),
            nextId: null,
            top: card.getBoundingClientRect().top
          };
        }
        const isSamePlace = card === homeCard && slot.isConnected && drop.prevId === home.prevId && drop.nextId === home.nextId;
        drop = isSamePlace ? null : { catId: idOf(tile, 'cat'), litterId, ...drop };
      }
      const y = window.scrollY;
      ghost.remove();
      slot.remove();
      tile.classList.remove('is-picked');
      cards.forEach((el) => el.classList.remove('is-drop-target'));
      stack.querySelector('.is-drop-only')?.remove();
      stack.querySelectorAll('.litter-cat-grid').forEach((grid) => { grid.style.minHeight = ''; });
      window.scrollTo(0, y);
      if (drop) onCatDrop(drop);
    }

    return { ghost, move, end, isUpDown: isList };
  }

  // --- A litter ---
  function pickUpLitter(card) {
    const ghost = makeGhost(card.querySelector('.litter-shelf-header'), 'is-litter');
    ghost.firstElementChild.style.cssText = card.style.cssText; // its color
    const line = document.createElement('div');
    line.className = 'litter-drop-line';
    stack.append(line);
    card.classList.add('is-moving');
    const others = [...stack.querySelectorAll('.litter-shelf-card[data-litter]')].filter((el) => el !== card && el.dataset.litter);
    const homeNext = others.find((el) => card.compareDocumentPosition(el) & Node.DOCUMENT_POSITION_FOLLOWING) || null;
    let next = homeNext;

    function move(point) {
      next = others.find((el) => {
        const box = el.getBoundingClientRect();
        return point.y < box.top + box.height / 2;
      }) || null;
      const last = others[others.length - 1];
      // At its own place the line is at its own top edge
      const at = next === homeNext ? card.offsetTop : next ? next.offsetTop : last.offsetTop + last.offsetHeight + 24;
      line.style.top = `${at - 14}px`;
    }

    function end(isDropped) {
      // The new place on the screen: where the line was, if that can be seen
      const top = Math.max(76, Math.min(line.getBoundingClientRect().top + 14, window.innerHeight - 160));
      ghost.remove();
      line.remove();
      card.classList.remove('is-moving');
      if (!isDropped || next === homeNext) return;
      const prev = next ? others[others.indexOf(next) - 1] : others[others.length - 1];
      onLitterDrop({ litterId: idOf(card, 'litter'), prevId: idOf(prev, 'litter'), nextId: idOf(next, 'litter'), top });
    }

    return { ghost, move, end, isUpDown: true };
  }

  // --- The finger or the mouse ---
  function moveTo(point) {
    const dx = drag.isUpDown ? 0 : point.x - press.start.x;
    drag.ghost.style.transform = `translate(${dx}px, ${point.y - press.start.y}px)`;
    drag.move(point);
  }

  function scrollNearEdge() {
    if (!drag) return;
    const y = press.point.y - (window.matchMedia('(max-width: 960px)').matches ? TOP_BAR_PX : 0);
    const speed = (room) => Math.ceil(Math.min(1, 1 - room / EDGE_PX) * 16);
    const bottom = window.innerHeight - press.point.y;
    const step = y < EDGE_PX ? -speed(Math.max(0, y)) : bottom < EDGE_PX ? speed(Math.max(0, bottom)) : 0;
    const before = window.scrollY;
    if (step) window.scrollBy({ top: step, behavior: 'instant' });
    if (window.scrollY !== before) drag.move(press.point);
    requestAnimationFrame(scrollNearEdge);
  }

  function begin() {
    clearTimeout(press.timer);
    window.getSelection()?.removeAllRanges();
    drag = press.pickUp();
    document.documentElement.classList.add('is-catalog-dragging');
    stack.classList.add('is-dragging');
    moveTo(press.point);
    if (press.isTouch) navigator.vibrate?.(12);
    requestAnimationFrame(scrollNearEdge);
  }

  const events = [
    ['pointermove', onMove],
    ['pointerup', onUp],
    ['pointercancel', onCancel],
    ['keydown', onKey],
    ['blur', onCancel]
  ];

  function stop(isDropped) {
    if (!press) return;
    clearTimeout(press.timer);
    events.forEach(([type, fn]) => window.removeEventListener(type, fn));
    const current = drag;
    drag = null;
    press = null;
    if (!current) return;
    document.documentElement.classList.remove('is-catalog-dragging');
    stack.classList.remove('is-dragging');
    // Letting go is not a click on what is under it
    const noClick = (e) => { e.preventDefault(); e.stopPropagation(); };
    window.addEventListener('click', noClick, true);
    setTimeout(() => window.removeEventListener('click', noClick, true), 0);
    current.end(isDropped);
  }

  function onMove(e) {
    if (e.pointerId !== press.id) return;
    press.point = { x: e.clientX, y: e.clientY };
    if (drag) {
      moveTo(press.point);
      return;
    }
    const isMoved = Math.hypot(e.clientX - press.start.x, e.clientY - press.start.y) > START_PX;
    if (!isMoved) return;
    if (press.isHold) stop(false); // the finger scrolls the page
    else begin();
  }

  function onUp(e) {
    if (e.pointerId === press.id) stop(true);
  }

  function onCancel(e) {
    if (e.type === 'blur' || e.pointerId === press.id) stop(false);
  }

  function onKey(e) {
    if (e.key === 'Escape') stop(false);
  }

  stack.addEventListener('pointerdown', (e) => {
    if (press || e.button !== 0 || !e.isPrimary) return;
    const grip = e.target.closest('.litter-grip');
    const tile = e.target.closest('.cat-tile');
    if (!grip && (!tile || e.target.closest('button, label, input, a'))) return;
    const isTouch = e.pointerType !== 'mouse';
    const point = { x: e.clientX, y: e.clientY };
    press = {
      id: e.pointerId,
      start: point,
      point,
      isTouch,
      isHold: isTouch && !grip,
      pickUp: grip ? () => pickUpLitter(grip.closest('.litter-shelf-card')) : () => pickUpCat(tile)
    };
    if (press.isHold) press.timer = setTimeout(begin, HOLD_MS);
    events.forEach(([type, fn]) => window.addEventListener(type, fn));
  });

  // A picked up card moves; the page must not scroll with the finger
  stack.addEventListener('touchmove', (e) => { if (drag && e.cancelable) e.preventDefault(); }, { passive: false });
  stack.addEventListener('contextmenu', (e) => { if (press?.isTouch) e.preventDefault(); });
  stack.addEventListener('dragstart', (e) => e.preventDefault());

  return () => stop(false);
}
