// Line icons drawn on a 24px grid. Inner markup only; icon() adds the <svg> wrapper.
const SHAPES = {
  close: '<path d="M5 5l14 14M19 5L5 19"/>',
  check: '<path d="M4 12.5l5.5 5.5L20 6.5"/>',
  plus: '<path d="M12 4v16M4 12h16"/>',
  minus: '<path d="M5 12h14"/>',
  times: '<path d="M6.5 6.5l11 11M17.5 6.5l-11 11"/>',
  divide: '<path d="M5 12h14"/><circle cx="12" cy="6.5" r="1.2" fill="currentColor"/><circle cx="12" cy="17.5" r="1.2" fill="currentColor"/>',
  equals: '<path d="M5 9h14M5 15h14"/>',
  backspace: '<path d="M8.5 5H21v14H8.5L3 12z"/><path d="M12 9.5l5 5M17 9.5l-5 5"/>',
  left: '<path d="M14.5 5.5L8 12l6.5 6.5"/>',
  right: '<path d="M9.5 5.5L16 12l-6.5 6.5"/>',
  up: '<path d="M12 19V5M5.5 11.5L12 5l6.5 6.5"/>',
  pencil: '<path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 1 1 3 3L7 19l-4 1 1-4z"/>',
  void: '<circle cx="12" cy="12" r="9"/><path d="M5.6 5.6l12.8 12.8"/>',
  filter: '<path d="M3 6h18M6.5 12h11M10 18h4"/>',
  clip: '<path d="M20 11.5l-8.2 8.2a5 5 0 0 1-7.1-7.1l8.6-8.6a3.4 3.4 0 0 1 4.8 4.8l-8.5 8.5a1.7 1.7 0 0 1-2.4-2.4l7.8-7.8"/>',
  cat: '<path d="M5 4l4 3.4a11 11 0 0 1 6 0L19 4v9.5a7 6.5 0 0 1-14 0z"/><path d="M9.3 12.2v.9M14.7 12.2v.9M11 15.6l1 .8 1-.8"/>',
  cats: '<path d="M2 7l3.2 2.7a9 9 0 0 1 4.6 0L13 7v7.4a5.5 5.2 0 0 1-11 0z"/><path d="M5.6 13.6v.8M9.4 13.6v.8M6.8 16.4l.7.6.7-.6"/><path d="M13.5 5.7L15 4.5l2.3 1.6a8 8 0 0 1 2.2 0L22 4v7.5a5 5 0 0 1-5.5 4.9"/>',
  allCats: '<circle cx="12" cy="12" r="9.6"/><path d="M7.4 7.2l2.7 2.2a7.5 7.5 0 0 1 3.8 0l2.7-2.2v6a4.6 4.3 0 0 1-9.2 0z"/><path d="M10.3 12.7v.6M13.7 12.7v.6"/>',
  none: '<circle cx="12" cy="12" r="8.5" stroke-dasharray="3.2 3.2"/>',

  // Income
  'Reservation Fee': '<rect x="3.5" y="5" width="17" height="15"/><path d="M3.5 10h17M8 3v4M16 3v4M8.8 15l2.3 2.2 4.2-4.4"/>',
  'Full Payment': '<rect x="2.5" y="6" width="19" height="12"/><circle cx="12" cy="12" r="2.8"/><path d="M5.5 9v6M18.5 9v6"/>',
  Installment: '<circle cx="12" cy="12" r="9"/><path d="M12 3v9l7.5 5"/>',
  'Other Income': '<path d="M3 7.5V19h18V7.5z"/><path d="M3 7.5L16 4v3.5"/><circle cx="16.5" cy="13.2" r="1.2"/>',

  // Expense
  'Food - Wet': '<ellipse cx="12" cy="6.5" rx="7.5" ry="2.8"/><path d="M4.5 6.5v10.8c0 1.6 3.4 2.9 7.5 2.9s7.5-1.3 7.5-2.9V6.5"/><path d="M4.5 11c1.4 1.3 4.2 2 7.5 2s6.1-.7 7.5-2"/>',
  'Food - Dry': '<path d="M3 13h18l-2.2 6.5H5.2z"/><circle cx="8" cy="9.8" r="1.2"/><circle cx="12" cy="8" r="1.2"/><circle cx="16" cy="9.8" r="1.2"/>',
  'Food - Treats': '<path d="M3 12c3-4.6 9-5.8 13.5-1.2L21 7v10l-4.5-3.8C12 17.8 6 16.6 3 12z"/><circle cx="7.6" cy="11.3" r=".7" fill="currentColor"/>',
  'Potty Litter': '<path d="M2.5 11h19L19.5 20h-15z"/><path d="M13 11l4.5-7.5M15.8 3l3.4 2"/><path d="M8 15h.01M12 16.2h.01M16 15h.01" stroke-width="2.2"/>',
  'Vet Care': '<path d="M9 3.5h6V9h5.5v6H15v5.5H9V15H3.5V9H9z"/>',
  'Cleaning Supplies': '<path d="M8 10h7v10.5H8z"/><path d="M9.5 10V6.5H7V3.5h7.5l2 3H13.5V10"/><path d="M19 4h.01M21 6.5h.01M19 8.5h.01" stroke-width="2.2"/>',
  'Grooming Items': '<path d="M3 6h18v5H3z"/><path d="M5 11v7.5M8.5 11v7.5M12 11v7.5M15.5 11v7.5M19 11v7.5"/>',
  'Registration Papers': '<path d="M5 3h10l4 4v14H5z"/><path d="M15 3v4h4M8.5 11.5h7M8.5 15h7M8.5 18h3.5"/>',
  'Buyer Freebies': '<rect x="3.5" y="8" width="17" height="4.5"/><path d="M5 12.5V21h14v-8.5M12 8v13"/><path d="M12 8C10 3 5.5 4 7 8M12 8c2-5 6.5-4 5 0"/>',
  Refund: '<path d="M8 4L3.5 8.5 8 13"/><path d="M3.5 8.5H15a5.5 5.5 0 0 1 0 11H7"/>',
  'Other Expense': '<path d="M5 3h14v18l-2.4-1.8L14.3 21 12 19.2 9.7 21l-2.3-1.8L5 21z"/><path d="M8.5 8h7M8.5 12h7"/>'
};

export function icon(name) {
  return `<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${SHAPES[name] || SHAPES.none}</svg>`;
}
