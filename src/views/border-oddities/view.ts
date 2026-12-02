import type { Feature, FeatureCollection, Point } from 'geojson';
import * as maplibregl from 'maplibre-gl';
import type { FilterSpecification, MapLayerMouseEvent } from 'maplibre-gl';
import { defineView, type SelectedFeature } from '../../lib/view-types';

type OddityKind = 'enclave' | 'unclaimed' | 'condominium' | 'corridor' | 'dateline';

interface BorderOddity {
  id: string;
  name: string;
  shortLabel: string;
  kind: OddityKind;
  countries: string;
  coords: [number, number];
  summary: string;
  history: string;
  zoom: number;
  url?: string;
}

const KIND_META: Record<OddityKind, { label: string; color: string }> = {
  enclave: { label: 'Enclave & Exclave', color: '#f59e0b' },
  unclaimed: { label: 'Unclaimed & Disputed', color: '#f43f5e' },
  condominium: { label: 'Condominium & Shared', color: '#a855f7' },
  corridor: { label: 'Panhandle & Corridor', color: '#22c55e' },
  dateline: { label: 'Date & Time Anomaly', color: '#38bdf8' },
};

const BORDER_ODDITIES: BorderOddity[] = [
  {
    id: 'baarle',
    name: 'Baarle-Nassau / Baarle-Hertog',
    shortLabel: 'Baarle-Nassau',
    kind: 'enclave',
    countries: 'Belgium & Netherlands',
    coords: [4.9295, 51.4436],
    zoom: 14,
    summary:
      '22 Belgian exclaves tangled inside the Netherlands—plus 7 Dutch counter-exclaves nested inside the Belgian pieces.',
    history:
      'A medieval patchwork of feudal land deals between the Dukes of Brabant and the Lords of Breda was never consolidated. White border crosses run through cafés and homes; your nationality depends on which country your front door opens into.',
    url: 'https://en.wikipedia.org/wiki/Baarle-Hertog',
  },
  {
    id: 'bir-tawil',
    name: 'Bir Tawil (Terra Nullius)',
    shortLabel: 'Bir Tawil',
    kind: 'unclaimed',
    countries: 'Between Egypt & Sudan (Unclaimed)',
    coords: [33.75, 21.87],
    zoom: 7.5,
    summary:
      'A 2,060 km² desert trapezoid claimed by neither Egypt nor Sudan—Earth’s only habitable unclaimed territory.',
    history:
      'Britain drew a straight political border in 1899 and a tribal administrative border in 1902. Both nations want the fertile, coastal Hala’ib Triangle to the east, and claiming Bir Tawil would legally concede Hala’ib to the neighbor.',
    url: 'https://en.wikipedia.org/wiki/Bir_Tawil',
  },
  {
    id: 'point-roberts',
    name: 'Point Roberts, Washington',
    shortLabel: 'Point Roberts',
    kind: 'enclave',
    countries: 'United States (surrounded by Canada & sea)',
    coords: [-123.058, 48.9885],
    zoom: 12,
    summary:
      'A tiny US pene-exclave dangling below the 49th parallel on Canada’s Tsawwassen Peninsula.',
    history:
      'The 1846 Oregon Treaty sliced straight along the 49th parallel to the Pacific, accidentally chopping off the tip of a Canadian peninsula. High school students must cross four international border checkpoints every school day to reach Blaine, WA.',
    url: 'https://en.wikipedia.org/wiki/Point_Roberts,_Washington',
  },
  {
    id: 'kaliningrad',
    name: 'Kaliningrad Oblast',
    shortLabel: 'Kaliningrad',
    kind: 'enclave',
    countries: 'Russia (between Poland & Lithuania)',
    coords: [20.5, 54.7104],
    zoom: 7.5,
    summary:
      'Russia’s Baltic Sea semi-exclave wedged between NATO and EU members Poland and Lithuania.',
    history:
      'Formerly East Prussian Königsberg, the territory was annexed by the Soviet Union after World War II and became geographically detached from mainland Russia when Lithuania declared independence in 1990–1991.',
    url: 'https://en.wikipedia.org/wiki/Kaliningrad_Oblast',
  },
  {
    id: 'ceuta-melilla',
    name: 'Ceuta & Melilla',
    shortLabel: 'Ceuta & Melilla',
    kind: 'enclave',
    countries: 'Spain (North Africa / Morocco)',
    coords: [-5.3162, 35.8894],
    zoom: 11,
    summary:
      'Spanish autonomous cities on North Africa’s Mediterranean coast—the European Union’s only land borders with Africa.',
    history:
      'Captured by Portugal (1415) and Castile (1497) centuries before modern Morocco’s borders crystallized, Ceuta and Melilla remain integral Spanish territory across the Strait of Gibraltar.',
    url: 'https://en.wikipedia.org/wiki/Ceuta',
  },
  {
    id: 'diomede-islands',
    name: 'Big & Little Diomede Islands',
    shortLabel: 'Diomede Islands',
    kind: 'dateline',
    countries: 'Russia & United States (Bering Strait)',
    coords: [-168.975, 65.772],
    zoom: 10,
    summary:
      'Just 3.8 km apart—yet separated by the International Date Line so they sit 21 hours apart in time.',
    history:
      'When Russia sold Alaska to the US in 1867, the treaty ran the boundary directly between Big Diomede ("Tomorrow Island", UTC+12) and Little Diomede ("Yesterday Island", UTC-9). In winter, an ice bridge briefly links yesterday and tomorrow.',
    url: 'https://en.wikipedia.org/wiki/Diomede_Islands',
  },
  {
    id: 'marie-byrd-land',
    name: 'Marie Byrd Land',
    shortLabel: 'Marie Byrd Land',
    kind: 'unclaimed',
    countries: 'Antarctica (Unclaimed)',
    coords: [-120.0, -77.5],
    zoom: 3.5,
    summary:
      '1.61 million km² of West Antarctica—the largest unclaimed terra nullius on Earth.',
    history:
      'So remote and inhospitable that no sovereign state filed a formal territorial claim before the 1959 Antarctic Treaty froze all new claims indefinitely.',
    url: 'https://en.wikipedia.org/wiki/Marie_Byrd_Land',
  },
  {
    id: 'pheasant-island',
    name: 'Pheasant Island (Île des Faisans)',
    shortLabel: 'Pheasant Island',
    kind: 'condominium',
    countries: 'Spain & France (6-month rotation)',
    coords: [-1.7652, 43.3429],
    zoom: 15,
    summary:
      'The world’s smallest condominium—changing nationality between Spain and France every six months.',
    history:
      'Site of the 1659 Treaty of the Pyrenees ending the Franco-Spanish War. Spain governs the tiny Bidasoa River island from February 1 to July 31, and France governs it from August 1 to January 31, swapping over 700 times so far.',
    url: 'https://en.wikipedia.org/wiki/Pheasant_Island',
  },
  {
    id: 'llivia',
    name: 'Llívia',
    shortLabel: 'Llívia',
    kind: 'enclave',
    countries: 'Spain (inside France)',
    coords: [1.9794, 42.4638],
    zoom: 12,
    summary:
      'A Spanish town completely surrounded by French territory in the Pyrenees because of a single legal word.',
    history:
      'The 1659 Treaty of the Pyrenees ceded 33 "villages" in the Cerdanya valley to France. Llívia insisted it held royal charter status as a "town" (villa), not a village—so Spain kept it as an exclave 1.6 km inside France.',
    url: 'https://en.wikipedia.org/wiki/Ll%C3%ADvia',
  },
  {
    id: 'campione',
    name: "Campione d'Italia",
    shortLabel: "Campione d'Italia",
    kind: 'enclave',
    countries: 'Italy (inside Switzerland)',
    coords: [8.9711, 45.9682],
    zoom: 13,
    summary:
      'An Italian exclave on Lake Lugano completely encircled by Swiss Ticino, using Swiss francs and Swiss license plates.',
    history:
      'Bequeathed to a Milanese monastery in 777 CE, Campione stayed aligned with Lombardy when surrounding Ticino joined the Swiss Confederation in 1798. It remained part of Italy after unification in 1861.',
    url: 'https://en.wikipedia.org/wiki/Campione_d%27Italia',
  },
  {
    id: 'busingen',
    name: 'Büsingen am Hochrhein',
    shortLabel: 'Büsingen',
    kind: 'enclave',
    countries: 'Germany (inside Switzerland)',
    coords: [8.6904, 47.697],
    zoom: 13,
    summary:
      'A German town completely enclosed by Switzerland—with two postal codes, Swiss francs, and a football club in the Swiss league.',
    history:
      'Despite voting 96% to join Switzerland in 1918, no territorial swap was agreed. Büsingen remains legally German while sitting inside the Swiss customs area.',
    url: 'https://en.wikipedia.org/wiki/B%C3%BCsingen_am_Hochrhein',
  },
  {
    id: 'vennbahn',
    name: 'Vennbahn Railway Corridor',
    shortLabel: 'Vennbahn',
    kind: 'corridor',
    countries: 'Belgium & Germany',
    coords: [6.2248, 50.6185],
    zoom: 11,
    summary:
      'A narrow Belgian strip following a former railway track that carves out five tiny German exclaves.',
    history:
      'Awarded to Belgium by the 1919 Treaty of Versailles to protect coal and iron rail links, the sovereign Belgian corridor still persists today as a cycling path—even though the tracks were removed decades ago.',
    url: 'https://en.wikipedia.org/wiki/Vennbahn',
  },
  {
    id: 'northwest-angle',
    name: 'Northwest Angle, Minnesota',
    shortLabel: 'Northwest Angle',
    kind: 'enclave',
    countries: 'United States (north of 49th parallel)',
    coords: [-95.07, 49.3],
    zoom: 9.5,
    summary:
      'The only piece of the contiguous 48 US states lying north of the 49th parallel, reachable by land only via Canada.',
    history:
      'Negotiators of the 1783 Treaty of Paris relied on the inaccurate Mitchell Map, believing the Mississippi River began northwest of Lake of the Woods. Drawing a straight line due south from its northwesternmost corner created this lakeside chimney.',
    url: 'https://en.wikipedia.org/wiki/Northwest_Angle',
  },
  {
    id: 'hans-island',
    name: 'Hans Island (Tartupaluk)',
    shortLabel: 'Hans Island',
    kind: 'condominium',
    countries: 'Canada & Denmark (Greenland)',
    coords: [-66.4597, 80.8267],
    zoom: 10,
    summary:
      'Site of the peaceful 49-year "Whisky War"—split in half in 2022 to give Canada a land border with Denmark.',
    history:
      'From 1973 to 2022, Canadian and Danish troops periodically visited this 1.3 km² Arctic rock to swap flags and leave bottles of Canadian whisky or Danish schnapps. The 2022 treaty bisected the island cleanly along a natural cleft.',
    url: 'https://en.wikipedia.org/wiki/Hans_Island',
  },
  {
    id: 'wakhan-corridor',
    name: 'Wakhan Corridor',
    shortLabel: 'Wakhan Corridor',
    kind: 'corridor',
    countries: 'Afghanistan (between Tajikistan, Pakistan & China)',
    coords: [73.3, 37.05],
    zoom: 7,
    summary:
      'A 350 km high-altitude Afghan finger ending in a 3.5-hour timezone jump at the Chinese border.',
    history:
      'Carved out by Britain and Russia in 1893 during the "Great Game" specifically as a thin buffer zone so the Russian Empire and British India would never share a direct border. Crossing into China jumps from UTC+4:30 to UTC+8.',
    url: 'https://en.wikipedia.org/wiki/Wakhan_Corridor',
  },
  {
    id: 'caprivi-strip',
    name: 'Caprivi Strip (Zambezi Region)',
    shortLabel: 'Caprivi Strip',
    kind: 'corridor',
    countries: 'Namibia (touching Angola, Zambia, Botswana & Zimbabwe)',
    coords: [22.5, -17.9],
    zoom: 6.5,
    summary:
      'A 450 km Namibian panhandle leading to the world’s closest thing to an international quadripoint.',
    history:
      'Germany traded Zanzibar to Britain in 1890 for this corridor hoping to sail down the Zambezi River to the Indian Ocean—unaware that Victoria Falls lay 65 km downstream. At Kazungula, four countries meet within 150 meters.',
    url: 'https://en.wikipedia.org/wiki/Caprivi_Strip',
  },
  {
    id: 'cabinda',
    name: 'Cabinda Province',
    shortLabel: 'Cabinda',
    kind: 'enclave',
    countries: 'Angola (separated by DR Congo)',
    coords: [12.2, -5.56],
    zoom: 8.5,
    summary:
      'Oil-rich Angolan exclave cut off from mainland Angola by a 37 km strip of the Democratic Republic of the Congo.',
    history:
      'At the 1885 Berlin Conference, European powers carved a narrow Atlantic corridor along the Congo River mouth for King Leopold’s Congo Free State, isolating Portuguese Cabinda to the north.',
    url: 'https://en.wikipedia.org/wiki/Cabinda_Province',
  },
  {
    id: 'nakhchivan',
    name: 'Nakhchivan Autonomous Republic',
    shortLabel: 'Nakhchivan',
    kind: 'enclave',
    countries: 'Azerbaijan (separated by Armenia)',
    coords: [45.4122, 39.2089],
    zoom: 8,
    summary:
      'A landlocked exclave of Azerbaijan bordered by Armenia, Iran, and a 17 km river corridor to Turkey.',
    history:
      'Established under the 1921 Treaties of Moscow and Kars during Soviet border demarcation in the South Caucasus, leaving Nakhchivan separated from the rest of Azerbaijan by Armenia’s Syunik province.',
    url: 'https://en.wikipedia.org/wiki/Nakhchivan_Autonomous_Republic',
  },
  {
    id: 'everest-border',
    name: 'Mount Everest Summit Border',
    shortLabel: 'Everest Border',
    kind: 'condominium',
    countries: 'Nepal & China (Tibet)',
    coords: [86.925, 27.9881],
    zoom: 12,
    summary:
      'Earth’s highest international boundary runs straight across the 8,848.86 m summit—with a 2h 15m timezone jump.',
    history:
      'Settled by the 1961 Sino-Nepalese Boundary Treaty after initial disagreement over ownership of the peak. Stepping across the summit ridge shifts clocks between Nepal Time (UTC+5:45) and Beijing Time (UTC+8).',
    url: 'https://en.wikipedia.org/wiki/Mount_Everest',
  },
  {
    id: 'lesotho',
    name: 'Kingdom of Lesotho',
    shortLabel: 'Lesotho',
    kind: 'enclave',
    countries: 'Lesotho (completely inside South Africa)',
    coords: [28.2336, -29.61],
    zoom: 6.5,
    summary:
      'One of only three sovereign nations entirely enclaved within one other country—and all of it sits above 1,000 m.',
    history:
      'King Moshoeshoe I secured British protectorate status (Basutoland) in 1868 to resist Boer expansion, allowing the mountainous kingdom to achieve full independence in 1966 outside South Africa.',
    url: 'https://en.wikipedia.org/wiki/Lesotho',
  },
  {
    id: 'san-marino',
    name: 'Republic of San Marino',
    shortLabel: 'San Marino',
    kind: 'enclave',
    countries: 'San Marino (completely inside Italy)',
    coords: [12.4578, 43.9424],
    zoom: 11,
    summary:
      'The world’s oldest surviving sovereign republic, perched atop Mount Titano inside north-central Italy.',
    history:
      'Traditionally founded in 301 CE by Saint Marinus, the microstate sheltered Giuseppe Garibaldi during Italian unification—who honored its sovereignty in return when Italy united in 1861.',
    url: 'https://en.wikipedia.org/wiki/San_Marino',
  },
  {
    id: 'vatican-city',
    name: 'Vatican City State',
    shortLabel: 'Vatican City',
    kind: 'enclave',
    countries: 'Vatican City (completely inside Rome, Italy)',
    coords: [12.4534, 41.9029],
    zoom: 15,
    summary:
      'Earth’s smallest independent nation (0.49 km²), walled inside the heart of Rome.',
    history:
      'Created by the 1929 Lateran Treaty between Benito Mussolini and Pope Pius XI to resolve the 59-year "Roman Question" following the capture of the Papal States in 1870.',
    url: 'https://en.wikipedia.org/wiki/Vatican_City',
  },
  {
    id: 'gibraltar-isthmus',
    name: 'Gibraltarian Isthmus & Runway Border',
    shortLabel: 'Gibraltar Border',
    kind: 'unclaimed',
    countries: 'Gibraltar (UK) & Spain',
    coords: [-5.3497, 36.1512],
    zoom: 14,
    summary:
      'A disputed 1.2 km frontier where an international airport runway slices directly across the main road into Gibraltar.',
    history:
      'Spain ceded the Rock of Gibraltar to Britain in the 1713 Treaty of Utrecht, but disputes British sovereignty over the flat sandy isthmus where the WWII airstrip was built.',
    url: 'https://en.wikipedia.org/wiki/Gibraltar%E2%80%93Spain_border',
  },
  {
    id: 'cooch-behar',
    name: 'Cooch Behar (Historic 3rd-Order Enclave)',
    shortLabel: 'Cooch Behar',
    kind: 'enclave',
    countries: 'India & Bangladesh',
    coords: [89.445, 26.225],
    zoom: 9.5,
    summary:
      'Until 2015, home to Dahala Khagrabari—the world’s only 3rd-order enclave (India inside Bangladesh inside India inside Bangladesh)!',
    history:
      'Legends blame chess wagers between regional maharajas for 162 tangled border exclaves (chitmahals) inherited at the 1947 Partition. In 2015, India and Bangladesh swapped nearly all enclaves, resolving decades of statelessness.',
    url: 'https://en.wikipedia.org/wiki/India%E2%80%93Bangladesh_enclaves',
  },
];

