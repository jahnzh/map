// Keep this metadata independent of the WebGL scene bundle. Each array follows
// narration order. The final cue deliberately returns to the opening image.
export const stillOverrides: Record<string, string[]> = {
  street: ['street.webp', 'street-cue2.webp', 'street-cue3.webp', 'return.webp'],
  silt: ['silt-cue1.webp', 'silt-cue2.webp', 'silt-cue3.webp'],
  dujiangyan: ['dujiangyan-cue1.webp', 'dujiangyan-cue2.webp', 'dujiangyan-cue3.webp'],
  siege: ['siege-cue1.webp', 'siege-cue2.webp', 'siege-cue3.webp', 'siege-cue4.webp'],
  wuhan: ['wuhan-cue1.webp', 'wuhan.webp', 'wuhan-cue3.webp'],
  return: ['return.webp', 'street.webp'],
}

export const stillCaptions: Record<string, string[]> = {
  street: [
    'Kaifeng · Today',
    'Kaifeng · Below the paving',
    'Kaifeng · 1642',
    'Kaifeng · Below the street',
  ],
  silt: [
    'Lower Yellow River · Silt',
    'Lower Yellow River · Deposition',
    'Lower Yellow River · Raised bed',
  ],
  dujiangyan: ['Min River · Fish Mouth', 'Min River · Inner and Outer', 'Min River · Baopingkou'],
  siege: [
    'Kaifeng · 1642 · City wall',
    'Kaifeng · Separate excavations',
    'Yongning Wangfu · 1642',
    'Dichen Xiyuan · 1642',
  ],
  wuhan: ['Wuhan · Yangtze · 1931', 'Wuhan · 1931 · Imagined print shop', 'Wuhan · Yangtze · 1931'],
  return: ['Kaifeng · Beneath the street', 'Kaifeng · Today'],
}

export const stillNotes: Record<string, string> = {
  street:
    'A composite lane, paving and flood deposits. The depth of the 1642 layer varies across Kaifeng.',
  silt: 'A schematic section across the lower Yellow River. The dashed line marks field level as sediment and dikes rise. Heights and grains are exaggerated.',
  dujiangyan:
    'Looking upstream. Water moves toward us. The Inner River on the right feeds the irrigation intake. At high water, excess water and sediment cross Feishayan toward the Outer River on the left. The channel shapes and arrows are schematic.',
  siege:
    'Illustrative wall, then finds from five separate excavations. The comparison shows a plaque at Xinjiekou, cobbles at Xinzhengmen and coins at Yulongwan. The roughly 8 m trench reached Song remains. Yongning Wangfu’s 1642 deposit was about 3 m thick. The overturned vessel is from Dichen Xiyuan. The objects and fill are reconstructions.',
  wuhan:
    'An imagined Wuhan print shop. The rising water, press and loose sheets illustrate disruption to printing. No specific shop, flood height or episode in Xie’s life is depicted.',
  return:
    'A composite of buried remains and the same illustrative modern street that opens the film. The finds cannot identify the families who returned.',
}
