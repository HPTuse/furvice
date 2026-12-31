// Wallets are the places money is kept. The server imports this file too,
// so the choices on screen and the checks on the server always match.
// The first three are always there; their keys are the saved payment methods.
export const BUILT_IN_WALLETS = [
  { key: 'GCash', name: 'GCash', icon: 'phone' },
  { key: 'Bank Transfer', name: 'Bank', icon: 'bank' },
  { key: 'Cash', name: 'Cash on Hand', icon: 'cash' }
];

// Holds money that has no wallet yet. It cannot be renamed, removed or used in
// a transfer, and only shows while there is money in it.
export const UNASSIGNED = 'Unassigned';

// The name that is sent and saved when money goes in or out of a wallet
export const paymentName = (w) => (w.id ? w.name : w.key);

export const WALLET_ICONS = [
  { key: 'phone', label: 'E-Wallet' },
  { key: 'bank', label: 'Bank' },
  { key: 'cash', label: 'Cash' },
  { key: 'savings', label: 'Savings' },
  { key: 'card', label: 'Card' },
  { key: 'box', label: 'Other' }
];

const ICON_KEYS = new Set(WALLET_ICONS.map((x) => x.key));

export const isWalletIcon = (key) => ICON_KEYS.has(key);

const PATHS = {
  phone: '<rect x="6" y="2" width="12" height="20" rx="2.5" /><path d="M12 18h.01" />',
  bank: '<path d="M3 10h18" /><path d="M5 10v8" /><path d="M9.5 10v8" /><path d="M14.5 10v8" /><path d="M19 10v8" /><path d="M3 20h18" /><path d="M12 3 3 8h18Z" />',
  cash: '<rect x="2" y="6" width="20" height="12" rx="2" /><circle cx="12" cy="12" r="2.5" /><path d="M6 12h.01" /><path d="M18 12h.01" />',
  savings: '<path d="M8 8h8a5 5 0 0 1 4 2.2V13a5 5 0 0 1-2 3.6V20h-3v-2H9.5v2h-3v-3.2A5.5 5.5 0 0 1 8 8Z" /><path d="M10.5 11h3.5" /><circle cx="12" cy="4" r="1.8" />',
  card: '<rect x="2.5" y="5" width="19" height="14" rx="2.5" /><path d="M2.5 10h19" /><path d="M6.5 15h3.5" />',
  unassigned: '<circle cx="12" cy="12" r="9" stroke-dasharray="3.4 3.4" /><path d="M9.6 9.7a2.4 2.4 0 1 1 3.5 2.2c-.7.4-1.1.8-1.1 1.6" /><path d="M12 16.4h.01" />',
  box: '<path d="M4 8.5h16V19a1.5 1.5 0 0 1-1.5 1.5h-13A1.5 1.5 0 0 1 4 19Z" /><path d="M3 4h18v4.5H3Z" /><path d="M10 12.5h4" />'
};

export const walletIconSvg = (key) => `<svg class="pm-svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${PATHS[key] || PATHS.box}</svg>`;
