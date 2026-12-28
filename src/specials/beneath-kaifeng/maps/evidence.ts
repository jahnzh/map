const terrain = {
  title: 'Modern relief · Mapzen Terrain Tiles',
  url: 'https://github.com/tilezen/joerd/blob/master/docs/data-sources.md',
  credit:
    'USGS SRTM and GMTED2010, NOAA ETOPO1 via AWS Terrarium. Public domain. Resampled and vertically exaggerated. The coast is a modern reference, not a historical shoreline.',
}
const historic = {
  title: 'Map of China · 1900',
  url: 'https://commons.wikimedia.org/wiki/File:Map_of_China_prepared_for_the_China_Inland_Mission_LOC_2006459040.jpg',
  credit:
    'China Inland Mission, Library of Congress 2006459040. Public domain. Generalized routes read from the graticule. Bends, labels and links across sheet gaps are approximate.',
}
const observations = {
  title: 'Three Gorges Dam · USGS Earthshots',
  url: 'https://eros.usgs.gov/earthshots/three-gorges-dam-china',
  credit:
    'Public-domain Landsat 5 and 8, path 125 row 39. Blue channel classification of the same 500 × 300 image crop on 24 Sep 1993 and 15 Sep 2013. Mixed pixels, shadows and different sensors limit comparison.',
}
const rivers = {
  title: 'Natural Earth · river centerlines',
  url: 'https://www.naturalearthdata.com/downloads/10m-physical-vectors/10m-rivers-lake-centerlines/',
  credit:
    'Public domain. 1:10m places and rivers with the 1:110m Yangtze estuary. The Yangtze on the Ming map is a modern reference.',
}
export const evidence = {
  rivers: {
    note: 'Modern rivers and selected tributaries for orientation. Relief and river widths exaggerated.',
    sources: [terrain, rivers],
  },
  canal: {
    note: '15th-century Ming grain corridor via Xuzhou. Links between documented stops are approximate. The enlarged grain boat is illustrative.',
    sources: [
      {
        title: 'History of Ming · vol. 153',
        url: 'https://zh.wikisource.org/zh-hans/明史/卷153',
        credit:
          'Biography of Chen Xuan. Grain works and depots at Huai’an, Xuzhou, Linqing and Tongzhou, early 15th century. Public domain.',
      },
      {
        title: 'The canal through Xuzhou',
        url: 'https://m.fx361.com/news/2021/0311/20966492.html',
        credit:
          '徐派园林史略：明清时期. The earlier route from Qingkou through Xuzhou and Pei to Jining. It predates the Jia River shortcut.',
      },
      {
        title: 'A 1488 passage through Huai’an',
        url: 'https://zx.huaian.gov.cn/col/14066_664815/art/m/17722944/1773386436126WFmBCywC.html',
        credit:
          'Huai’an local history. Choe Bu’s account of the northbound itinerary through Yangzhou and Huai’an.',
      },
      {
        title: 'Ming canal paintings and travel accounts',
        url: 'https://see.org.tw/wp-content/uploads/2023/11/21-kdsh-book-21.pdf#page=42',
        credit:
          'Jian Jinsong and colleagues, PDF p. 42. Choe Bu (1488) and Yan Song (1516) describe the earlier route near Chacheng and Jingshan.',
      },
      rivers,
      historic,
      terrain,
    ],
  },
  avulsion: {
    note: 'Two approximate courses. The northern line shows the later channel in 1900, after years of adjustment.',
    sources: [
      historic,
      {
        title: 'Vulnerability assessment of the Yellow River delta',
        url: 'https://www.agriculture.gov.au/sites/default/files/documents/ssr149-web.pdf#page=23',
        credit:
          'Supervising Scientist Report 149, PDF p. 23. Tongwaxiang and the 1855 shift into the Daqing system. Used for chronology in place of the atlas’s inconsistent 1852 mouth caption.',
      },
      terrain,
    ],
  },
  breach: {
    note: 'One diversion corridor via the Jialu and Ying. The line shows direction, not flood area. Wheat is illustrative.',
    sources: [
      {
        title: 'Yellow River flood, 1938–47',
        url: 'https://disasterhistory.org/yellow-river-flood-1938-47',
        credit:
          'Micah Muscolino. Nationalist breach, ripe wheat, displacement and the 1947 return. Historical account only.',
      },
      {
        title: 'The southern diversion, 1938–47',
        url: 'https://www.geog.com.cn/CN/10.11821/xb195302008',
        credit:
          'Luo Laixing (1953), section I (3). The map follows the Jialu via Zhongmu, Fugou and Xihua to Zhoukou, then the Sha and Ying toward the Huai. The Guo branch is omitted.',
      },
      {
        title: 'Huayuankou · station location',
        url: 'https://irrigate.whu.edu.cn/CN/Y2022/V0/I4/57',
        credit:
          'Table 1. The label uses the reach near the hydrological station, not a surveyed breach site.',
      },
      {
        title: 'The Jialu at Zhoukou',
        url: 'https://www.zhoukou.gov.cn/page_pc/zjzk/zkyx/zkwh/article3ebeec51bb7c4d01af0abe827927a2e6.html',
        credit:
          'Zhoukou municipal history. Tributary connections and later dredging. The 1900 channels stand in for the wartime network.',
      },
      historic,
      terrain,
    ],
  },
  reservoir: {
    note: 'Near the dam, Landsat observed the Yangtze on 24 Sep 1993 and 15 Sep 2013. Filling began in June 2003. Dark jade in 2013 marks water detected on both dates. Dam enlarged.',
    sources: [observations, terrain],
  },
}
