import { maghrebFoods } from '../../lib/atlas-evidence.ts';

// Release these links only when both snapshots actually contain their shared IDs.
export const paired = ['amboli', 'baursak', 'bhatooru', 'chakuli-pitha', 'khambir', 'sake-manju', 'selroti', 'siddu'];
export const maghreb = maghrebFoods;
export const optional = [...maghreb, 'ftira', 'mantou', 'naan'];

// index.test.mjs checks every installed sibling snapshot for additions and removals.
export const western = [
  'at-kaisersemmel',
  'bialy',
  'de-bremer-klaben',
  'de-gersterbrot',
  'de-kasseler-brot',
  'de-laugenbrezeln',
  'de-ostfriesisches-schwarzbrot',
  'de-schwabische-seele',
  'es-pa-de-pages-catala',
  'es-pan-de-cea',
  'es-pan-galego',
  'it-civraxu',
  'it-pane-di-strettura',
  'it-pizza-di-pasqua',
  'it-schuttelbrot',
  'it-vinschgauer',
  'michetta',
  'pl-chleb-dmosinski-na-tradycyjnym-zakwasie',
  'pl-chleb-domowy-na-zakwasie',
  'pl-chleb-na-zakwasie-z-sadka',
  'pl-chleb-pszenno-zytni-na-zakwasie-z-pomocnego',
  'pl-chleb-pytlowy-wolski-na-zakwasie',
  'pl-chleb-razowiec-zytni-na-zakwasie-z-siedlec-marszalkowski',
  'pl-chleb-wiejski-na-zakwasie-z-pieca-ceglanego-z-bialej',
  'pl-chleb-zytni-na-zakwasie-z-ziemi-mieleckiej',
  'pl-maslomecki-chleb-na-zakwasie',
  'pl-nadbuzanski-chleb-wiejski-na-zakwasie',
  'pt-folar-de-valpacos',
  'tr-afyonkarahisar-patatesli-ekmegi',
  'tr-vakfikebir-ekmegi',
];

export const peers = [
  {
    slug: 'fermentation-atlas', title: 'Fermentation Atlas',
    foods: [...maghreb, ...paired, ...western, 'appam', 'dosa', 'ftira', 'injera', 'kisra', 'lahoh', 'mantou', 'naan', 'rewena', 'rye-sourdough', 'sourdough'].sort(),
  },
  {
    slug: 'microbial-world-of-food', title: 'Microbial World of Food',
    foods: ['injera', 'kisra', 'rye-sourdough', 'sourdough'],
  },
];
