export const VALID_INCOME_CATEGORIES = [
  'Reservation Fee',
  'Full Payment',
  'Installment',
  'Other Income'
];

export const VALID_EXPENSE_CATEGORIES = [
  'Food - Wet',
  'Food - Dry',
  'Food - Treats',
  'Potty Litter',
  'Vet Care',
  'Cleaning Supplies',
  'Grooming Items',
  'Registration Papers',
  'Buyer Freebies',
  'Refund',
  'Other Expense'
];

export const VALID_ALL_CATEGORIES = [
  ...VALID_INCOME_CATEGORIES,
  ...VALID_EXPENSE_CATEGORIES
];

export const VALID_PAYMENT_METHODS = ['GCash', 'Bank Transfer', 'Cash'];
export const VALID_CAT_STATUSES = ['Available', 'Reserved', 'Rehomed', 'Adult'];
export const VALID_HEALTH_LOG_TYPES = ['Vaccination', 'Deworming', 'Vet Checkup'];
export const VALID_PAYMENT_KINDS = ['Reservation Fee', 'Installment', 'Full Balance'];
export const VALID_GROUPING_MODES = ['Unassigned', 'One Cat', 'Group of Cats', 'All Cats'];

// Profile fields an owner can tick as "Unknown", and the column each one controls
export const UNKNOWN_FIELD_COLUMNS = {
  breed: 'breed_name',
  price: 'price_php',
  color: 'color',
  mother: 'mother_label',
  father: 'father_label',
  vaccination: 'vaccination_summary',
  deworming: 'deworming_summary',
  diet: 'diet',
  pedigree: 'pedigree_info',
  papers: 'registration_papers'
};

export function parseUnknownFields(raw) {
  let list = raw;
  if (typeof raw === 'string') {
    try {
      list = JSON.parse(raw);
    } catch {
      list = [];
    }
  }
  if (!Array.isArray(list)) return [];
  return Object.keys(UNKNOWN_FIELD_COLUMNS).filter((key) => list.includes(key));
}

export function todayIso(now = new Date()) {
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function addDaysIso(isoDate, deltaDays) {
  const [y, m, d] = isoDate.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + deltaDays));
  return dt.toISOString().slice(0, 10);
}

export function isValidIsoDate(str) {
  if (typeof str !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(str)) {
    return false;
  }
  const [y, m, d] = str.split('-').map(Number);
  if (m < 1 || m > 12 || d < 1 || d > 31) return false;
  const dt = new Date(Date.UTC(y, m - 1, d));
  return (
    dt.getUTCFullYear() === y &&
    dt.getUTCMonth() === m - 1 &&
    dt.getUTCDate() === d
  );
}

export function isValidTime(str) {
  return typeof str === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(str);
}

export function daysBetween(d1, d2) {
  const [y1, m1, day1] = d1.split('-').map(Number);
  const [y2, m2, day2] = d2.split('-').map(Number);
  const t1 = Date.UTC(y1, m1 - 1, day1);
  const t2 = Date.UTC(y2, m2 - 1, day2);
  return Math.round((t2 - t1) / 86400000);
}

export function computeAge(birthDate, refDate = todayIso()) {
  if (!isValidIsoDate(birthDate)) {
    return { days: 0, weeks: 0, months: 0, label: 'Unknown' };
  }
  const days = Math.max(0, daysBetween(birthDate, refDate));
  const weeks = Math.floor(days / 7);
  const months = Math.floor(days / 30.4375);

  let label;
  if (days < 14) {
    label = `${days} ${days === 1 ? 'day' : 'days'}`;
  } else if (days < 90) {
    label = `${weeks} ${weeks === 1 ? 'week' : 'weeks'}`;
  } else if (days < 365) {
    const remDays = Math.floor(days - months * 30.4375);
    label = remDays >= 7
      ? `${months} ${months === 1 ? 'month' : 'months'}, ${Math.floor(remDays / 7)} wk`
      : `${months} ${months === 1 ? 'month' : 'months'}`;
  } else {
    const years = Math.floor(days / 365);
    const remMonths = Math.floor((days % 365) / 30);
    label = remMonths > 0
      ? `${years} ${years === 1 ? 'yr' : 'yrs'} ${remMonths} mo`
      : `${years} ${years === 1 ? 'year' : 'years'}`;
  }
  return { days, weeks, months, label };
}

export function roundMoney(val) {
  const n = Number(val);
  if (!Number.isFinite(n)) return NaN;
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

export function splitAmountEvenly(totalPhp, count) {
  if (!Number.isInteger(count) || count <= 0) {
    throw new Error('Count must be a positive integer');
  }
  const totalCents = Math.round(Number(totalPhp) * 100);
  const baseCents = Math.floor(totalCents / count);
  const remainder = totalCents - baseCents * count;
  const out = [];
  for (let i = 0; i < count; i++) {
    const cents = baseCents + (i < remainder ? 1 : 0);
    out.push(cents / 100);
  }
  return out;
}

export function detectImageType(buffer) {
  if (!Buffer.isBuffer(buffer) || buffer.length < 12) return null;
  // JPEG: FF D8 FF
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return 'jpg';
  }
  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47 &&
    buffer[4] === 0x0d &&
    buffer[5] === 0x0a &&
    buffer[6] === 0x1a &&
    buffer[7] === 0x0a
  ) {
    return 'png';
  }
  // WebP: RIFF....WEBP
  if (
    buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buffer.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    return 'webp';
  }
  return null;
}

export function isAllowedExtension(filename, detectedType) {
  if (typeof filename !== 'string' || !detectedType) return false;
  const lower = filename.trim().toLowerCase();
  const extMatch = lower.match(/\.([a-z0-9]+)$/);
  if (!extMatch) return false;
  const ext = extMatch[1];
  if (detectedType === 'jpg') return ext === 'jpg' || ext === 'jpeg';
  return ext === detectedType;
}

// Accepts raw base64 or a data: URL and returns the decoded bytes
export function decodeBase64Image(raw) {
  let b64 = typeof raw === 'string' ? raw.trim() : '';
  const commaIdx = b64.indexOf(',');
  if (b64.startsWith('data:') && commaIdx !== -1) b64 = b64.slice(commaIdx + 1);
  return Buffer.from(b64, 'base64');
}

export function cleanText(val, maxLen = 500) {
  if (val === undefined || val === null) return '';
  return String(val).trim().slice(0, maxLen);
}
