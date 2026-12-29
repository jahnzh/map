import type { Chapter, Source } from './timeline.ts'

const excavation: Source = {
  title: 'Five excavations in Kaifeng',
  url: 'https://pmc.ncbi.nlm.nih.gov/articles/PMC7048742/',
  credit: 'Storozum et al., Scientific Reports (2020), Figs. 2–9 and Discussion.',
}
const siegeAccount: Source = { title: '明通鑑 · A Chronicle of the Ming', url: 'https://zh.wikisource.org/wiki/明通鑑/卷092', credit: 'Xia Xie, vol. 92, account of the opposing cuts at Kaifeng.' }
const river: Source = {
  title: 'Yellow River flooding and human interventions',
  url: 'https://pmc.ncbi.nlm.nih.gov/articles/PMC9946347/',
  credit: 'Yu et al., Science Advances (2023), Figs. 1–2 and Discussion.',
}

export const chapters: Chapter[] = [
  {
    id: 'street', title: 'Under the street', place: 'Kaifeng, Henan',
    date: 'Today → 1642', year: 1642, duration: 25,
    cues: [
      { at: 0, offset: 0, text: 'Beneath the streets of Kaifeng, archaeologists found a clay pot. Upside down.' },
      { at: 0.25, offset: 7, text: 'Inside, they could still make out layer upon layer of mud from the Yellow River.' },
      { at: 0.58, offset: 13.1, text: 'It settled there in 1642, while the city was under siege.' },
      { at: 0.78, offset: 18.9, text: 'Who let the river in? And who was the water meant to stop?' },
    ],
    note: 'The lane is a composite. The overturned ceramic vessel comes from Dichen Xiyuan, where archaeologists identified layers of the 1642 flood inside it. The question of responsibility is taken up in Inside the walls. The depth to the 1642 deposit varies. Outside the walls at Xinzhengmen, an excavation roughly 8 m deep reached a Song gate. That measures the trench, including layers older than the flood.',
    sources: [excavation, siegeAccount],
  },
  {
    id: 'rivers', title: 'A right to rule', place: 'Yellow River and Yangtze',
    date: 'Legend and imperial politics', year: null, duration: 25,
    cues: [
      { at: 0, offset: 0, text: 'Here’s Kaifeng, on the northern plain. The Yellow River runs close by. Far to the south is the Yangtze.' },
      { at: 0.31, offset: 8, text: 'There’s an old story about Yu the Great. He helped people recover from a flood. That, the story goes, earned him the right to rule.' },
      { at: 0.66, offset: 17.2, text: 'A flood could even call an emperor’s right to rule into question. So how do you keep the river out?' },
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
    date: 'Over centuries', year: null, duration: 23,
    cues: [
      { at: 0, offset: 0, text: 'Along the lower Yellow River, you build a dike. Behind it, you can plant a crop.' },
      { at: 0.35, offset: 6.1, text: 'But the river carries fine soil. Between the dikes, some of it settles. Little by little, the riverbed rises.' },
      { at: 0.69, offset: 14.3, text: 'In places, the river now runs above the fields. Cut through the bank, and gravity does the rest.' },
    ],
    note: 'Schematic cross section. Sediment supply, channel shape and dike maintenance all change over time. This sequence compresses many seasons.',
    sources: [river],
  },
  {
    id: 'dujiangyan', title: 'Dividing the current', place: 'Dujiangyan, Sichuan',
    date: 'Third century BCE to today', year: null, duration: 23,
    cues: [
      { at: 0, offset: 0, text: 'There’s another way to steer a river. South, in the Yangtze basin, a dike splits the Min River in two.' },
      { at: 0.37, offset: 7.8, text: 'It’s called the Fish Mouth. One branch waters the Chengdu Plain. The other carries off much of the floodwater and silt.' },
      { at: 0.75, offset: 16.4, text: 'Every year, crews dig out the silt. A harvest depends on work like this.' },
    ],
    note: 'Dujiangyan has changed over more than two millennia. The grain in the next scene comes from the distant Yangtze delta. The share of flow in each branch varies. A spillway also diverts excess water and sediment out of the irrigation branch.',
    sources: [
      { title: 'Dujiangyan Irrigation System', url: 'https://whc.unesco.org/en/list/1001/', credit: 'UNESCO World Heritage Centre, historical overview.' },
      { title: 'Water and sediment diversions at Dujiangyan', url: 'https://www.mdpi.com/2071-1050/12/6/2431', credit: 'Sustainability (2020), headworks and seasonal operation.' },
      { title: 'The middle Minjiang', url: 'https://www.mdpi.com/2073-4441/18/13/1575', credit: 'Water, study area and Fig. 1, upper Yangtze drainage.' },
    ],
  },
  {
    id: 'canal', title: 'The cost of a boatload', place: 'Grand Canal to Beijing',
    date: 'Ming dynasty · 15th century', year: 1471, duration: 25,
    cues: [
      { at: 0, offset: 0, text: 'But who gets the harvest? Far downstream, in the Yangtze delta, Ming farmers owed part of their grain in tax.' },
      { at: 0.32, offset: 8.5, text: 'The court rebuilt the Grand Canal to ship it north. A harvest in the south could feed the capital, Beijing.' },
      { at: 0.64, offset: 16.5, text: 'By 1471, the army carried the grain all the way. Local taxpayers paid for the journey.' },
    ],
    note: 'Transport duties changed in stages. Sending cultivators to haul grain took them away from farm work. The canal helped provision a northern capital, one of many supports of Ming rule.',
    sources: [
      { title: 'Perpetual Happiness', url: 'https://uw.manifoldapp.org/read/perpetual-happiness/section/8e1b5942-87e8-4906-840b-499d09b7e243', credit: 'Shih-shan Henry Tsai, chapter 6, canal reconstruction.' },
      { title: 'Rural Society in the Early Ming', url: 'https://digicoll.lib.berkeley.edu/record/58505/files/IEAS_38_0001.pdf#page=43', credit: 'James C. Shih, UC Berkeley, pp. 34–37, especially p. 37, n. 88.' },
    ],
  },
  {
    id: 'siege', title: 'Inside the walls', place: 'Kaifeng, Henan',
    date: '1642', year: 1642, duration: 35,
    cues: [
      { at: 0, offset: 0, text: 'Water could keep a city fed. In 1642, at the siege of Kaifeng, both sides saw a weapon in the Yellow River.' },
      { at: 0.26, offset: 9.2, text: 'Later histories describe both rebels and defenders cutting into the banks. Which side let the water into the city? We still don’t know.' },
      { at: 0.57, offset: 19.3, text: 'Once inside, the water may have been trapped by the city walls. At one site it left about three metres of mud.' },
      { at: 0.84, offset: 27.6, text: 'At another, it filled that overturned pot. A little of the river, still inside.' },
    ],
    note: 'Five excavations tell different parts of the story. Xinzhengmen preserves a scoured channel. Yongning Wangfu has brick debris in silt. At Dichen Xiyuan, layers survived inside a pot. At Xinjiekou a courtyard held a plaque dated 1637. At Yulongwan archaeologists found two people on a wooden bed frame.',
    sources: [
      excavation,
      { title: '明史紀事本末 · Events of the Ming', url: 'https://zh.wikisource.org/wiki/明史紀事本末/卷78', credit: 'Gu Yingtai, vol. 78, siege entries for the eighth and ninth lunar months.' },
      siegeAccount,
    ],
  },
  {
    id: 'avulsion', title: 'A different sea', place: 'Henan to Shandong',
    date: '1855 and after', year: 1855, duration: 25,
    cues: [
      { at: 0, offset: 0, text: 'Out on the plain, even the course of the river could change. For centuries it ran southeast to the Yellow Sea.' },
      { at: 0.3, offset: 8.2, text: 'In 1855, a breach in Henan sent the river northeast, across Shandong to the Bohai Sea.' },
      { at: 0.69, offset: 16.4, text: 'Now it was the turn of people in western Shandong to protect their fields. They began building dikes themselves.' },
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
    date: '1931', year: 1931, duration: 32,
    cues: [
      { at: 0, offset: 0, text: 'And if you have to leave your fields? In 1931, families fled flooded farms for the cities. On the Yangtze, Wuhan flooded too.' },
      { at: 0.34, offset: 10.3, text: 'This is a printing press. It presses paper against inked type. Across the flood zone, water reached the very machines that could spread the news.' },
      { at: 0.68, offset: 20.6, text: 'One refugee left us an account. Xie Qianmao, a Wuhan reporter, compiled a book about the flood in Hankou, part of his own city.' },
    ],
    note: 'Flooding disrupted printing across the disaster zone. Xie Qianmao compiled The Great 1931 Hankou Flood. The year in the title dates the disaster. The scene imagines the city, without placing him at a particular press or assigning him words.',
    sources: [
      { title: 'How a platen press works', url: 'https://collections.museumsvictoria.com.au/items/715251', credit: 'Museums Victoria, HT 15171. Paper meets inked raised type. A mechanical comparison only.' },
      { title: 'The Central China Flood, 1931', url: 'https://disasterhistory.org/central-china-flood-1931', credit: 'Chris Courtney, DisasterHistory.org, displacement and contemporary journalism.' },
      { title: '一九三一年漢口大水記', url: 'https://ci.nii.ac.jp/ncid/BD12543745', credit: 'CiNii Books, catalog entry for a reprint crediting 謝蒨茂 as compiler.' },
    ],
  },
  {
    id: 'breach', title: 'The wheat was ready', place: 'Huayuankou, Yellow River',
    date: '9 June 1938 → 1947', year: 1938, duration: 35,
    cues: [
      { at: 0, offset: 0, text: 'Seven years later, from Wuhan, Chiang Kai-shek phoned his commanders in Henan. He’d ordered a breach in the Yellow River dike to slow Japan’s advance.' },
      { at: 0.25, offset: 11.1, text: 'Nationalist troops cut the dike at Huayuankou. On June 9, 1938, the water broke through. The wheat was ripe.' },
      { at: 0.58, offset: 20.4, text: 'Some of it was already cut, waiting to be threshed. Most villagers had no warning. Many fled, leaving their crops behind.' },
      { at: 0.85, offset: 29.5, text: 'It took until 1947 to put the river back.' },
    ],
    note: 'Chiang Kai-shek called commanders in Henan from Wuhan to ensure his order was carried out. Earlier attempts at Zhaokou failed. The diversion checked the westward advance near Zhengzhou. Flooding endured across parts of Henan, Anhui and Jiangsu. Building and repairing dikes drew on communities already hit by hunger and war. In 1946 and 1947, workers under Chinese and UN relief agencies put the river back on its former course.',
    sources: [
      { title: 'Yellow River Flood, 1938–47', url: 'https://disasterhistory.org/yellow-river-flood-1938-47', credit: 'Micah Muscolino, DisasterHistory.org, the breach, flight and wartime labor.' },
    ],
  },
  {
    id: 'reservoir', title: 'Upstream of the dam', place: 'Three Gorges, Yangtze',
    date: 'Filling began in June 2003', year: 2003, duration: 33,
    cues: [
      { at: 0, offset: 0, text: 'What if you knew years in advance where the water would go? On the Yangtze, engineers could draw that line.' },
      { at: 0.25, offset: 7.6, text: 'In June 2003, the Three Gorges reservoir began to fill. The dam would generate electricity and help control floods downstream.' },
      { at: 0.56, offset: 18.8, text: 'Upstream, farmland went under water. Villagers had to move. There wasn’t always enough land to settle them together.' },
      { at: 0.78, offset: 27.4, text: 'You could find a new home and still lose your neighbours.' },
    ],
    note: 'Flood protection downstream was a design goal. The reservoir extends roughly 600 km upstream. The images show a short reach near the dam on 24 September 1993 and 15 September 2013. Resettlement split some communities as land for new homes and farming was scarce.',
    sources: [
      { title: 'Rise of the Three Gorges Dam', url: 'https://science.nasa.gov/svs/rise-of-the-three-gorges-dam/', credit: 'NASA Scientific Visualization Studio, flood protection as a design goal downstream.' },
      { title: 'Three Gorges Dam, China', url: 'https://eros.usgs.gov/earthshots/three-gorges-dam-china', credit: 'USGS EROS, Earthshots, project history and Landsat dates.' },
      { title: 'Anticipation of Migration and Psychological Stress', url: 'https://pmc.ncbi.nlm.nih.gov/articles/PMC2829888/', credit: 'Three Gorges study, social consequences of involuntary migration.' },
      { title: 'Agriculture in the Three Gorges Reservoir Area', url: 'https://pmc.ncbi.nlm.nih.gov/articles/PMC10040507/', credit: 'Discussion of submerged farmland and reclamation, reference 27.' },
    ],
  },
  {
    id: 'return', title: 'On the same ground', place: 'Kaifeng, Henan',
    date: 'Today', year: null, duration: 19,
    cues: [
      { at: 0, offset: 0, text: 'Back in Kaifeng, above the mud, archaeologists found an inscription dated 1695. By then, people were living here again.' },
      { at: 0.55, offset: 10.7, text: 'We can follow the river all the way to the sea. The trail of whoever used that pot ends here.' },
    ],
    note: 'At Yongning Wangfu, the layer above the flood held an inscribed stone dated 1695. It attests to renewed use of the site. We cannot tell which families came back.',
    sources: [excavation],
  },
]
