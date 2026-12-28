type Source = { title: string; url: string; credit: string }
type Chapter = {
  id: string
  title: string
  place: string
  date: string
  year: number | null
  duration: number
  cues: Array<{ at: number; text: string }>
  note: string
  sources: Source[]
}

const excavation: Source = {
  title: 'Five excavations in Kaifeng',
  url: 'https://pmc.ncbi.nlm.nih.gov/articles/PMC7048742/',
  credit: 'Storozum et al., Scientific Reports (2020), Figs. 2–9 and Discussion.',
}
const river: Source = {
  title: 'Yellow River flooding and human interventions',
  url: 'https://pmc.ncbi.nlm.nih.gov/articles/PMC9946347/',
  credit: 'Yu et al., Science Advances (2023), Figs. 1–2 and Discussion.',
}

export const chapters: Chapter[] = [
  {
    id: 'street', title: 'Under the street', place: 'Kaifeng, Henan',
    date: 'Today → 1642', year: 1642, duration: 23,
    cues: [
      { at: 0, text: 'Beneath streets like this one in Kaifeng lies an older city.' },
      { at: 0.25, text: 'Dig down inside the old walls. About two metres below ground, you can find river mud.' },
      { at: 0.58, text: 'The Yellow River left it here in 1642.' },
      { at: 0.78, text: 'Who decides which land the water takes?' },
    ],
    note: 'A composite street. The depth to the 1642 deposit varies. Outside the walls at Xinzhengmen, an excavation roughly 8 m deep reached a Song gate. That measures the trench, including layers older than the flood.',
    sources: [excavation],
  },
  {
    id: 'rivers', title: 'A right to rule', place: 'Yellow River and Yangtze',
    date: 'Legend and imperial politics', year: null, duration: 23,
    cues: [
      { at: 0, text: 'Follow the Yellow River across the northern plain. Farther south runs the Yangtze.' },
      { at: 0.31, text: 'In legend, Yu the Great earned the right to rule by helping people recover from a flood.' },
      { at: 0.66, text: 'A flood could also give critics grounds to ask whether a dynasty had lost the Mandate of Heaven.' },
    ],
    note: 'The Mandate was a claim that Heaven sanctioned a ruler. Rivals could invoke it too. Readings of disasters as political signs varied.',
    sources: [
      { title: 'The plains and rivers of China', url: 'https://afe.easia.columbia.edu/china/geog/maps.htm', credit: 'Columbia University, Asia for Educators, relief and river maps.' },
      { title: 'Imperial China’s Dynasties', url: 'https://education.nationalgeographic.org/resource/imperial-chinas-dynasties/', credit: 'National Geographic Education, Xia tradition.' },
      { title: 'Chinese Philosophical Terms', url: 'https://pages.ucsd.edu/~dkjordan/chin/PhiloTerms.html', credit: 'David K. Jordan, UC San Diego, entry on Tiān Mìng.' },
    ],
  },
  {
    id: 'silt', title: 'A river above the fields', place: 'Lower Yellow River',
    date: 'Over centuries', year: null, duration: 18,
    cues: [
      { at: 0, text: 'Upstream, rain washes fine soil from the Loess Plateau into the Yellow River.' },
      { at: 0.35, text: 'Dikes protect the fields. Between them, sediment settles and the riverbed rises.' },
      { at: 0.69, text: 'Where the bed rises above the fields, a breach sends water downhill.' },
    ],
    note: 'Schematic cross section. Sediment supply, channel shape and dike maintenance all change over time. This sequence compresses many seasons.',
    sources: [river],
  },
  {
    id: 'dujiangyan', title: 'Dividing the current', place: 'Dujiangyan, Sichuan',
    date: 'Third century BCE to today', year: null, duration: 18,
    cues: [
      { at: 0, text: 'In the Yangtze basin, a dike called the Fish Mouth splits the Min River.' },
      { at: 0.37, text: 'One branch waters the Chengdu Plain. The other carries away much of the floodwater and sediment.' },
      { at: 0.75, text: 'Every year, crews dig out sediment.' },
    ],
    note: 'Dujiangyan has changed over more than two millennia. The share of flow in each branch varies. A spillway also diverts excess water and sediment out of the irrigation branch.',
    sources: [
      { title: 'Dujiangyan Irrigation System', url: 'https://whc.unesco.org/en/list/1001/', credit: 'UNESCO World Heritage Centre, historical overview.' },
      { title: 'Water and sediment diversions at Dujiangyan', url: 'https://www.mdpi.com/2071-1050/12/6/2431', credit: 'Sustainability (2020), headworks and seasonal operation.' },
      { title: 'The middle Minjiang', url: 'https://www.mdpi.com/2073-4441/18/13/1575', credit: 'Water, study area and Fig. 1, upper Yangtze drainage.' },
    ],
  },
  {
    id: 'canal', title: 'The cost of a boatload', place: 'Grand Canal to Beijing',
    date: 'Ming dynasty · 15th century', year: 1471, duration: 22,
    cues: [
      { at: 0, text: 'For farming families in the Yangtze delta, part of the harvest was due in tax.' },
      { at: 0.32, text: 'The Ming court rebuilt the Grand Canal to bring that grain north to feed Beijing.' },
      { at: 0.64, text: 'In 1471 the army took over the whole journey. Local taxpayers still paid for it.' },
    ],
    note: 'Transport duties changed in stages. Sending cultivators to haul grain took them away from farm work. The canal helped provision a northern capital, one of many supports of Ming rule.',
    sources: [
      { title: 'Perpetual Happiness', url: 'https://uw.manifoldapp.org/read/perpetual-happiness/section/8e1b5942-87e8-4906-840b-499d09b7e243', credit: 'Shih-shan Henry Tsai, chapter 6, canal reconstruction.' },
      { title: 'Rural Society in the Early Ming', url: 'https://digicoll.lib.berkeley.edu/record/58505/files/IEAS_38_0001.pdf#page=43', credit: 'James C. Shih, UC Berkeley, pp. 34–37, especially p. 37, n. 88.' },
    ],
  },
  {
    id: 'siege', title: 'Inside the walls', place: 'Kaifeng, Henan',
    date: '1642', year: 1642, duration: 24,
    cues: [
      { at: 0, text: 'Rebels besieged Kaifeng. Both sides saw a weapon in the Yellow River.' },
      { at: 0.26, text: 'Who caused the decisive breach is unclear. The city walls may have trapped water inside.' },
      { at: 0.57, text: 'At Yongning Wangfu, the flood left a layer of sediment about three metres thick.' },
      { at: 0.84, text: 'Elsewhere, it filled an overturned pot.' },
    ],
    note: 'Five excavations tell different parts of the story. Xinzhengmen preserves a scoured channel. Yongning Wangfu has brick debris in silt. At Dichen Xiyuan, layers survived inside a pot. At Xinjiekou a courtyard held a plaque dated 1637. At Yulongwan archaeologists found two people on a wooden bed frame.',
    sources: [
      excavation,
      { title: '明史紀事本末 · Events of the Ming', url: 'https://zh.wikisource.org/wiki/明史紀事本末/卷78', credit: 'Gu Yingtai, vol. 78, siege entries for the eighth and ninth lunar months.' },
      { title: '明通鑑 · A Chronicle of the Ming', url: 'https://zh.wikisource.org/wiki/明通鑑/卷092', credit: 'Xia Xie, vol. 92, account of the opposing cuts at Kaifeng.' },
    ],
  },
  {
    id: 'avulsion', title: 'A different sea', place: 'Henan to Shandong',
    date: '1855 and after', year: 1855, duration: 19,
    cues: [
      { at: 0, text: 'For centuries the lower river ran southeast to the Yellow Sea.' },
      { at: 0.3, text: 'In 1855 it broke through in Henan and turned northeast through Shandong to the Bohai Sea.' },
      { at: 0.69, text: 'In western Shandong, residents built dikes before the province supervised new ones.' },
    ],
    note: 'An avulsion is a shift into a different channel. These routes summarize a transition. Floods kept cutting through the new banks. In 1875 provincial officials began supervising additional dikes in western Shandong.',
    sources: [
      river,
      { title: 'A new delta on the Bohai Sea', url: 'https://www.sedimentology.geo.ttu.edu/wp-content/uploads/2017/06/Wu-Xiao-et-al_2017_Geomorphology_Huanghe-delta-lobe.pdf#page=2', credit: 'Wu et al., Geomorphology 292 (2017), p. 116.' },
      { title: 'Shandong’s dikes', url: 'https://knowledge.uchicago.edu/records/nq5sy-2c372/files/Knorr_uchicago_0330D_15184.pdf#page=326', credit: 'Knorr, University of Chicago dissertation, pp. 301 and 312, n. 49.' },
    ],
  },
  {
    id: 'wuhan', title: 'The reporter', place: 'Wuhan, middle Yangtze',
    date: '1931', year: 1931, duration: 20,
    cues: [
      { at: 0, text: 'In 1931 people fled flooded farms for the cities. Then the Yangtze flooded Wuhan too.' },
      { at: 0.34, text: 'Water reached the printing presses. A local journalist, Xie Qianmao, became a refugee.' },
      { at: 0.68, text: 'He compiled a book, The Great 1931 Hankou Flood.' },
    ],
    note: 'Flooding disrupted printing across the disaster zone. Xie compiled a book about Hankou, part of Wuhan. The scene imagines the city, without placing him at a particular press or assigning him words.',
    sources: [
      { title: 'The Central China Flood, 1931', url: 'https://disasterhistory.org/central-china-flood-1931', credit: 'Chris Courtney, DisasterHistory.org, displacement and contemporary journalism.' },
      { title: '一九三一年漢口大水記', url: 'https://ci.nii.ac.jp/ncid/BD12543745', credit: 'CiNii Books, catalog entry for a reprint crediting 謝蒨茂 as compiler.' },
    ],
  },
  {
    id: 'breach', title: 'The wheat was ready', place: 'Huayuankou, Yellow River',
    date: '9 June 1938 → 1947', year: 1938, duration: 25,
    cues: [
      { at: 0, text: 'To slow Japan’s advance, Chinese Nationalist troops cut the dike at Huayuankou.' },
      { at: 0.25, text: 'On June 9, water broke through. Villagers had little warning. Wheat stood ripe or lay waiting for threshing.' },
      { at: 0.58, text: 'Families couldn’t save everything. Local people supplied labor and materials for dikes.' },
      { at: 0.85, text: 'Workers restored the river’s prewar course in 1947.' },
    ],
    note: 'The order came from Chiang Kai-shek. The diversion checked the westward advance near Zhengzhou. Flooding endured across parts of Henan, Anhui and Jiangsu. Building and repairing dikes drew on communities already hit by hunger and war. In 1946 and 1947, workers under Chinese and UN relief agencies put the river back on its former course.',
    sources: [
      { title: 'Yellow River Flood, 1938–47', url: 'https://disasterhistory.org/yellow-river-flood-1938-47', credit: 'Micah Muscolino, DisasterHistory.org, the breach, flight and wartime labor.' },
    ],
  },
  {
    id: 'reservoir', title: 'Upstream of the dam', place: 'Three Gorges, Yangtze',
    date: 'Filling began in June 2003', year: 2003, duration: 25,
    cues: [
      { at: 0, text: 'On the Yangtze, engineers could plan years ahead for a rising waterline.' },
      { at: 0.25, text: 'The Three Gorges reservoir began filling in June 2003. Water behind the dam would generate electricity.' },
      { at: 0.56, text: 'Upstream, farms disappeared under water. Villagers had to leave their homes.' },
      { at: 0.78, text: 'Families who had been neighbours could end up far apart.' },
    ],
    note: 'The reservoir extends roughly 600 km upstream. The images show a short reach near the dam on 24 September 1993 and 15 September 2013. Resettlement split some communities as land for new homes and farming was scarce.',
    sources: [
      { title: 'Three Gorges Dam, China', url: 'https://eros.usgs.gov/earthshots/three-gorges-dam-china', credit: 'USGS EROS, Earthshots, project history and Landsat dates.' },
      { title: 'Anticipation of Migration and Psychological Stress', url: 'https://pmc.ncbi.nlm.nih.gov/articles/PMC2829888/', credit: 'Three Gorges study, social consequences of involuntary migration.' },
      { title: 'Agriculture in the Three Gorges Reservoir Area', url: 'https://pmc.ncbi.nlm.nih.gov/articles/PMC10040507/', credit: 'Discussion of submerged farmland and reclamation, reference 27.' },
    ],
  },
  {
    id: 'return', title: 'On the same ground', place: 'Kaifeng, Henan',
    date: 'Today', year: null, duration: 15,
    cues: [
      { at: 0, text: 'Back in Kaifeng, above the mud of 1642, archaeologists found signs of people living here again.' },
      { at: 0.55, text: 'When we protect a street like this one, whose fields take the water?' },
    ],
    note: 'At Yongning Wangfu, the layer above the flood held an inscribed stone dated 1695. It attests to renewed use of the site. We cannot tell which families came back.',
    sources: [excavation],
  },
]
