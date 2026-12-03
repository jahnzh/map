"""Word lists for the Yarn Shop Atlas pipeline: which names, categories and web pages count as yarn.

Kept in one place because three steps read them: fetch_overture.py (the pull), check_websites.py
(the homepage check) and build_yarn_shops.py (the cleaning).
"""

from __future__ import annotations

import re

# --- Overture pull ---------------------------------------------------------------------------------
# The lists the two passes of the pull are made with. Change one and the pull has to be made again.

PULL_NAME_1 = (
    "yarn|garn|wolle|wollstu|wollla|wool|laine|lanas|laner|knit|strik|stickat|tricot|crochet|häkel|haekel|"
    "neule|lanka|filati|gomitol|breien|breiwinkel|pleten|włóczk|пряж|毛糸|毛线|毛線"
)
PULL_CATEGORY_1 = "yarn|knit|wool|crochet|needlework|needlecraft"
PULL_CRAFT_CATEGORY_1 = "fabric|craft|sewing|hobby|haberdash|embroider|textile"
# pass 2: the name words pass 1 missed, on a narrower set of shop categories. The second line was added
# on 2026-12-03, when the pass was pulled again because the scout's copy never matched the Dutch "wol"
# (its pattern reached DuckDB as a literal backslash). "tógv" is Faroese for yarn.
PULL_NAME_2 = (
    r"woll|strick|fiber|fibre|skein|purl|handarbeit|garen|wolwinkel|wolboetiek|wolhuis|\bwol\b|fonal|vlna|"
    "lõng|dzij|뜨개|털실|手編|編み物|編物|"
    r"\blana\b|\blã\b|\blãs\b|novelo|estambre|prjón|iplik|\byün\b|örgü|νήμα|siūl|příze|priadz|wełn|tógv"
)
PULL_CRAFT_CATEGORY_2 = "fabric_store|craft|hobby|haberdash|sewing_supply|art_supply"

# --- names -----------------------------------------------------------------------------------------

# A yarn word in a shop's name: the pull lists, with word boundaries where the bare stem also sits in
# other words (Elaine, Ghislaine, porcelaine, Nevalainen; porcelanas, sevillanas; Llanera, Kaplaner).
YARN_NAME = re.compile(
    r"yarn|garn|woll|wool|"
    r"\blaines?\b|(?<=['’\- ])laines?\b|lainerie|"
    r"(?<!porce)(?<!sevil)lanas\b|\blaner[ií]as?\b|\blaneras?\b|\blanerie\b|"
    r"filati|gomitol|włóczk|пряж|毛糸|毛线|毛線|"
    r"knit|strik|strick|stickat|tricot|crochet|häkel|haekel|breien|breiwinkel|pleten|"
    r"fib(?:er|re)|skein|\bpurl|handarbeit|wolwinkel|wolboetiek|wolhuis|\bwol\b|fonal|vlna|lõng|"
    r"뜨개|털실|手編|編み物|編物|novelo|estambre|prjón|iplik|\byün\b|örgü|νήμα|siūl|příze|priadz|wełn|tógv",
    re.I,
)
# Stems that are a yarn word in one language only, and something else elsewhere (Sri Lanka, Garen).
_LANA = re.compile(r"\blana\b", re.I)  # wool in Italian and Spanish, a first name in English
YARN_NAME_BY_COUNTRY = {
    "FI": re.compile(r"lanka|neule", re.I),
    "LV": re.compile(r"dzij", re.I),
    "NL": re.compile(r"garen", re.I),
    "BE": re.compile(r"garen", re.I),
    "PT": re.compile(r"\blãs?\b", re.I),
    "BR": re.compile(r"\blãs?\b", re.I),
    **{c: _LANA for c in ("IT", "SM", "ES", "AD", "AR", "CL", "UY", "PY", "BO", "PE", "EC", "CO", "VE", "MX", "GT", "CR")},
}
# Words that name only the craft. They are as common in the names of people who sell what they make
# ("Crochet by …", "Tricots …") as in shop names, so a name that rests on one of them alone is treated
# like a row that has no yarn word at all: it needs the website check.
WEAK_NAME = re.compile(r"crochet\w*|tricot\w*", re.I)

