// Filenames at cue starts in narration order. The player selects the reservoir
// image separately because the observation changes eight seconds into that shot.
export const stillOverrides: Record<string, string[]> = {
  rivers: ['rivers-cue1.webp', 'rivers-cue2.webp', 'rivers-cue3.webp'],
  canal: ['canal.webp', 'canal-cue2.webp', 'canal-cue3.webp'],
  avulsion: ['avulsion-cue1.webp', 'avulsion-cue2.webp', 'avulsion-cue3.webp'],
  breach: ['breach-cue1.webp', 'breach-cue2.webp', 'breach-cue3.webp', 'breach-cue4.webp'],
  reservoir: ['reservoir-1993.webp', 'reservoir-1993.webp', 'reservoir.webp', 'reservoir.webp'],
}

export const stillDescriptions: Record<string, string[]> = {
  rivers: [
    'The gold Yellow River loops north across the plain. The jade Yangtze runs farther south.',
    'On the globe, the two modern river systems cross eastern Asia toward the Pacific.',
    'The Yellow River passes north of Kaifeng on the plain.',
  ],
  canal: [
    'A model grain boat carries baskets under a battened sail.',
    'The approximate Ming grain corridor runs north from Yangzhou through Linqing to Tongzhou for Beijing.',
    'At the northern end of the route, the boat reaches Tongzhou, which supplied Beijing.',
  ],
  avulsion: [
    'Before 1855 the lower Yellow River flowed southeast toward the Yellow Sea.',
    'The old course fades beside a northeastern course to the Bohai Sea, mapped by 1900.',
    'The new channel crosses Shandong north of the old route. The lines are approximate.',
  ],
  breach: [
    'At Huayuankou the prewar Yellow River continues east and then northeast.',
    'Ripe wheat stands beside the Yellow River in an illustrative field model.',
    'One diversion follows the Jialu southeast toward the Huai. The line shows direction, not flood area.',
    'In 1947 the river returned northeast. The southward diversion fades.',
  ],
  reservoir: [
    'The Yangtze winds through a narrow near-dam reach before construction.',
    'The near-dam channel widens between the two observations. Dark jade marks water seen on both dates.',
    'Upstream tributary arms spread into valleys. Dark jade marks water seen on both dates.',
    'The illustrated dam spans the channel downstream of the widened reach.',
  ],
}
