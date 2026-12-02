import type { FeatureCollection } from 'geojson';
import type { FilterSpecification, MapLayerMouseEvent } from 'maplibre-gl';
import { defineView, greatCircleArcSegments } from '../../lib/view-types';

type MineralGroup =
  | 'Lithium'
  | 'Cobalt'
  | 'Nickel'
  | 'Rare Earths'
  | 'Copper & Graphite'
  | 'Multi-Mineral';

interface MineralNode {
  id: string;
  name: string;
  country: string;
  mineral: MineralGroup;
  role: 'Stage 1: Extraction' | 'Stage 2: Refining & Separation' | 'Stage 3: Gigafactory & End-Use';
  stage: 1 | 2 | 3;
  coords: [number, number];
  share: string;
  fact: string;
  confidence: string;
  citation: string;
}

interface SupplyArc {
  from: string;
  to: string;
  mineral: Exclude<MineralGroup, 'Multi-Mineral'>;
  stage: 2 | 3;
  label: string;
  detail: string;
}

const NODES: MineralNode[] = [
  // ================= LITHIUM =================
  {
    id: 'greenbushes',
    name: 'Greenbushes Spodumene Mine',
    country: 'Australia',
    mineral: 'Lithium',
    role: 'Stage 1: Extraction',
    stage: 1,
    coords: [116.058, -33.861],
    share: '~20% of global lithium mined output',
    fact: 'World’s largest & highest-grade hard-rock spodumene lithium mine (Talison / Tianqi / Albemarle / IGO)',
    confidence: 'High (0.98)',
    citation: 'USGS Mineral Commodity Summaries (2025) · IGO/Albemarle Filings',
  },
  {
    id: 'atacama',
    name: 'Salar de Atacama Brine Complex',
    country: 'Chile',
    mineral: 'Lithium',
    role: 'Stage 1: Extraction',
    stage: 1,
    coords: [-68.33, -23.5],
    share: '~22% of global lithium supply',
    fact: 'World’s lowest-cost solar evaporation lithium brine basin operated by SQM & Albemarle',
    confidence: 'High (0.98)',
    citation: 'USGS Mineral Commodity Summaries (2025) · Cochilco Chile',
  },
  {
    id: 'uyuni',
    name: 'Salar de Uyuni Lithium Basin',
    country: 'Bolivia',
    mineral: 'Lithium',
    role: 'Stage 1: Extraction',
    stage: 1,
    coords: [-67.49, -20.13],
    share: '~21M tonnes Li resources (~20% world resources)',
    fact: 'Largest known lithium brine resource on Earth; advancing direct lithium extraction (DLE) pilots',
    confidence: 'High (0.93)',
    citation: 'USGS Mineral Commodity Summaries (2025) · YLB Bolivia',
  },
  {
    id: 'hombre-muerto',
    name: 'Salar del Hombre Muerto',
    country: 'Argentina',
    mineral: 'Lithium',
    role: 'Stage 1: Extraction',
    stage: 1,
    coords: [-67.07, -25.43],
    share: '~5% of global lithium output (rapidly expanding)',
    fact: 'Flagship Argentine Lithium Triangle brine & DLE production hub (Arcadium / Rio Tinto & POSCO)',
    confidence: 'High (0.95)',
    citation: 'USGS (2025) · IEA Global Critical Minerals Outlook (2024)',
  },
  {
    id: 'yichun',
    name: 'Yichun Lepidolite District (Jiangxi)',
    country: 'China',
    mineral: 'Lithium',
    role: 'Stage 1: Extraction',
    stage: 1,
    coords: [114.39, 27.81],
    share: '~10–12% of global mined lithium',
    fact: 'China’s "Lithium Capital of Asia" mining hard-rock lepidolite mica for domestic carbonate supply',
    confidence: 'High (0.94)',
    citation: 'IEA Critical Minerals Outlook (2024) · USGS',
  },
  {
    id: 'thacker-pass',
    name: 'Thacker Pass Lithium Project (Nevada)',
    country: 'United States',
    mineral: 'Lithium',
    role: 'Stage 1: Extraction',
    stage: 1,
    coords: [-118.06, 41.7],
    share: 'Largest known US lithium sedimentary reserve',
    fact: 'McDermitt Caldera claystone deposit backed by GM & US DOE loan to build domestic North American supply',
    confidence: 'High (0.95)',
    citation: 'US DOE Loan Programs Office · Lithium Americas Technical Report',
  },
  {
    id: 'sichuan-li',
    name: 'Tianqi / Sichuan Lithium Refining Hub',
    country: 'China',
    mineral: 'Lithium',
    role: 'Stage 2: Refining & Separation',
    stage: 2,
    coords: [105.59, 30.53],
    share: 'Part of China’s ~65% global lithium refining share',
    fact: 'Converts Australian spodumene concentrate into battery-grade lithium carbonate & hydroxide (Suining/Shehong)',
    confidence: 'High (0.96)',
    citation: 'IEA Global Critical Minerals Outlook (2024) · Tianqi Filings',
  },
  {
    id: 'jiangxi-li',
    name: 'Ganfeng Xinyu Lithium Chemical Complex',
    country: 'China',
    mineral: 'Lithium',
    role: 'Stage 2: Refining & Separation',
    stage: 2,
    coords: [114.93, 27.82],
    share: 'World’s largest integrated lithium compound producer',
    fact: 'Refines spodumene & South American brine intermediates into battery-grade LiOH/Li2CO3 & lithium metal',
    confidence: 'High (0.96)',
    citation: 'Ganfeng Lithium Annual Report · IEA (2024)',
  },
  {
    id: 'kwinana',
    name: 'Kwinana & Kemerton LiOH Refineries',
    country: 'Australia',
    mineral: 'Lithium',
    role: 'Stage 2: Refining & Separation',
    stage: 2,
    coords: [115.77, -32.22],
    share: 'Largest lithium hydroxide refining cluster outside China',
    fact: 'Processes Greenbushes spodumene domestically in Western Australia for allied EV battery makers',
    confidence: 'High (0.96)',
    citation: 'Australian Dept. of Industry · Tianqi/IGO/Albemarle Disclosures',
  },

  // ================= COBALT =================
  {
    id: 'tenke',
    name: 'Tenke Fungurume Mine (Katanga)',
    country: 'DR Congo',
    mineral: 'Cobalt',
    role: 'Stage 1: Extraction',
    stage: 1,
    coords: [26.15, -10.61],
    share: '~20%+ of global mined cobalt (with KFM)',
    fact: 'World’s largest cobalt-producing district in Lualaba/Haut-Katanga (CMOC Group)',
    confidence: 'High (0.97)',
    citation: 'USGS Mineral Commodity Summaries (2025) · Cobalt Institute',
  },
  {
    id: 'mutanda',
    name: 'Mutanda & Kamoto Copper-Cobalt Mines',
    country: 'DR Congo',
    mineral: 'Cobalt',
    role: 'Stage 1: Extraction',
    stage: 1,
    coords: [25.81, -10.79],
    share: '~18–20% of global mined cobalt',
    fact: 'Flagship Katanga Belt cobalt hydroxide & copper operations (Glencore) anchoring DRC’s >70% world share',
    confidence: 'High (0.97)',
    citation: 'Glencore Annual Production Report · USGS (2025)',
  },
  {
    id: 'ambatovy',
    name: 'Ambatovy Nickel-Cobalt Complex',
    country: 'Madagascar',
    mineral: 'Cobalt',
    role: 'Stage 1: Extraction',
    stage: 1,
    coords: [48.3, -18.85],
    share: '~2% of global refined cobalt & class-1 nickel',
    fact: 'Major non-DRC laterite HPAL operation exporting high-purity cobalt & nickel briquettes via Toamasina',
    confidence: 'High (0.94)',
    citation: 'BGS World Mineral Production · Sumitomo Disclosures',
  },
  {
    id: 'zhejiang-co',
    name: 'Huayou & GEM Cobalt Refining Hub',
    country: 'China',
    mineral: 'Cobalt',
    role: 'Stage 2: Refining & Separation',
    stage: 2,
    coords: [120.55, 30.63],
    share: 'Core of China’s ~75% global cobalt refining share',
    fact: 'Processes Congolese cobalt hydroxide into battery-grade cobalt sulfate & NMC cathode precursors (Quzhou/Tongxiang)',
    confidence: 'High (0.96)',
    citation: 'IEA Global Critical Minerals Outlook (2024) · Cobalt Institute',
  },
  {
    id: 'kokkola',
    name: 'Kokkola Cobalt Refinery',
    country: 'Finland',
    mineral: 'Cobalt',
    role: 'Stage 2: Refining & Separation',
    stage: 2,
    coords: [23.13, 63.84],
    share: '~10% of global refined cobalt (#1 outside China)',
    fact: 'Europe’s premier battery-grade cobalt chemical & cathode precursor refinery (Umicore / Jervois)',
    confidence: 'High (0.97)',
    citation: 'Geological Survey of Finland (GTK) · Umicore · IEA (2024)',
  },

  // ================= NICKEL =================
  {
    id: 'morowali',
    name: 'Morowali Industrial Park (IMIP, Sulawesi)',
    country: 'Indonesia',
    mineral: 'Nickel',
    role: 'Stage 1: Extraction',
    stage: 1,
    coords: [122.17, -2.83],
    share: 'Core of Indonesia’s ~55% global mined nickel share',
    fact: 'Colossal integrated laterite mining, NPI & High-Pressure Acid Leach (HPAL) MHP complex led by Tsingshan & Huayou',
    confidence: 'High (0.97)',
    citation: 'USGS (2025) · IEA Critical Minerals Outlook (2024)',
  },
  {
    id: 'weda-bay',
    name: 'Weda Bay Nickel Complex (Halmahera)',
    country: 'Indonesia',
    mineral: 'Nickel',
    role: 'Stage 1: Extraction',
    stage: 1,
    coords: [127.95, 0.48],
    share: 'World’s single largest nickel mining operation',
    fact: 'Produces laterite ore, nickel matte & HPAL battery intermediates (Tsingshan / Eramet / Huayou)',
    confidence: 'High (0.96)',
    citation: 'Eramet Annual Report · USGS (2025)',
  },
  {
    id: 'sudbury',
    name: 'Sudbury Basin Nickel District (Ontario)',
    country: 'Canada',
    mineral: 'Nickel',
    role: 'Stage 1: Extraction',
    stage: 1,
    coords: [-81.0, 46.49],
    share: '~4% of global Class-1 battery nickel',
    fact: '1.85-billion-year-old astrobleme sulfide deposit producing low-carbon IRA-eligible Class-1 nickel (Vale / Glencore)',
    confidence: 'High (0.97)',
    citation: 'Natural Resources Canada · USGS (2025)',
  },
  {
    id: 'norilsk',
    name: 'Norilsk Nickel Polar Division (Siberia)',
    country: 'Russia',
    mineral: 'Nickel',
    role: 'Stage 1: Extraction',
    stage: 1,
    coords: [88.19, 69.35],
    share: '~15% of global Class-1 high-purity nickel',
    fact: 'Arctic sulfide giant supplying high-grade nickel, palladium & copper; increasingly routed eastward post-2022',
    confidence: 'High (0.96)',
    citation: 'USGS (2025) · BGS World Mineral Production',
  },
  {
    id: 'new-caledonia',
    name: 'Goro / Prony Nickel Operations',
    country: 'New Caledonia',
    mineral: 'Nickel',
    role: 'Stage 1: Extraction',
    stage: 1,
    coords: [166.92, -22.28],
    share: '~6% of global mined nickel capacity',
    fact: 'Pacific laterite nickel-cobalt hub supplying Western & Tesla-contracted battery supply chains',
    confidence: 'High (0.92)',
    citation: 'USGS (2025) · Prony Resources / DIMENC',
  },
  {
    id: 'china-nickel-ref',
    name: 'Qinzhou & Ningde Nickel Sulfate Refineries',
    country: 'China',
    mineral: 'Nickel',
    role: 'Stage 2: Refining & Separation',
    stage: 2,
    coords: [108.62, 21.75],
    share: '~65%+ of global battery-grade nickel sulfate',
    fact: 'Converts Indonesian MHP & matte into high-nickel NMC811 cathode precursors (CNGR / Huayou / GEM)',
    confidence: 'High (0.95)',
    citation: 'IEA Global Critical Minerals Outlook (2024)',
  },

  // ================= RARE EARTHS =================
  {
    id: 'bayan-obo',
    name: 'Bayan Obo Rare Earth Mine (Inner Mongolia)',
    country: 'China',
    mineral: 'Rare Earths',
    role: 'Stage 1: Extraction',
    stage: 1,
    coords: [109.96, 41.77],
    share: '~45% of global rare earth mined output',
    fact: 'World’s largest rare earth deposit, supplying neodymium & praseodymium (NdPr) for EV traction & wind turbine magnets',
    confidence: 'High (0.98)',
    citation: 'USGS Mineral Commodity Summaries (2025) · BGS',
  },
  {
    id: 'mountain-pass',
    name: 'Mountain Pass Rare Earth Mine (California)',
    country: 'United States',
    mineral: 'Rare Earths',
    role: 'Stage 1: Extraction',
    stage: 1,
    coords: [-115.53, 35.48],
    share: '~12% of global mined rare earths (#1 Western mine)',
    fact: 'Operated by MP Materials; commissioning on-site NdPr separation & Texas magnet manufacturing to reduce China reliance',
    confidence: 'High (0.97)',
    citation: 'USGS (2025) · MP Materials Form 10-K',
  },
  {
    id: 'mount-weld',
    name: 'Mount Weld Rare Earth Mine',
    country: 'Australia',
    mineral: 'Rare Earths',
    role: 'Stage 1: Extraction',
    stage: 1,
    coords: [122.55, -28.86],
    share: '~5% of global rare earth output',
    fact: 'One of the world’s highest-grade rare earth deposits (Lynas Rare Earths), feeding non-Chinese magnet separation',
    confidence: 'High (0.97)',
    citation: 'Lynas Rare Earths Annual Report · USGS (2025)',
  },
  {
    id: 'baotou-ree',
    name: 'Baotou Rare Earth Separation Hub',
    country: 'China',
    mineral: 'Rare Earths',
    role: 'Stage 2: Refining & Separation',
    stage: 2,
    coords: [109.84, 40.66],
    share: 'Center of China’s ~90% rare earth refining share',
    fact: 'Processes Bayan Obo & imported concentrates into separated NdPr oxides and sintered NdFeB permanent magnets',
    confidence: 'High (0.97)',
    citation: 'IEA Critical Minerals Outlook (2024) · USGS',
  },
  {
    id: 'ganzhou-ree',
    name: 'Ganzhou Heavy Rare Earth Cluster (Jiangxi)',
    country: 'China',
    mineral: 'Rare Earths',
    role: 'Stage 2: Refining & Separation',
    stage: 2,
    coords: [114.93, 25.83],
    share: '>85% of global heavy rare earth separation (Dy/Tb)',
    fact: 'Separates dysprosium & terbium from ionic clay ores—indispensable for high-temperature EV motor magnets',
    confidence: 'High (0.96)',
    citation: 'IEA Critical Minerals Outlook (2024) · BGS',
  },
  {
    id: 'kuantan-lynas',
    name: 'Lynas Advanced Materials Plant (Kuantan)',
    country: 'Malaysia',
    mineral: 'Rare Earths',
    role: 'Stage 2: Refining & Separation',
    stage: 2,
    coords: [103.38, 3.97],
    share: '~10% of global NdPr oxide (#1 outside China)',
    fact: 'World’s largest rare earth separation refinery outside China, processing Mount Weld concentrate for Japan, US & EU',
    confidence: 'High (0.97)',
    citation: 'Lynas Rare Earths · IEA Critical Minerals Outlook (2024)',
  },

  // ================= COPPER & GRAPHITE =================
  {
    id: 'escondida',
    name: 'Escondida Copper Mine (Atacama)',
    country: 'Chile',
    mineral: 'Copper & Graphite',
    role: 'Stage 1: Extraction',
    stage: 1,
    coords: [-69.07, -24.27],
    share: '~5% of global mined copper (#1 mine on Earth)',
    fact: 'Produces >1.1M tonnes/yr of copper—the essential conductor for EV windings, battery foils, grids & wind farms (BHP/Rio Tinto)',
    confidence: 'High (0.98)',
    citation: 'USGS (2025) · BHP Operational Review · ICSG',
  },
  {
    id: 'grasberg',
    name: 'Grasberg Copper-Gold District (Papua)',
    country: 'Indonesia',
    mineral: 'Copper & Graphite',
    role: 'Stage 1: Extraction',
    stage: 1,
    coords: [137.12, -4.05],
    share: '~3.5% of global mined copper (#2 mine on Earth)',
    fact: 'High-altitude underground block-cave mine (Freeport-McMoRan / MIND ID) expanding domestic Gresik smelting',
    confidence: 'High (0.97)',
    citation: 'USGS (2025) · Freeport-McMoRan Form 10-K',
  },
  {
    id: 'balama',
    name: 'Balama Natural Graphite Mine',
    country: 'Mozambique',
    mineral: 'Copper & Graphite',
    role: 'Stage 1: Extraction',
    stage: 1,
    coords: [38.57, -13.34],
    share: 'Largest natural flake graphite operation outside China',
    fact: 'Syrah Resources mine supplying battery anode feedstock to US (Vidalia, LA) & Asian spherical graphite processors',
    confidence: 'High (0.95)',
    citation: 'USGS (2025) · Syrah Resources Disclosures',
  },
  {
    id: 'guixi-cu',
    name: 'Guixi & Tongling Copper Smelters',
    country: 'China',
    mineral: 'Copper & Graphite',
    role: 'Stage 2: Refining & Separation',
    stage: 2,
    coords: [117.21, 28.29],
    share: 'Anchor of China’s ~45% global refined copper share',
    fact: 'Mega-smelter & electrolytic copper cathode complex producing EV battery current-collector foil & grid cable',
    confidence: 'High (0.96)',
    citation: 'ICSG · IEA Global Critical Minerals Outlook (2024)',
  },
  {
    id: 'huelva-cu',
    name: 'Atlantic Copper Smelter & Refinery (Huelva)',
    country: 'Spain',
    mineral: 'Copper & Graphite',
    role: 'Stage 2: Refining & Separation',
    stage: 2,
    coords: [-6.95, 37.25],
    share: 'One of Europe’s largest copper refineries (~300kt/yr)',
    fact: 'Refines South American copper concentrates into high-purity cathodes & rod for European electrification & EV grids',
    confidence: 'High (0.95)',
    citation: 'Freeport-McMoRan · European Copper Institute',
  },
  {
    id: 'jixi-graphite',
    name: 'Heilongjiang & BTR Anode Graphite Hub',
    country: 'China',
    mineral: 'Copper & Graphite',
    role: 'Stage 2: Refining & Separation',
    stage: 2,
    coords: [130.97, 45.3],
    share: 'Core of China’s >90% battery anode graphite share',
    fact: 'Purifies flake graphite into coated spherical graphite (CSPG) for >90% of global lithium-ion battery anodes',
    confidence: 'High (0.96)',
    citation: 'IEA Global Critical Minerals Outlook (2024) · USGS',
  },

  // ================= STAGE 3: GIGAFACTORIES & END-USE =================
  {
    id: 'catl-ningde',
    name: 'CATL Ningde Flagship Gigafactory',
    country: 'China',
    mineral: 'Multi-Mineral',
    role: 'Stage 3: Gigafactory & End-Use',
    stage: 3,
    coords: [119.55, 26.67],
    share: '~37% global EV battery market share (CATL total)',
    fact: 'World’s largest EV & grid-storage battery manufacturer producing LFP and high-nickel NMC cells at massive scale',
    confidence: 'High (0.98)',
    citation: 'SNE Research (2024) · CATL Annual Report',
  },
  {
    id: 'byd-xian',
    name: 'BYD Xi’an & Shenzhen Battery/EV Complex',
    country: 'China',
    mineral: 'Multi-Mineral',
    role: 'Stage 3: Gigafactory & End-Use',
    stage: 3,
    coords: [108.94, 34.26],
    share: '~16% global EV battery share · #1 global NEV maker',
    fact: 'Vertically integrated Blade LFP battery, rare-earth EV traction motor & passenger EV assembly mega-campus',
    confidence: 'High (0.97)',
    citation: 'SNE Research (2024) · BYD Annual Report',
  },
  {
    id: 'lg-wroclaw',
    name: 'LG Energy Solution Wrocław Gigafactory',
    country: 'Poland',
    mineral: 'Multi-Mineral',
    role: 'Stage 3: Gigafactory & End-Use',
    stage: 3,
    coords: [16.92, 51.02],
    share: '~86 GWh/yr (#1 operating gigafactory in Europe)',
    fact: 'Europe’s largest lithium-ion battery campus supplying VW, Ford, Renault & Stellantis across the EU',
    confidence: 'High (0.97)',
    citation: 'LG Energy Solution Disclosures · Benchmark Mineral Intelligence',
  },
  {
    id: 'tesla-nevada',
    name: 'Tesla Gigafactory Nevada (Sparks)',
    country: 'United States',
    mineral: 'Multi-Mineral',
    role: 'Stage 3: Gigafactory & End-Use',
    stage: 3,
    coords: [-119.44, 39.54],
    share: '>38 GWh/yr (expanding 100 GWh 4680 + Semi)',
    fact: 'North America’s pioneer gigafactory (Tesla/Panasonic) producing cells, battery packs & EV drive units',
    confidence: 'High (0.98)',
    citation: 'Tesla Impact Report · US DOE',
  },
  {
    id: 'tesla-berlin',
    name: 'Tesla Gigafactory Berlin-Brandenburg',
    country: 'Germany',
    mineral: 'Multi-Mineral',
    role: 'Stage 3: Gigafactory & End-Use',
    stage: 3,
    coords: [13.8, 52.4],
    share: 'Flagship European EV & cell assembly campus',
    fact: 'Major European EV manufacturing hub consuming refined lithium, nickel, copper & permanent-magnet drive motors',
    confidence: 'High (0.96)',
    citation: 'Tesla Form 10-K · Brandenburg Industry Reports',
  },
  {
    id: 'panasonic-kansas',
    name: 'Panasonic De Soto Gigafactory (Kansas)',
    country: 'United States',
    mineral: 'Multi-Mineral',
    role: 'Stage 3: Gigafactory & End-Use',
    stage: 3,
    coords: [-94.97, 38.97],
    share: '~30+ GWh/yr IRA-aligned US battery hub',
    fact: '$4B Midwest 2170 cell plant sourcing allied lithium, Canadian nickel & Mozambique/US anode graphite',
    confidence: 'High (0.95)',
    citation: 'Panasonic Energy Disclosures · US DOE',
  },
  {
    id: 'hungary-battery-belt',
    name: 'SK On Komárom & Samsung SDI Göd Hub',
    country: 'Hungary',
    mineral: 'Multi-Mineral',
    role: 'Stage 3: Gigafactory & End-Use',
    stage: 3,
    coords: [18.75, 47.72],
    share: 'Central Europe’s >70 GWh battery manufacturing belt',
    fact: 'Cluster of Korean (SK On, Samsung SDI) & Chinese (CATL Debrecen) gigafactories feeding German automakers',
    confidence: 'High (0.96)',
    citation: 'Benchmark Mineral Intelligence · HIPA Hungary',
  },
  {
    id: 'nordic-battery-hub',
    name: 'Skellefteå & Nordic Clean-Grid Battery Hub',
    country: 'Sweden',
    mineral: 'Multi-Mineral',
    role: 'Stage 3: Gigafactory & End-Use',
    stage: 3,
    coords: [21.05, 64.75],
    share: 'Europe’s flagship hydro-powered low-carbon cell region',
    fact: 'Northern European battery ecosystem (Skellefteå / Arendal) pairing cheap hydro power with Kokkola cobalt & Nordic recycling',
    confidence: 'High (0.92)',
    citation: 'European Battery Alliance · IEA (2024)',
  },
];