# Names that hold a yarn word by accident, or that belong to another trade.
BAD_NAME = re.compile(
    r"embroider|monogram|screen ?print|uniform|apparel|knit ?wear|knitting mills?|"
    r"knitting (?:co|company|factory|industr\w*|machines?)\b|knit(?:ted)? fabrics?|hand ?knits?\b|"
    r"woolworth|woolwich|wool(?:en|len) mills?|woolrich|woolley|woolsey|woolard|woolf\b|wooldridge|woolston|"
    r"woolcott|wool ?combers|woolgrowers|steel wool|wool ?shed|"
    r"garner|garnier|garnet|garnish|garnitur|garniss|margarn|sportswear|t-?shirt|carpet|\brugs?\b|insulation|"
    r"fiberglass|fibreglass|fiber ?optic|fibre ?optic|carbon fib|fibra de vidrio|purlin|wollongong|wollaston|"
    r"strickland|stricker\b|stickerei|upholster|strike|strikvarer|strikkedesign|strikdesign|trikotasje",
    re.I,
)

# The OpenStreetMap name query as sent, and the same list without "stick": in German that word means
# embroidery (Stickerei), and a row the query found through it alone is dropped.
OSM_NAME_QUERY = (
    "yarn|garn|wolle|woll|wool|laine|lanas|laner|knit|strik|stick|tricot|crochet|häkel|haekel|neule|lanka|"
    "filati|gomitol|breien|breiwinkel|pleten|włóczk|пряж|毛糸|毛线|毛線"
)

# Words in a name that say the shop is a craft, fabric or sewing shop first: kind "craft".
OTHER_CRAFT_NAME = re.compile(
    r"fabric|quilt|\bsew|stitch|craft|hobby|haberdash|button|bead|patchwork|needle ?(?:work|craft|point)|"
    r"embroid|art supplies|\bstoff|\bnäh|naeh|bastel|kreativ|creativ|kurzwaren|handarbeit|"
    r"\btissus?\b|mercerie|couture|\btelas?\b|mercer[ií]a|tejidos|costura|manualidades|bordad|tessuti|ricam|"
    r"\bsøm\b|\bsy\b|\bsy-|broderi|tekstil|interiør|\btyg\b|\btyger\b|sömnad|kangas|ompelu|käsityö|"
    r"\bstof\b|stoffen|fournituren|handwerk|armarinho|aviamentos|ткан|рукодел|手芸|手藝|\bgaver?\b|gift|"
    r"\bbok\b|\bbooks?\b|caf[eé]\b|kaffe|\btea\b|antik|vintage|keramik|pottery|candle|\btoys?\b|\bleker?\b",
    re.I,
)

# --- Overture categories -----------------------------------------------------------------------------

BAD_CATEGORY = re.compile(r"fabricator|aircraft|museum|mill$|manufacturer|alterations")
YARN_CATEGORY = "knitting_supply_store"

# --- the Norwegian register --------------------------------------------------------------------------

REGISTER_NAME = re.compile(r"garn|strikk|yarn|\bull\b|ullbod|hekl|knit|nøste|noste|maske", re.I)

# --- web pages ---------------------------------------------------------------------------------------

