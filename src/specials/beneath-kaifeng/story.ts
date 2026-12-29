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
    date: 'Today → 1642', year: 1642, duration: 24.76,
    cues: [
      { at: 0, offset: 0, text: 'There’s a clay pot I’d like you to see. Archaeologists found it upside down, beneath the streets of Kaifeng.' },
      { at: 0.25, offset: 7.96, text: 'And what interests me is what was still inside. You can make out the layers, one above another, of mud from the Yellow River.' },
      { at: 0.58, offset: 16.75, text: 'That mud settled there in 1642. Kaifeng was under siege.' },
      { at: 0.78, offset: 21.75, text: 'How did a river get past the city walls?' },
    ],
    note: 'The lane is a composite. The overturned ceramic vessel comes from Dichen Xiyuan, where archaeologists identified layers of the 1642 flood inside it. The question of responsibility is taken up in Inside the walls. The depth to the 1642 deposit varies. Outside the walls at Xinzhengmen, an excavation roughly 8 m deep reached a Song gate. That measures the trench, including layers older than the flood.',
    sources: [excavation, siegeAccount],
  },
  {
    id: 'rivers', title: 'A right to rule', place: 'Yellow River and Yangtze',
    date: 'Legend and imperial politics', year: null, duration: 26.29,
    cues: [
      { at: 0, offset: 0, text: 'Look how close it comes to Kaifeng. There’s the Yellow River on the northern plain, and far to the south, the Yangtze.' },
      { at: 0.31, offset: 8.79, text: 'There’s an old story about Yu the Great. He helped people recover from a flood and, in return, earned the right to rule.' },
      { at: 0.66, offset: 17.94, text: 'Now imagine you’re an emperor, and the river floods. Your rivals could take it as a sign you’d lost that right.' },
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
    date: 'Over centuries', year: null, duration: 25.61,
    cues: [
      { at: 0, offset: 0, text: 'Along the lower Yellow River, you can see the difficulty. Say you build a dike to keep water off your fields.' },
      { at: 0.35, offset: 8.23, text: 'The trouble is, the river carries fine soil. Some of it settles between the dikes, slowly raising the bed.' },
      { at: 0.69, offset: 17.27, text: 'In places the river runs higher than the land you’re farming. Cut through the bank, and gravity does the rest.' },
    ],
    note: 'Schematic cross section. Sediment supply, channel shape and dike maintenance all change over time. This sequence compresses many seasons.',
    sources: [river],
  },
  {
    id: 'dujiangyan', title: 'Dividing the current', place: 'Dujiangyan, Sichuan',
    date: 'Third century BCE to today', year: null, duration: 22.82,
    cues: [
      { at: 0, offset: 0, text: 'Down in the Yangtze basin, a dike points straight into the current of the Min River.' },
      { at: 0.37, offset: 5.94, text: 'They call it the Fish Mouth. It divides the flow, sending water out across the Chengdu Plain to irrigate the fields.' },
      { at: 0.75, offset: 14.46, text: 'The other branch carries off much of the floodwater and silt. Even so, every year there’s silt to dig out.' },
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
    date: 'Ming dynasty · 15th century', year: 1471, duration: 23.04,
    cues: [
      { at: 0, offset: 0, text: 'Think of the work in a single boatload of grain. Far downstream in the Yangtze delta, Ming farmers owed grain in tax.' },
      { at: 0.32, offset: 8.95, text: 'The court had the Grand Canal rebuilt so that a harvest down here could feed people all the way north in Beijing.' },
      { at: 0.64, offset: 16.52, text: 'By 1471 the army carried it the whole way, at local taxpayers’ expense.' },
    ],
    note: 'Transport duties changed in stages. Sending cultivators to haul grain took them away from farm work. The canal helped provision a northern capital, one of many supports of Ming rule.',
    sources: [
      { title: 'Perpetual Happiness', url: 'https://uw.manifoldapp.org/read/perpetual-happiness/section/8e1b5942-87e8-4906-840b-499d09b7e243', credit: 'Shih-shan Henry Tsai, chapter 6, canal reconstruction.' },
      { title: 'Rural Society in the Early Ming', url: 'https://digicoll.lib.berkeley.edu/record/58505/files/IEAS_38_0001.pdf#page=43', credit: 'James C. Shih, UC Berkeley, pp. 34–37, especially p. 37, n. 88.' },
    ],
  },
  {
    id: 'siege', title: 'Inside the walls', place: 'Kaifeng, Henan',
    date: '1642', year: 1642, duration: 30.52,
    cues: [
      { at: 0, offset: 0, text: 'And in Kaifeng, in 1642, both the people besieging the city and the people inside it saw a weapon in the river.' },
      { at: 0.26, offset: 8.71, text: 'Later histories describe men on both sides cutting into the banks. Which cut let the water into Kaifeng? We still don’t know.' },
      { at: 0.57, offset: 17.73, text: 'The walls themselves may have held the water in. At one excavation, the mud it left behind was about three metres deep.' },
      { at: 0.84, offset: 26.68, text: 'At another, it filled our little clay pot.' },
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
    date: '1855 and after', year: 1855, duration: 25.64,
    cues: [
      { at: 0, offset: 0, text: 'Out on the plain, a breach could send the river off in a new direction. For centuries it ran southeast to the Yellow Sea.' },
      { at: 0.3, offset: 9.16, text: 'Then in 1855, a breach in Henan sent it northeast instead, across Shandong to the Bohai Sea.' },
      { at: 0.69, offset: 17.63, text: 'Now it was the turn of people in western Shandong to protect their fields. They began building dikes of their own.' },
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
    date: '1931', year: 1931, duration: 30.32,
    cues: [
      { at: 0, offset: 0, text: 'In 1931, families fled their flooded farms for the cities. But in Wuhan, on the Yangtze, the city flooded too.' },
      { at: 0.34, offset: 10.46, text: 'Water rose around printing presses like this one. How do you go about reporting a flood when you’re caught up in it yourself?' },
      { at: 0.68, offset: 18.84, text: 'One Wuhan reporter, Xie Qianmao, was a refugee. He put together a whole book about the flood in Hankou, part of his own city.' },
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
    date: '9 June 1938 → 1947', year: 1938, duration: 36.47,
    cues: [
      { at: 0, offset: 0, text: 'Seven years later, from Wuhan, Chiang Kai-shek phoned his commanders in Henan. He’d ordered a breach to slow Japan’s advance.' },
      { at: 0.25, offset: 10.08, text: 'Nationalist troops cut the Yellow River dike at Huayuankou. On June 9, 1938, the water broke through. The wheat was ripe.' },
      { at: 0.58, offset: 21.52, text: 'Some was already cut, waiting to be threshed. Most villagers had no warning. Many left their crops behind.' },
      { at: 0.85, offset: 30.74, text: 'It was 1947 before the river was put back on its old course.' },
    ],
    note: 'Chiang Kai-shek called commanders in Henan from Wuhan to ensure his order was carried out. Earlier attempts at Zhaokou failed. The diversion checked the westward advance near Zhengzhou. Flooding endured across parts of Henan, Anhui and Jiangsu. Building and repairing dikes drew on communities already hit by hunger and war. In 1946 and 1947, workers under Chinese and UN relief agencies put the river back on its former course.',
    sources: [
      { title: 'Yellow River Flood, 1938–47', url: 'https://disasterhistory.org/yellow-river-flood-1938-47', credit: 'Micah Muscolino, DisasterHistory.org, the breach, flight and wartime labor.' },
    ],
  },
  {
    id: 'reservoir', title: 'Upstream of the dam', place: 'Three Gorges, Yangtze',
    date: 'Filling began in June 2003', year: 2003, duration: 32.67,
    cues: [
      { at: 0, offset: 0, text: 'On the Yangtze, upstream of the Three Gorges Dam, engineers could tell years in advance where the water would go.' },
      { at: 0.25, offset: 9.09, text: 'The dam would generate electricity and help control floods downstream. In June 2003, the reservoir began to fill.' },
      { at: 0.56, offset: 19.36, text: 'As the water spread over farmland, whole communities had to move. There wasn’t always enough land to settle people together.' },
      { at: 0.78, offset: 28.1, text: 'You could find a new home and still lose your neighbours.' },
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
    date: 'Today', year: null, duration: 21.86,
    cues: [
      { at: 0, offset: 0, text: 'In Kaifeng, above the flood mud, archaeologists found a stone bearing a date. 1695. People were living here again.' },
      { at: 0.55, offset: 10.86, text: 'I keep coming back to that pot. We can follow the river all the way to the sea. The trail of the person who used it ends here.' },
    ],
    note: 'At Yongning Wangfu, the layer above the flood held an inscribed stone dated 1695. It attests to renewed use of the site. We cannot tell which families came back.',
    sources: [excavation],
  },
]