const ARCS: SupplyArc[] = [
  // Lithium flows
  { from: 'greenbushes', to: 'sichuan-li', mineral: 'Lithium', stage: 2, label: 'Spodumene Concentrate → Sichuan', detail: 'Bulk hard-rock spodumene exported from Bunbury/Fremantle to Chinese chemical converters' },
  { from: 'greenbushes', to: 'jiangxi-li', mineral: 'Lithium', stage: 2, label: 'Spodumene → Ganfeng Xinyu', detail: 'Australian spodumene concentrate feeding Jiangxi lithium hydroxide & carbonate lines' },
  { from: 'greenbushes', to: 'kwinana', mineral: 'Lithium', stage: 2, label: 'Domestic Western Australia Refining', detail: 'Short overland rail haul to Kwinana & Kemerton battery-grade LiOH plants' },
  { from: 'atacama', to: 'jiangxi-li', mineral: 'Lithium', stage: 2, label: 'Chilean Lithium Carbonate → China', detail: 'Trans-Pacific lithium carbonate exports from Antofagasta to East Asian cathode makers' },
  { from: 'atacama', to: 'lg-wroclaw', mineral: 'Lithium', stage: 3, label: 'Andean Lithium → European Cells', detail: 'SQM/Albemarle battery-grade carbonate supplying European cathode & gigafactory chains' },
  { from: 'hombre-muerto', to: 'panasonic-kansas', mineral: 'Lithium', stage: 3, label: 'Argentine Brine → US Gigafactories', detail: 'IRA-eligible Argentine lithium supply heading into North American EV cell lines' },
  { from: 'uyuni', to: 'jiangxi-li', mineral: 'Lithium', stage: 2, label: 'Bolivian DLE Partnership → China', detail: 'Emerging DLE carbonate cooperation linking Salar de Uyuni to Asian battery refiners' },
  { from: 'yichun', to: 'catl-ningde', mineral: 'Lithium', stage: 3, label: 'Domestic Lepidolite → CATL Ningde', detail: 'Domestic Jiangxi carbonate feeding CATL LFP battery production' },
  { from: 'thacker-pass', to: 'tesla-nevada', mineral: 'Lithium', stage: 3, label: 'Nevada Domestic Lithium Loop', detail: 'Future domestic Nevada claystone carbonate targeting US Midwest & Nevada cell plants' },
  { from: 'sichuan-li', to: 'catl-ningde', mineral: 'Lithium', stage: 3, label: 'Battery-Grade LiOH/Li2CO3 → CATL', detail: 'Refined lithium chemicals feeding Ningde cathode & cell manufacturing' },
  { from: 'jiangxi-li', to: 'byd-xian', mineral: 'Lithium', stage: 3, label: 'Refined Lithium → BYD Blade Cells', detail: 'Lithium carbonate feedstock for BYD LFP Blade battery production' },
  { from: 'kwinana', to: 'tesla-berlin', mineral: 'Lithium', stage: 3, label: 'Allied Australian LiOH → Europe', detail: 'Non-Chinese refined lithium hydroxide exported to European EV supply chains' },
  { from: 'kwinana', to: 'panasonic-kansas', mineral: 'Lithium', stage: 3, label: 'Australian LiOH → US IRA Supply', detail: 'FTA-compliant Australian lithium hydroxide shipped to North American gigafactories' },

  // Cobalt flows
  { from: 'tenke', to: 'zhejiang-co', mineral: 'Cobalt', stage: 2, label: 'Katanga Cobalt Hydroxide → China', detail: 'Overland via Dar es Salaam/Durban then ocean freight to Zhejiang/Hubei refiners' },
  { from: 'mutanda', to: 'zhejiang-co', mineral: 'Cobalt', stage: 2, label: 'DRC Cobalt Intermediate → China', detail: 'Congolese cobalt hydroxide powering >70% of global battery cobalt refining' },
  { from: 'mutanda', to: 'kokkola', mineral: 'Cobalt', stage: 2, label: 'Katanga Cobalt → Kokkola (Finland)', detail: 'Responsible-sourced cobalt hydroxide shipped to Europe’s flagship refinery' },
  { from: 'ambatovy', to: 'kokkola', mineral: 'Cobalt', stage: 2, label: 'Madagascar Cobalt → European Refining', detail: 'Non-DRC cobalt briquettes diversifying European cathode precursor inputs' },
  { from: 'zhejiang-co', to: 'catl-ningde', mineral: 'Cobalt', stage: 3, label: 'Cobalt Sulfate & NMC Precursor → CATL', detail: 'High-purity cobalt chemicals entering NMC ternary cathode lines' },
  { from: 'zhejiang-co', to: 'hungary-battery-belt', mineral: 'Cobalt', stage: 3, label: 'Cathode Precursors → Hungary Belt', detail: 'Refined cobalt/NMC precursors shipped to SK On & Samsung SDI plants in Hungary' },
  { from: 'kokkola', to: 'lg-wroclaw', mineral: 'Cobalt', stage: 3, label: 'Finnish Cobalt Sulfate → Poland', detail: 'Baltic-corridor refined cobalt precursors supplying LG Energy Solution Wrocław' },
  { from: 'kokkola', to: 'nordic-battery-hub', mineral: 'Cobalt', stage: 3, label: 'Bothnian Bay Cobalt Supply', detail: 'Short Gulf of Bothnia crossing connecting Kokkola refining to Skellefteå' },

  // Nickel flows
  { from: 'morowali', to: 'china-nickel-ref', mineral: 'Nickel', stage: 2, label: 'Sulawesi HPAL MHP → China', detail: 'Mixed Hydroxide Precipitate (MHP) shipped from IMIP to Guangxi/Fujian battery refiners' },
  { from: 'weda-bay', to: 'china-nickel-ref', mineral: 'Nickel', stage: 2, label: 'Halmahera Matte/MHP → China', detail: 'High-volume Indonesian laterite battery intermediates feeding Chinese NiSO4 plants' },
  { from: 'norilsk', to: 'china-nickel-ref', mineral: 'Nickel', stage: 2, label: 'Arctic Class-1 Nickel → East Asia', detail: 'Russian high-purity nickel redirected predominantly to Asian battery & stainless consumers' },
  { from: 'new-caledonia', to: 'tesla-nevada', mineral: 'Nickel', stage: 3, label: 'Pacific Nickel-Cobalt → Tesla', detail: 'Long-term Prony/Goro battery nickel offtake diversifying away from single-country dominance' },
  { from: 'sudbury', to: 'tesla-nevada', mineral: 'Nickel', stage: 3, label: 'Canadian Low-Carbon Nickel → Nevada', detail: 'North American Class-1 sulfide nickel meeting US IRA critical mineral rules' },
  { from: 'sudbury', to: 'panasonic-kansas', mineral: 'Nickel', stage: 3, label: 'Ontario Class-1 Nickel → Kansas', detail: 'Rail-linked low-carbon nickel supply for US Midwest EV battery manufacturing' },
  { from: 'china-nickel-ref', to: 'catl-ningde', mineral: 'Nickel', stage: 3, label: 'Battery Nickel Sulfate → CATL', detail: 'High-nickel NMC811 cathode precursors for long-range EV batteries' },
  { from: 'china-nickel-ref', to: 'lg-wroclaw', mineral: 'Nickel', stage: 3, label: 'High-Nickel Precursors → Europe', detail: 'Chinese-refined nickel sulfate & pCAM exported to European cell manufacturers' },
  { from: 'china-nickel-ref', to: 'hungary-battery-belt', mineral: 'Nickel', stage: 3, label: 'Nickel Cathode Feedstock → Hungary', detail: 'Battery-grade NiSO4 & precursors feeding Central Europe’s EV gigafactory cluster' },

  // Rare Earths flows
  { from: 'bayan-obo', to: 'baotou-ree', mineral: 'Rare Earths', stage: 2, label: 'Light REE Ore → Baotou Separation', detail: 'Rail-fed rare earth bastnäsite concentrates separated into NdPr oxides' },
  { from: 'mountain-pass', to: 'baotou-ree', mineral: 'Rare Earths', stage: 2, label: 'US Concentrate → China (Transitioning)', detail: 'Historically shipped to China for separation while MP Materials scales US refining' },
  { from: 'mount-weld', to: 'kuantan-lynas', mineral: 'Rare Earths', stage: 2, label: 'Australian REE Concentrate → Malaysia', detail: 'High-grade Mount Weld rare earth concentrate shipped to Lynas Kuantan plant' },
  { from: 'baotou-ree', to: 'byd-xian', mineral: 'Rare Earths', stage: 3, label: 'NdFeB EV Traction Magnets → BYD', detail: 'Sintered neodymium permanent magnets powering BYD EV traction motors' },
  { from: 'ganzhou-ree', to: 'tesla-berlin', mineral: 'Rare Earths', stage: 3, label: 'Heavy REE (Dy/Tb) Magnets → Europe', detail: 'Heat-resistant Dy/Tb-doped traction motor magnets exported to European EV assembly' },
  { from: 'kuantan-lynas', to: 'tesla-nevada', mineral: 'Rare Earths', stage: 3, label: 'Non-China NdPr Oxides → US/Japan', detail: 'Allied rare earth oxides processed via Japanese/US magnet makers into North American EV motors' },

  // Copper & Graphite flows
  { from: 'escondida', to: 'guixi-cu', mineral: 'Copper & Graphite', stage: 2, label: 'Chilean Copper Concentrate → China', detail: 'Trans-Pacific bulk copper concentrate supplying China’s massive electrolytic smelters' },
  { from: 'escondida', to: 'huelva-cu', mineral: 'Copper & Graphite', stage: 2, label: 'Andean Copper → Huelva (Spain)', detail: 'South American copper concentrates feeding European cathode & grid wire production' },
  { from: 'grasberg', to: 'guixi-cu', mineral: 'Copper & Graphite', stage: 2, label: 'Papua Copper Concentrate → East Asia', detail: 'High-grade copper concentrate feeding Asian smelters & battery foil mills' },
  { from: 'balama', to: 'jixi-graphite', mineral: 'Copper & Graphite', stage: 2, label: 'Mozambique Flake Graphite → Anode Refining', detail: 'Natural flake graphite shipped for spheronization & coating into battery anodes' },
  { from: 'balama', to: 'tesla-nevada', mineral: 'Copper & Graphite', stage: 3, label: 'Balama → US Vidalia Anode → Tesla', detail: 'Direct ex-China natural graphite anode chain (Syrah Vidalia, LA) into US gigafactories' },
  { from: 'guixi-cu', to: 'catl-ningde', mineral: 'Copper & Graphite', stage: 3, label: 'Electrolytic Copper Foil → CATL', detail: 'Ultra-thin 4.5–6 µm copper anode current-collector foil for lithium-ion cells' },
  { from: 'jixi-graphite', to: 'byd-xian', mineral: 'Copper & Graphite', stage: 3, label: 'Spherical Anode Graphite → BYD', detail: 'Coated spherical graphite anodes forming ~25–30% of every lithium-ion cell by weight' },
  { from: 'jixi-graphite', to: 'lg-wroclaw', mineral: 'Copper & Graphite', stage: 3, label: 'Processed Anode Graphite → EU Cells', detail: 'Chinese-purified anode active material exported to European gigafactories' },
  { from: 'huelva-cu', to: 'tesla-berlin', mineral: 'Copper & Graphite', stage: 3, label: 'European Refined Copper → EV & Grid', detail: 'High-conductivity copper cathode supplying German EV wiring harnesses & chargers' },
  { from: 'huelva-cu', to: 'nordic-battery-hub', mineral: 'Copper & Graphite', stage: 3, label: 'European Copper → Nordic Cells', detail: 'Refined European copper supporting Nordic battery & clean-grid buildout' },
];

