import { isBudgetColor } from './budgetLooks.js';

// Pictures an owner can pick for a goal. Goals share the budget card colors.
// The server imports this list too, so the choices and the validation always match.
export const GOAL_IMAGES = [
  { key: 'maternity', label: 'Mother cat with kittens and a vet kit' },
  { key: 'playpen', label: 'Orange cat in a playpen' },
  { key: 'catio', label: 'Grey cat with an outdoor enclosure' },
  { key: 'climate', label: 'Tabby cat with an air conditioner' },
  { key: 'power', label: 'Orange cat with a backup battery' },
  { key: 'import', label: 'Ragdoll cat with a passport' },
  { key: 'pedigree', label: 'Two cats with a pedigree scroll' },
  { key: 'incubator', label: 'Kitten in an incubator' },
  { key: 'dna-test', label: 'Cat with glasses and a test kit' },
  { key: 'salon', label: 'White cat with a bath and dryer' },
  { key: 'smart-home', label: 'Cream cat with a smart litter box' },
  { key: 'studio', label: 'Orange cat in a photo studio' },
  { key: 'show-win', label: 'Cream cat with a trophy' },
  { key: 'delivery', label: 'Cat in a carrier with a van' },
  { key: 'cushion', label: 'Sleeping cat with a piggy bank' }
];

const IMAGE_KEYS = new Set(GOAL_IMAGES.map((x) => x.key));

export const isGoalImage = (key) => IMAGE_KEYS.has(key);
export const goalImageSrc = (key) => `/assets/icons/goals/${key}.webp`;

const LOOK_BY_NAME = [
  [/vet|emergency|medical|maternity/i, 'maternity', 'peach'],
  [/playpen|enclosure|cage/i, 'playpen', 'honey'],
  [/catio|room|renovat/i, 'catio', 'sage'],
  [/show|accredit/i, 'show-win', 'lavender']
];

// What a goal card shows. Goals made before pictures existed (image and color are null)
// get a look that suits their name until the owner picks one. '' means "no picture".
export function goalLook(g) {
  const [, image, color] = LOOK_BY_NAME.find(([pattern]) => pattern.test(g.name)) || [null, '', 'sky'];
  return {
    image: g.image == null ? image : (isGoalImage(g.image) ? g.image : ''),
    color: isBudgetColor(g.color) ? g.color : color
  };
}