const SRC_ID = 'border-oddities-src';
const GLOW_ID = 'border-oddities-glow';
const DOT_ID = 'border-oddities-dots';

function toGeoJSON(): FeatureCollection<Point> {
  const features: Feature<Point>[] = BORDER_ODDITIES.map((item) => ({
    type: 'Feature',
    geometry: { type: 'Point', coordinates: item.coords },
    properties: {
      id: item.id,
      name: item.name,
      shortLabel: item.shortLabel,
      kind: item.kind,
      countries: item.countries,
      summary: item.summary,
      history: item.history,
      zoom: item.zoom,
      url: item.url ?? '',
    },
  }));
  return { type: 'FeatureCollection', features };
}

function toSelectedFeature(item: BorderOddity): SelectedFeature {
  const meta = KIND_META[item.kind];
  return {
    title: item.name,
    subtitle: `${meta.label} · ${item.countries}`,
    properties: {
      Category: meta.label,
      'Borders / Jurisdiction': item.countries,
      Coordinates: `${item.coords[1].toFixed(4)}°, ${item.coords[0].toFixed(4)}°`,
      'What Makes It Weird': item.summary,
      'Historical Origin': item.history,
    },
    citation: 'Curated Political Geography Compendium',
    url: item.url,
  };
}

function buildFilter(kind: string): FilterSpecification {
  if (kind === 'all') return ['has', 'id'];
  return ['==', ['get', 'kind'], kind];
}