const NODES_SRC = 'crit-minerals-nodes-src';
const ARCS_SRC = 'crit-minerals-arcs-src';
const ARC_GLOW = 'crit-minerals-arcs-glow';
const ARC_LINE = 'crit-minerals-arcs-line';
const NODE_HALO = 'crit-minerals-nodes-halo';
const NODE_DOT = 'crit-minerals-nodes-dot';
const NODE_LBL = 'crit-minerals-nodes-lbl';

function buildArcFilter(mineral: string, maxStage: number): FilterSpecification {
  const stageCond: FilterSpecification = ['<=', ['get', 'stage'], maxStage];
  if (mineral === 'all') return stageCond;
  return ['all', stageCond, ['==', ['get', 'mineral'], mineral]];
}

function buildNodeFilter(mineral: string, maxStage: number): FilterSpecification {
  const stageCond: FilterSpecification = ['<=', ['get', 'stage'], maxStage];
  if (mineral === 'all') return stageCond;
  return ['all', stageCond, ['in', `|${mineral}|`, ['get', 'mineralTags']]];
}

export default defineView({
  id: 'critical-minerals',
  category: 'agent',
  order: 27,
  title: 'Critical Minerals & Energy Transition Supply Chain',
  shortTitle: 'Critical Minerals',
  badge: 'Agent Built',
  subtitle:
    'From Andean brines, Katanga cobalt & Sulawesi nickel to Chinese refining bottlenecks and global EV gigafactories — 40 cited facilities & 46 schematic great-circle supply links.',
  tags: ['agent', 'minerals', 'batteries', 'lithium', 'cobalt', 'nickel', 'rare-earths', 'supply-chain'],
  source: {
    label: 'USGS Mineral Commodity Summaries (2025) · IEA Critical Minerals Outlook (2024) · BGS',
    url: 'https://www.iea.org/reports/global-critical-minerals-outlook-2024',
  },
  stage: {
    basemap: 'dark-minimal',
    projection: 'globe',
    terrain: false,
    camera: { center: [82, 16], zoom: 1.9, pitch: 14 },
  },
  controls: [
    {
      id: 'mineral',
      type: 'select',
      label: 'Critical Mineral',
      defaultValue: 'all',
      options: [
        { value: 'all', label: 'All 5 Minerals' },
        { value: 'Lithium', label: 'Lithium' },
        { value: 'Cobalt', label: 'Cobalt' },
        { value: 'Nickel', label: 'Nickel' },
        { value: 'Rare Earths', label: 'Rare Earths' },
        { value: 'Copper & Graphite', label: 'Copper & Graphite' },
      ],
    },
    {
      id: 'maxStage',
      type: 'range',
      label: 'Supply Chain Stage',
      min: 1,
      max: 3,
      step: 1,
      defaultValue: 3,
      format: (v) =>
        v === 1
          ? 'Stage 1: Extraction'
          : v === 2
            ? 'Stage 1–2: Refining'
            : 'Full Mine-to-Gigafactory',
    },
    {
      id: 'showLabels',
      type: 'toggle',
      label: 'Facility Labels',
      defaultValue: true,
    },
  ],
  legend: {
    title: 'Mineral & Chain Role',
    stops: [
      { color: '#22d3ee', label: 'Lithium (Brine, Spodumene & LiOH)' },
      { color: '#3b82f6', label: 'Cobalt (Katanga & Refining)' },
      { color: '#10b981', label: 'Nickel (Sulawesi HPAL & Class-1)' },
      { color: '#e879f9', label: 'Rare Earths (NdPr & Dy/Tb Magnets)' },
      { color: '#f97316', label: 'Copper & Battery Anode Graphite' },
      { color: '#facc15', label: 'Stage 3 Battery Gigafactories' },
    ],
  },
  bookmarks: [
    {
      label: 'Lithium Triangle (Andes)',
      description: 'Atacama, Uyuni, Hombre Muerto & Escondida copper in the high Andes',
      camera: { center: [-68.0, -23.0], zoom: 5.1, pitch: 22 },
    },
    {
      label: 'DRC Katanga Cobalt Belt',
      description: 'Tenke Fungurume & Mutanda producing >70% of the world’s cobalt',
      camera: { center: [26.2, -10.8], zoom: 6.2, pitch: 22 },
    },
    {
      label: 'Indonesia Nickel & China Refining',
      description: 'Sulawesi/Halmahera HPAL mines feeding China’s dominant refining & CATL',
      camera: { center: [116.0, 16.0], zoom: 3.1, pitch: 16 },
    },
    {
      label: 'European Gigafactory Corridor',
      description: 'Kokkola cobalt, Skellefteå, Berlin, Wrocław & Hungary battery belt',
      camera: { center: [16.5, 53.5], zoom: 4.1, pitch: 18 },
    },
    {
      label: 'Global Battery Supply Web',
      description: 'Full mine-to-refinery-to-gigafactory flows across the 3D globe',
      camera: { center: [65.0, 18.0], zoom: 1.85, pitch: 12 },
    },
  ],
  mount(map, controls, onSelect, onStatus) {
    const byId = Object.fromEntries(NODES.map((n) => [n.id, n]));

    // Build pipe-delimited mineral membership tags so filtering by any mineral
    // keeps its mines, refineries AND connected Stage 3 gigafactories.
    const nodeMinerals = new Map<string, Set<string>>();
    for (const n of NODES) {
      const set = new Set<string>();
      if (n.mineral !== 'Multi-Mineral') set.add(n.mineral);
      nodeMinerals.set(n.id, set);
    }
    for (const a of ARCS) {
      nodeMinerals.get(a.from)?.add(a.mineral);
      nodeMinerals.get(a.to)?.add(a.mineral);
    }

    const nodesGeoJson: FeatureCollection = {
      type: 'FeatureCollection',
      features: NODES.map((n) => ({
        type: 'Feature',
        geometry: { type: 'Point', coordinates: n.coords },
        properties: {
          ...n,
          mineralTags: `|${Array.from(nodeMinerals.get(n.id) ?? []).join('|')}|`,
        },
      })),
    };

    const arcsGeoJson: FeatureCollection = {
      type: 'FeatureCollection',
      features: ARCS.map((a) => ({
        type: 'Feature',
        geometry: {
          type: 'MultiLineString',
          coordinates: greatCircleArcSegments(byId[a.from].coords, byId[a.to].coords, 64),
        },
        properties: {
          label: a.label,
          detail: a.detail,
          mineral: a.mineral,
          stage: a.stage,
          fromName: byId[a.from].name,
          toName: byId[a.to].name,
        },
      })),
    };

    map.addSource(NODES_SRC, { type: 'geojson', data: nodesGeoJson });
    map.addSource(ARCS_SRC, { type: 'geojson', data: arcsGeoJson });

    const mineral = String(controls.mineral ?? 'all');
    const maxStage = Number(controls.maxStage ?? 3);
    const showLabels = Boolean(controls.showLabels ?? true);

    const mineralColorExpr = [
      'match',
      ['get', 'mineral'],
      'Lithium', '#22d3ee',
      'Cobalt', '#3b82f6',
      'Nickel', '#10b981',
      'Rare Earths', '#e879f9',
      'Copper & Graphite', '#f97316',
      '#facc15',
    ] as const;

    map.addLayer({
      id: ARC_GLOW,
      type: 'line',
      source: ARCS_SRC,
      filter: buildArcFilter(mineral, maxStage),
      paint: {
        'line-color': mineralColorExpr as unknown as string,
        'line-width': 6.5,
        'line-opacity': 0.2,
        'line-blur': 4.5,
      },
    });

    map.addLayer({
      id: ARC_LINE,
      type: 'line',
      source: ARCS_SRC,
      filter: buildArcFilter(mineral, maxStage),
      paint: {
        'line-color': mineralColorExpr as unknown as string,
        'line-width': ['interpolate', ['linear'], ['zoom'], 1, 1.5, 8, 2.8],
        'line-opacity': 0.85,
      },
    });

    map.addLayer({
      id: NODE_HALO,
      type: 'circle',
      source: NODES_SRC,
      filter: buildNodeFilter(mineral, maxStage),
      paint: {
        'circle-radius': [
          'match',
          ['get', 'stage'],
          3, 13,
          2, 11,
          9.5,
        ],
        'circle-color': mineralColorExpr as unknown as string,
        'circle-opacity': 0.18,
        'circle-blur': 0.6,
      },
    });

    map.addLayer({
      id: NODE_DOT,
      type: 'circle',
      source: NODES_SRC,
      filter: buildNodeFilter(mineral, maxStage),
      paint: {
        'circle-radius': [
          'interpolate',
          ['linear'],
          ['zoom'],
          1, ['match', ['get', 'stage'], 3, 7, 2, 6, 5.2],
          8, ['match', ['get', 'stage'], 3, 10, 2, 8.5, 7.5],
        ],
        'circle-color': mineralColorExpr as unknown as string,
        'circle-stroke-color': [
          'match',
          ['get', 'stage'],
          3, '#fef08a',
          2, '#ffffff',
          '#0f172a',
        ],
        'circle-stroke-width': [
          'match',
          ['get', 'stage'],
          1, 1.3,
          2.0,
        ],
      },
    });

    map.addLayer({
      id: NODE_LBL,
      type: 'symbol',
      source: NODES_SRC,
      filter: buildNodeFilter(mineral, maxStage),
      layout: {
        visibility: showLabels ? 'visible' : 'none',
        'text-field': ['get', 'name'],
        'text-size': 10.5,
        'text-offset': [0, 1.35],
        'text-anchor': 'top',
        'text-optional': true,
      },
      paint: {
        'text-color': '#f1f5f9',
        'text-halo-color': '#090d16',
        'text-halo-width': 1.5,
      },
    });

    onStatus(`${NODES.length} cited facilities · ${ARCS.length} schematic great-circle supply links`);

    const onClickNode = (e: MapLayerMouseEvent) => {
      const p = e.features?.[0]?.properties;
      if (!p) return;
      onSelect({
        title: String(p.name),
        subtitle: `${p.country} · ${p.role}`,
        properties: {
          Mineral: String(p.mineral),
          'Global Share': String(p.share),
          Significance: String(p.fact),
          'Agent Confidence': String(p.confidence),
        },
        citation: `Source: ${p.citation}`,
      });
    };

    const onClickArc = (e: MapLayerMouseEvent) => {
      const p = e.features?.[0]?.properties;
      if (!p) return;
      onSelect({
        title: String(p.label),
        subtitle: `${p.mineral} Schematic Supply Link (Stage ${p.stage})`,
        properties: {
          Origin: String(p.fromName),
          Destination: String(p.toName),
          Flow: String(p.detail),
          Geometry: 'Great-circle illustration between named facilities — not a confirmed shipment route',
        },
        citation:
          'Facility-to-facility arcs are schematic. Context from IEA Global Critical Minerals Outlook (2024) · USGS (2025).',
      });
    };

    const onEnter = () => {
      map.getCanvas().style.cursor = 'pointer';
    };
    const onLeave = () => {
      map.getCanvas().style.cursor = '';
    };

    map.on('click', NODE_DOT, onClickNode);
    map.on('click', ARC_LINE, onClickArc);
    map.on('mouseenter', NODE_DOT, onEnter);
    map.on('mouseleave', NODE_DOT, onLeave);
    map.on('mouseenter', ARC_LINE, onEnter);
    map.on('mouseleave', ARC_LINE, onLeave);

    return {
      update(next) {
        const min = String(next.mineral ?? 'all');
        const st = Number(next.maxStage ?? 3);
        const lbl = Boolean(next.showLabels ?? true);

        const arcF = buildArcFilter(min, st);
        const nodeF = buildNodeFilter(min, st);

        for (const id of [ARC_GLOW, ARC_LINE]) {
          if (map.getLayer(id)) map.setFilter(id, arcF);
        }
        for (const id of [NODE_HALO, NODE_DOT, NODE_LBL]) {
          if (map.getLayer(id)) map.setFilter(id, nodeF);
        }
        if (map.getLayer(NODE_LBL)) {
          map.setLayoutProperty(NODE_LBL, 'visibility', lbl ? 'visible' : 'none');
        }
      },
      cleanup() {
        map.off('click', NODE_DOT, onClickNode);
        map.off('click', ARC_LINE, onClickArc);
        map.off('mouseenter', NODE_DOT, onEnter);
        map.off('mouseleave', NODE_DOT, onLeave);
        map.off('mouseenter', ARC_LINE, onEnter);
        map.off('mouseleave', ARC_LINE, onLeave);
        map.getCanvas().style.cursor = '';
        for (const id of [NODE_LBL, NODE_DOT, NODE_HALO, ARC_LINE, ARC_GLOW]) {
          if (map.getLayer(id)) map.removeLayer(id);
        }
        if (map.getSource(NODES_SRC)) map.removeSource(NODES_SRC);
        if (map.getSource(ARCS_SRC)) map.removeSource(ARCS_SRC);
      },
    };
  },
});
