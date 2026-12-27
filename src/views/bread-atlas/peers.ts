// Keep the intersection explicit so the inspector can render synchronously.
// peers.test.mjs checks every installed sibling snapshot for additions and removals.
export const peers = [
  {
    slug: 'fermentation-atlas', title: 'Fermentation Atlas',
    foods: ['dosa', 'injera', 'kisra', 'lahoh', 'rewena', 'rye-sourdough', 'sourdough'],
  },
  {
    slug: 'microbial-world-of-food', title: 'Microbial World of Food',
    foods: ['injera', 'kisra', 'rye-sourdough', 'sourdough'],
  },
];