# "Supply" words name yarn itself, its makers and the tools, in the languages of the countries with the
# most candidates. "Craft" words name the craft or the fibre; clothing shops use those too.
# A page is split into words and each word is matched whole against the *_WORD pattern; the *_PHRASES
# are counted as they stand (they hold a space or a hyphen, or belong to a script without spaces).
PAGE_SUPPLY_WORD = re.compile(
    r"yarns?|\w*garn(?:e|et|er|ene|s)?|garn(?!ish|itur|ier|ison|ele|acha)\w*|"  # Garn, strikkegarn, garnet, Garne;
    # not garnish, Garnitur, Garnier, Garnele
    r"wolle|strickwolle\w*|sockenwolle\w*|wollgeschäft\w*|"
    r"pelotes?|ovillos?|madejas?|lanas|estambres?|gomitol[oi]|filati|novelos?|lãs|"
    r"langat|lankaa?|lankoja|neulelan\w+|garen|breigaren|breiwol|haakgaren|"
    r"fonal\w*|příze|priadz\w*|włóczk\w*|wełn\w*|dzij\w*|lõng\w*|siūl\w*|пряж\w*|прежда\w*|прежди|νήμα\w*|"
    r"iplik\w*|ipler\w*|ipi|yün\w*|tógv\w*|vunic\w*|pređ\w*|benang|"
    r"خيوط|חוטי|חוטים|מסרגות|מסרגה|"  # Arabic: yarns; Hebrew: yarns, knitting needles
    r"fingering|worsted|"  # yarn weights, on shop pages that list their yarn by weight only
    r"skeins?|strikkepinn\w*|strikkepind\w*|stickor|stricknadel\w*|häkelnadel\w*|breinaalden|"
    r"håndfarg\w+|håndfarv\w+|handgefärbt\w*|"
    r"sandnes|garnstudio|rowan|schachenmayr|malabrigo|regia|phildar|filcolana|isager|berroco|noro|"
    r"sirdar|stylecraft|madelinetosh|camarose|gjestal|hillesvåg|lettlopi|léttlopi|plötulopi|álafoss|istex|"
    r"katia|scheepjes|ravelry"
)
PAGE_SUPPLY_PHRASES = (
    "wool shop", "knitting wool", "ball of wool", "balls of wool", "wool and yarn", "double knitting", "4 ply", "4ply",
    "4-ply", "knitting pattern", "crochet pattern", "laine à tricoter", "laines à tricoter", "fil à tricoter",
    "fils à tricoter", "bollen wol", "knitting needle", "crochet hook", "aiguilles à tricoter", "agujas de tejer",
    "ferri da maglia", "hand dyed", "hand-dyed", "drops design", "lana grossa", "rico design", "bergère de france",
    "debbie bliss", "king cole", "hedgehog fibres", "du store alpakka", "毛糸", "毛线", "毛線", "털실", "뜨개실",
)
# Finnish "lanka" (yarn) is also half of a country's name in every shipping list: those uses are taken off.
PAGE_NOT_SUPPLY_PHRASES = ("sri lanka",)
PAGE_CRAFT_WORD = re.compile(
    r"wools?|knitting|knit|knitters?|crochet\w*|strikk\w*|strik|strikke\w*|strick\w*|häkel\w*|hekl\w*|hækl\w*|"
    r"virk\w*|sticka|stickning|stickat|tricot\w*|laines?|lana|tejer|ganchillo|maglia|uncinetto|breien|neul\w*|"
    r"wol|merino\w*|alpaca|alpakka|alpaka|mohair|ull|prjón\w*|örgü\w*|pleten\w*|вязан\w*|"
    r"صوف|الصوف|كروشي\w*|צמר|סריגה"
)
PAGE_CRAFT_PHRASES = ("編み物", "手編", "뜨개")
PASS_SCORE = 3  # supply + craft words on the homepage, for a shop with a yarn word in its name
PASS_SUPPLY_WEAK = 2  # of which supply words, for a shop that has no such word (category only, or crochet/tricot)

# --- the shop test, for names that say only crochet or tricot ----------------------------------------

# "X Crochet" is as often a person who crochets, designs patterns or teaches as it is a shop, and such a
# page talks about yarn as much as a shop's does. What a shop's page does and a maker's does not: it
# offers yarn and tools as goods. It names them in its own title or description (what the site says it
# is), or it files them in its menu (GOODS_LINKS links or more) beside a basket or its opening hours.
# Goods are the supply words above without the pattern phrases and the pattern exchange (a designer's
# page says "crochet pattern" more often than any shop's), plus the plain words for yarn and needles of
# the languages that call the craft crochet or tricot, which the general list leaves out.
NOT_GOODS = ("knitting pattern", "crochet pattern", "ravelry")
GOODS_WORD_EXTRA = re.compile(r"laines|hilos|agujas|haakwol")  # French, Spanish, Dutch: yarns, needles, crochet wool
GOODS_LINKS = 3
LONG_LINK_TEXT = 60  # characters; a longer link is a teaser or a headline, not a shelf of the menu
BASKET = re.compile(
    r"\bcart\b|\bbasket\b|panier|carrito|\bcesta\b|warenkorb|winkelwagen|winkelmand|carrello|varukorg|"
    r"handlekurv|indkøbskurv|\bkurv\b|carrinho|koszyk|ostoskori"
)
OPENING_HOURS = re.compile(
    r"opening hours|opening times|store hours|shop hours|business hours|trading hours|heures d[’']ouverture|"
    r"horaires?\b|öffnungszeiten|horarios?\b|\borari\b|openingstijden|openingsuren|öppettider|åbningstider|"
    r"åpningstider|aukioloajat|horário|godziny otwarcia"
)

