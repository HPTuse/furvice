// Pictures and card colors an owner can pick for a budget.
// The server imports these lists too, so the choices and the validation always match.
export const BUDGET_IMAGES = [
  { key: 'food', label: 'Orange cat with a food bowl' },
  { key: 'milk', label: 'Cream cat with a milk bottle' },
  { key: 'broom', label: 'Grey cat with a broom and litter box' },
  { key: 'vet-basket', label: 'Cat in a basket with a stethoscope' },
  { key: 'first-aid', label: 'Calico cat with a first aid kit' },
  { key: 'testing', label: 'Siamese cat with a magnifying glass' },
  { key: 'grooming', label: 'White cat with a brush and towel' },
  { key: 'nursery', label: 'Cream cat in a nursery basket' },
  { key: 'playtime', label: 'Tuxedo cat with a scratching post' },
  { key: 'certificate', label: 'Fluffy cat with a certificate' },
  { key: 'gift-bag', label: 'Orange cat in a gift bag' },
  { key: 'carrier', label: 'Grey cat in a travel carrier' },
  { key: 'fresh-air', label: 'Sleeping cat with an air purifier' },
  { key: 'photo-day', label: 'Cream cat with a camera' },
  { key: 'bookkeeping', label: 'Tortoiseshell cat with a notebook' }
];

export const BUDGET_COLORS = [
  { key: 'sage', label: 'Sage' },
  { key: 'peach', label: 'Peach' },
  { key: 'honey', label: 'Honey' },
  { key: 'sky', label: 'Sky' },
  { key: 'lavender', label: 'Lavender' },
  { key: 'teal', label: 'Teal' },
  { key: 'pink', label: 'Pink' },
  { key: 'cocoa', label: 'Cocoa' }
];

const IMAGE_KEYS = new Set(BUDGET_IMAGES.map((x) => x.key));
const COLOR_KEYS = new Set(BUDGET_COLORS.map((x) => x.key));

export const isBudgetImage = (key) => IMAGE_KEYS.has(key);
export const isBudgetColor = (key) => COLOR_KEYS.has(key);
export const budgetImageSrc = (key) => `/assets/icons/budgets/${key}.webp`;

const LOOK_BY_CATEGORY = {
  'Food - Wet': ['food', 'honey'],
  'Food - Dry': ['food', 'honey'],
  'Food - Treats': ['food', 'honey'],
  'Potty Litter': ['broom', 'sage'],
  'Cleaning': ['broom', 'sage'],
  'Vet Care': ['vet-basket', 'peach'],
  'Grooming': ['grooming', 'pink'],
  'Papers / Reg': ['certificate', 'lavender'],
  'Buyer Freebies': ['gift-bag', 'teal']
};

// What a budget card shows. Budgets made before pictures existed (image and color are null)
// get a look that suits their first category until the owner picks one. '' means "no picture".
export function budgetLook(b) {
  const [image, color] = LOOK_BY_CATEGORY[(b.categories || [])[0]] || ['', 'sage'];
  return {
    image: b.image == null ? image : (isBudgetImage(b.image) ? b.image : ''),
    color: isBudgetColor(b.color) ? b.color : color
  };
}