export default defineView({
  id: 'border-oddities',
  category: 'society',
  order: 31,
  title: 'World Border Oddities, Enclaves & Terra Nullius',
  shortTitle: 'Border Oddities',
  badge: 'Curiosities',
  subtitle:
    'A satellite curiosity tour of 24 bizarre enclaves, exclaves, rotating condominiums, railway corridors, date-line gaps, and unclaimed lands.',
  tags: ['borders', 'enclaves', 'geopolitics', 'oddities', 'curiosities', 'terra-nullius'],
  source: {
    label: 'Curated Treaty & Political Geography Atlas (24 Sites)',
    url: 'https://en.wikipedia.org/wiki/List_of_enclaves_and_exclaves',
  },
  stage: {
    basemap: 'satellite',
    projection: 'globe',
    terrain: false,
    camera: { center: [16.0, 42.0], zoom: 2.6, pitch: 12 },
  },
  controls: [
    {
      id: 'kind',
      type: 'select',
      label: 'Oddity Category',
      defaultValue: 'all',
      options: [
        { value: 'all', label: 'All Oddities (24 Sites)' },
        { value: 'enclave', label: 'Enclave & Exclave' },
        { value: 'unclaimed', label: 'Unclaimed & Disputed' },
        { value: 'condominium', label: 'Condominium & Shared' },
        { value: 'corridor', label: 'Panhandle & Corridor' },
        { value: 'dateline', label: 'Date & Time Anomaly' },
      ],
    },
    {
      id: 'showLabels',
      type: 'toggle',
      label: 'Place Labels',
      defaultValue: true,
    },
  ],
  legend: {
    title: 'Border Anomaly Type',
    stops: [
      { color: '#f59e0b', label: 'Enclave & Exclave' },
      { color: '#f43f5e', label: 'Unclaimed & Disputed' },
      { color: '#a855f7', label: 'Condominium & Shared' },
      { color: '#22c55e', label: 'Panhandle & Corridor' },
      { color: '#38bdf8', label: 'Date & Time Anomaly' },
    ],
  },
  bookmarks: [
    {
      label: 'Baarle-Nassau Enclave Maze',
      description: 'Zoomed to z14 over 22 Belgian & 7 nested Dutch enclaves in one town',
      camera: { center: [4.9295, 51.4436], zoom: 14, pitch: 25 },
    },
    {
      label: 'Bir Tawil Terra Nullius',
      description: '2,060 km² desert trapezoid between Egypt & Sudan claimed by no country',
      camera: { center: [33.75, 21.87], zoom: 7.5, pitch: 15 },
    },
    {
      label: 'Diomede Islands Date Line',
      description: 'Russia & USA separated by 3.8 km and 21 hours across the Date Line',
      camera: { center: [-168.975, 65.772], zoom: 10, pitch: 20 },
    },
    {
      label: 'Point Roberts Exclave',
      description: 'US tip below the 49th parallel cut off on a Canadian peninsula',
      camera: { center: [-123.058, 48.9885], zoom: 12, pitch: 22 },
    },
    {
      label: 'Pheasant Island Condominium',
      description: 'Zoomed to z15 over the tiny island swapping Spain ↔ France every 6 months',
      camera: { center: [-1.7652, 43.3429], zoom: 15, pitch: 28 },
    },
  ],
  mount(map, controls, onSelect, onStatus) {
    const fc = toGeoJSON();
    map.addSource(SRC_ID, { type: 'geojson', data: fc });

    const initKind = String(controls.kind ?? 'all');
    const initLabels = Boolean(controls.showLabels ?? true);

    const colorMatch: maplibregl.ExpressionSpecification = [
      'match',
      ['get', 'kind'],
      'enclave', KIND_META.enclave.color,
      'unclaimed', KIND_META.unclaimed.color,
      'condominium', KIND_META.condominium.color,
      'corridor', KIND_META.corridor.color,
      'dateline', KIND_META.dateline.color,
      '#f59e0b',
    ];

    map.addLayer({
      id: GLOW_ID,
      type: 'circle',
      source: SRC_ID,
      filter: buildFilter(initKind),
      paint: {
        'circle-radius': ['interpolate', ['linear'], ['zoom'], 1, 10, 8, 16, 14, 22],
        'circle-color': colorMatch,
        'circle-opacity': 0.28,
        'circle-blur': 0.7,
      },
    });

    map.addLayer({
      id: DOT_ID,
      type: 'circle',
      source: SRC_ID,
      filter: buildFilter(initKind),
      paint: {
        'circle-radius': ['interpolate', ['linear'], ['zoom'], 1, 5.5, 8, 8.5, 14, 11],
        'circle-color': colorMatch,
        'circle-opacity': 0.95,
        'circle-stroke-color': '#ffffff',
        'circle-stroke-width': 2,
      },
    });

    // Use lightweight DOM pill markers for labels so they render crisply on satellite imagery
    // (which has no vector glyph server) and on every other basemap too.
    const labelMarkers: { item: BorderOddity; marker: maplibregl.Marker; el: HTMLButtonElement }[] = [];

    const selectOddity = (item: BorderOddity) => {
      onSelect(toSelectedFeature(item));
    };

    for (const item of BORDER_ODDITIES) {
      const el = document.createElement('button');
      el.type = 'button';
      el.textContent = item.shortLabel;
      const accent = KIND_META[item.kind].color;
      Object.assign(el.style, {
        background: 'rgba(8, 13, 24, 0.84)',
        color: '#f8fafc',
        border: `1px solid ${accent}`,
        borderRadius: '999px',
        padding: '2px 7px',
        fontSize: '11px',
        fontWeight: '600',
        letterSpacing: '0.01em',
        whiteSpace: 'nowrap',
        cursor: 'pointer',
        boxShadow: '0 2px 8px rgba(0,0,0,0.45)',
        backdropFilter: 'blur(4px)',
        transform: 'translateY(14px)',
      });
      el.addEventListener('click', (ev) => {
        ev.stopPropagation();
        selectOddity(item);
      });
      const marker = new maplibregl.Marker({ element: el, anchor: 'top' }).setLngLat(item.coords);
      labelMarkers.push({ item, marker, el });
    }

    const syncLabelsAndStatus = (kind: string, showLabels: boolean) => {
      let visibleCount = 0;
      for (const entry of labelMarkers) {
        const matches = kind === 'all' || entry.item.kind === kind;
        if (matches) visibleCount += 1;
        if (matches && showLabels) {
          entry.marker.addTo(map);
        } else {
          entry.marker.remove();
        }
      }
      const catLabel =
        kind === 'all'
          ? 'all categories'
          : (KIND_META[kind as OddityKind]?.label ?? kind).toLowerCase();
      onStatus(`${visibleCount} border oddities (${catLabel}) · click any site or bookmark to inspect`);
    };

    syncLabelsAndStatus(initKind, initLabels);

    const onClickDot = (e: MapLayerMouseEvent) => {
      const id = String(e.features?.[0]?.properties?.id ?? '');
      const found = BORDER_ODDITIES.find((b) => b.id === id);
      if (found) selectOddity(found);
    };
    const onEnter = () => {
      map.getCanvas().style.cursor = 'pointer';
    };
    const onLeave = () => {
      map.getCanvas().style.cursor = '';
    };

    map.on('click', DOT_ID, onClickDot);
    map.on('mouseenter', DOT_ID, onEnter);
    map.on('mouseleave', DOT_ID, onLeave);

    return {
      update(next) {
        const kind = String(next.kind ?? 'all');
        const showLabels = Boolean(next.showLabels ?? true);
        const f = buildFilter(kind);
        if (map.getLayer(GLOW_ID)) map.setFilter(GLOW_ID, f);
        if (map.getLayer(DOT_ID)) map.setFilter(DOT_ID, f);
        syncLabelsAndStatus(kind, showLabels);
      },
      cleanup() {
        map.off('click', DOT_ID, onClickDot);
        map.off('mouseenter', DOT_ID, onEnter);
        map.off('mouseleave', DOT_ID, onLeave);
        map.getCanvas().style.cursor = '';
        for (const entry of labelMarkers) {
          entry.marker.remove();
        }
        for (const id of [DOT_ID, GLOW_ID]) {
          if (map.getLayer(id)) map.removeLayer(id);
        }
        if (map.getSource(SRC_ID)) map.removeSource(SRC_ID);
      },
    };
  },
});