# A "website" that is not the shop's own site: social profiles, market places, directories, link pages.
NOT_OWN_SITE = re.compile(
    r"(?:^|\.)(?:facebook\.com|fb\.com|fb\.me|instagram\.com|wa\.me|whatsapp\.com|tiktok\.com|twitter\.com|x\.com|"
    r"youtube\.com|youtu\.be|linktr\.ee|linktree\.com|g\.co|goo\.gl|g\.page|google\.[a-z.]+|bit\.ly|"
    r"tinyurl\.com|etsy\.com|ravelry\.com|discord\.gg|discord\.com|pinterest\.[a-z.]+|t\.me|telegram\.me|vk\.com|"
    r"ok\.ru|line\.me|amazon\.[a-z.]+|ebay\.[a-z.]+|shopee\.[a-z.]+|tokopedia\.com|mercadolibre\.[a-z.]+|"
    r"mercadolivre\.[a-z.]+|yelp\.[a-z.]+|tripadvisor\.[a-z.]+|foursquare\.com|linkedin\.com|taobao\.com|"
    r"tmall\.com|weibo\.com|naver\.com|kakao\.com|olx\.[a-z.]+|allegro\.pl|bol\.com|marktplaats\.nl|finn\.no|"
    r"dba\.dk|tradera\.com|gulesider\.no|proff\.no|1881\.no|krak\.dk|eniro\.se|hitta\.se|paginegialle\.it|"
    r"pagesjaunes\.fr|gelbeseiten\.de|dasoertliche\.de|yell\.com|yellowpages\.[a-z.]+|beacons\.ai|carrd\.co|"
    r"campsite\.bio|msha\.ke|taplink\.cc|lnk\.bio|"
    # directories, booking and meeting pages, a search engine, a yarn brand's dealer list
    r"yp\.ca|hub\.biz|eventbrite\.[a-z.]+|zoom\.us|bing\.com|squareup\.com|lana-grossa\.[a-z]+|"
    # A: directories, listings, guilds, tourist offices and municipalities that have a page about a shop
    r"paginasamarillas\.[a-z.]+|editus\.lu|cylex\.[a-z.]+|sellwerk\.de|guia-se\.com\.br|avelgem\.be|"
    r"bergensentrum\.no|visitbo\.no|visitharstad\.com|setesdalswiki\.no|kcguild\.org\.uk|necomps\.com|"
    r"justserve\.org|knitspirit\.net|daytonknittingguild\.com|gov\.uk|indiamart\.com|yocomproenelcentro\.com|"
    r"midnightknitter\.com|initiative-handarbeit\.de|regionalinfo\.app|"
    # B: membership, newsletter, link-page, print-on-demand and marketplace platforms
    r"patreon\.com|ko-fi\.com|skool\.com|mailchi\.mp|olink\.ai|paa\.ge|bonfire\.com|productswithlove\.de|"
    r"folksy\.com|etsy\.me|kasuwa\.de|facebook\.[a-z.]+|faire\.com|printify\.me|"
    # C: a yarn brand's or another chain's site, named as the website of a shop that is not theirs
    r"plymouthyarn\.com|bergeredefrance\.fr|sandnesgarn\.no|hobbycraft\.co\.uk|hjertegarn\.com|"
    r"strick-und-glueck\.de|"
    # D: a shopping centre's or market's page about one of its shops
    r"kvadrat\.no|domuskjopesenter\.no|thetannery\.co\.nz|gardnervillage\.com|kitchenkettle\.com)$",
    re.I,
)


def yarn_name(name: str, country: str = "") -> bool:
    """True when the name holds a yarn word and none of the accidental ones."""
    if not name or BAD_NAME.search(name):
        return False
    if YARN_NAME.search(name):
        return True
    extra = YARN_NAME_BY_COUNTRY.get(country)
    return bool(extra and extra.search(name))


def weak_name(name: str, country: str = "") -> bool:
    """True when the name's only yarn words are craft words such as crochet and tricot."""
    return yarn_name(name, country) and not yarn_name(WEAK_NAME.sub(" ", name), country)


def craft_first(name: str) -> bool:
    """True when the name says craft, fabric or sewing shop."""
    return bool(name and OTHER_CRAFT_NAME.search(name))
