import csv
import json
import unittest
from unittest.mock import patch

import build_bread_atlas as atlas


class BreadAtlas(unittest.TestCase):
    def test_campania_requires_the_correct_public_body(self):
        read = atlas.regional_rows
        sources = read("campania-by-sources")
        self.assertEqual(len(sources), 2)

        def check_invalid(replacements):
            def changed(name):
                return replacements if name == "campania-by-sources" else read(name)
            with patch.object(atlas, "regional_rows", changed), self.assertRaises(ValueError):
                list(atlas.features())

        for source, other in (sources, sources[::-1]):
            check_invalid([other])
            for field in ("credit", "title", "articleUrl", "updated", "termsUrl"):
                with self.subTest(credit=source["credit"], field=field):
                    check_invalid([{**source, field: other[field]}, other])
            for changes in ({"credit": ""}, {"licenseUrl": atlas.WIKI}, {"changes": " "},
                            {"role": "supplement"}, {"revisionUrl": "https://example.org"}):
                check_invalid([{**source, **changes}, other])

    def test_emilia_scope_and_attribution(self):
        def read(name):
            with (atlas.INPUT / "regional" / name).open(encoding="utf8") as stream:
                return {r["id"]: r for r in csv.DictReader(stream)}
        rows = read("emilia-by.csv")
        sources = read("emilia-by-sources.csv")
        self.assertEqual(rows.keys(), sources.keys())
        self.assertEqual(len(rows), 12)
        for key, row in rows.items():
            source = sources[key]
            atlas.validate_emilia(row, source)
            for change in ({"country": "FR"}, {"locality": "Elsewhere"}, {"name": "Other"}):
                with self.assertRaises(ValueError):
                    atlas.validate_emilia({**row, **change}, source)
            for change in ({"license": "CC BY-SA 4.0"}, {"credit": ""}, {"sourceUrl": ""}, {"updated": ""}):
                with self.assertRaises(ValueError):
                    atlas.validate_emilia(row, {**source, **change})

    def test_bisceglie_requires_both_credits(self):
        def read(name):
            with (atlas.INPUT / "regional" / name).open(encoding="utf8") as stream:
                return list(csv.DictReader(stream))
        primary, = [atlas.wiki_citation(r) for r in read("western-sources.csv") if r["id"] == atlas.BISCEGLIE]
        town, = read("bisceglie-source.csv")
        def join(article, supplements):
            refs = {atlas.BISCEGLIE: {article["sourceUrl"]: article}} if article else {}
            atlas.attach_bisceglie_credit(refs, supplements)
            return list(refs[atlas.BISCEGLIE].values())
        pair = join(primary, [town])
        self.assertEqual([c["license"] for c in pair], ["CC BY-SA 4.0", "CC BY 4.0"])
        for article, supplements in [(None, [town]), (primary, []), (primary, [town, town]),
                                     (dict(primary, revision="1"), [town]), (dict(primary, credit=""), [town])]:
            with self.assertRaises(ValueError):
                join(article, supplements)
        for field in ("credit", "changes", "licenseUrl", "updated", "locator", "id", "termsUrl", "sourceUrl"):
            with self.subTest(field=field), self.assertRaises(ValueError):
                join(primary, [{**town, field: ""}])

    def test_sicilia_credits_and_scope(self):
        local = atlas.regional_rows("sicilia-local")
        self.assertEqual(len(local), 10)
        for source in local:
            atlas.sicilia_local(source)
            for field in ("credit", "termsUrl", "license", "licenseUrl", "articleUrl", "changes"):
                with self.subTest(field=field), self.assertRaises(ValueError):
                    atlas.sicilia_local({**source, field: ""})
        sources = atlas.regional_rows("sicilia-sources")
        for row in atlas.regional_rows("sicilia"):
            refs = [atlas.sicilia_local(s) for s in local if s["id"] == row["id"]]
            refs += [atlas.wiki_citation(s) for s in sources if s["id"] == row["id"]]
            for i, source in enumerate(refs):
                with self.subTest(food=row["foodId"], missing=i), self.assertRaises(ValueError):
                    atlas.validate_sicilia(row, refs[:i] + refs[i+1:])
                if source["language"] == "scn":
                    with self.assertRaises(ValueError):
                        atlas.validate_sicilia(row, refs[:i] + [dict(source, language="sc")] + refs[i+1:])
            if row["foodId"] == "it-pane-di-lentini":
                attrs = json.loads(row["attributes"])
                attrs["scopedAliases"][0]["scope"] = "Carlentini"
                with self.assertRaises(ValueError):
                    atlas.validate_sicilia(dict(row, attributes=json.dumps(attrs)), refs)
            atlas.validate_sicilia(row, refs)

    def test_ozieri_and_sardinian_supplements(self):
        sources = atlas.regional_rows("western-sources")
        for key in (atlas.OZIERI, atlas.DORGALI):
            row, = [r for r in atlas.regional_rows("western") if r["id"] == key]
            refs = {r["sourceUrl"]: atlas.wiki_citation(r) for r in sources if r["id"] == key}
            primary = refs[row["sourceUrl"]]
            local, = [s for s in refs.values() if s["language"] == "sc"]
            if key == atlas.OZIERI:
                for field in ("foodId", "name", "country", "region", "locality"):
                    with self.assertRaises(ValueError):
                        atlas.validate_editions({**row, field: "other"}, refs.values(), primary)
                town, = atlas.regional_rows("ozieri-source")
                for bad in ([], [town, town], [dict(town, credit="Other")], [dict(town, licenseUrl=atlas.WIKI)],
                            [dict(town, changes="")], [dict(town, updated="")]):
                    with self.assertRaises(ValueError):
                        atlas.attach_ozieri_credit({key: refs.copy()}, bad)
                for missing in refs:
                    with self.assertRaises(ValueError):
                        atlas.attach_ozieri_credit({key: {k: v for k, v in refs.items() if k != missing}}, [town])
                atlas.attach_ozieri_credit({key: refs}, [town])
                self.assertEqual(refs[town["articleUrl"]]["license"], "CC BY 4.0")
            atlas.validate_editions(row, refs.values(), primary)
            others = [r for r in refs.values() if r is not local]
            for bad in (others, others + [dict(local, revision="1")], others + [dict(local, roles=["primary"])]):
                with self.assertRaises(ValueError):
                    atlas.validate_editions(row, bad, primary)

    def test_replay(self):
        groups = list(atlas.chunks(list(atlas.features())))
        self.assertEqual(json.loads(atlas.OUTPUT.with_suffix(".json").read_text())["parts"], len(groups))
        for i, group in enumerate(groups):
            path = atlas.OUTPUT if not i else atlas.OUTPUT.with_name(f"bread-atlas-{i}.geojson")
            self.assertEqual(json.loads(path.read_text())["features"], group)
            self.assertLess(path.stat().st_size, 3_000_000)
        # Publisher notices can make a single record larger than 5 KB.
        records = list(atlas.features())
        parts = list(atlas.chunks(records, limit=12000))
        self.assertGreater(len(parts), 1)
        self.assertEqual([item for part in parts for item in part], records)

    def test_reviewed_places_and_text_only_records(self):
        geo = atlas.atlas_regions.asia.geo
        features = list(atlas.features())
        for field, ledger in (("breadWiki", "bread_decisions.csv"), ("north", "northern/decisions.csv")):
            decisions = {row["id"]: row for row in geo.read_csv(ledger)}
            for feature in features:
                props = feature["properties"]
                if field not in props:
                    continue
                evidence = props[field]
                key = evidence["id"]
                if field == "north" and evidence["citations"][0]["rights"] == "facts":
                    self.assertNotIn(key, decisions)
                    self.assertIsNone(feature["geometry"])
                    self.assertNotIn("display", evidence)
                    continue
                decision = decisions.pop(key)
                self.assertEqual(geo.key(evidence), geo.key(decision), key)
                if decision["placeId"]:
                    display = evidence["display"]
                    self.assertEqual(display["placeId"], decision["placeId"])
                    self.assertEqual(display["sourceUrl"], props["coordinateUrl"])
                    self.assertEqual(display["attribution"], props["coordinateCredit"])
                    self.assertEqual(display["displayPrecision"], props["displayPrecision"])
                    self.assertEqual(feature["geometry"]["coordinates"],
                                     [float(display[k]) for k in ("displayLon", "displayLat")])
                else:
                    self.assertNotIn("display", evidence)
                    if key == feature["id"]:
                        self.assertIsNone(feature["geometry"], key)
                        self.assertNotIn("coordinateUrl", props)
            self.assertFalse(decisions)

    def test_regional_scope(self):
        expected = {
            "labels-ug-chapati": ("UG", "", "Kampala", "locality", "geonames:232422", 32.58219, 0.31628),
            "labels-za-roti": ("ZA", "", "Durban", "locality", "geonames:1007311", 31.0292, -29.8579),
            "labels-tt-dhalpuri-roti": ("TT", "Trinidad", "", "region", "geonames:3573592", -61.25702, 10.46114),
            "labels-us-new-york-style-bagel": ("US", "", "New York City", "locality", "geonames:5128581", -74.00597, 40.71427),
            "labels-us-cornbread": ("US", "North Carolina", "", "region", "geonames:4482348", -80.00032, 35.50069),
            "labels-us-portuguese-sweet-bread": ("US", "Hawaii", "", "region", "geonames:5855797", -156.38612, 20.78785),
        }
        records = [f for f in atlas.features() if "regional" in f["properties"]]
        self.assertEqual(len(records), 243)
        self.assertEqual({f["id"] for f in records if f["geometry"]}, set(expected))
        for f in records:
            p = f["properties"]
            e = p["regional"]
            if f["id"] not in expected:
                self.assertIsNone(f["geometry"])
                self.assertNotIn("display", e)
                self.assertNotIn("coordinateUrl", p)
                continue
            d = e["display"]
            self.assertEqual((e["country"], e["region"], e["locality"], e["precision"],
                              d["placeId"], *f["geometry"]["coordinates"]), expected[f["id"]])
            self.assertEqual(p["coordinateUrl"], d["sourceUrl"])
            self.assertEqual(p["coordinateCredit"], d["attribution"])
            self.assertEqual(p["displayPrecision"], d["displayPrecision"])

    def test_muffuletta_parent(self):
        index = {f["id"]: f["properties"] for f in atlas.features()}
        child, parent = index[atlas.MUFFULETTA_CHILD], index["next-muffuletta"]
        self.assertTrue(atlas.is_muffuletta_child(child, parent))
        for field in ("id", "foodId", "foodName", "country", "city", "precision", "entry", "category", "parentId"):
            with self.subTest(field=field):
                self.assertFalse(atlas.is_muffuletta_child(dict(child, **{field: "other"}), parent))
                self.assertFalse(atlas.is_muffuletta_child(child, dict(parent, **{field: "other"})))
        self.assertFalse(atlas.is_muffuletta_child(child, {}))
        self.assertFalse(atlas.is_muffuletta_child(parent, child))

    def test_muffuletta_rejects_unreviewed_parent_links(self):
        add = atlas.add_regional_breads
        for food, parent in (("it-cabbucio", "muffuletta"), ("it-muffuletta-di-san-martino", "brioche"),
                             ("it-muffuletta-di-san-martino", "")):
            def altered(items, places, lookup):
                add(items, places, lookup)
                row, = [f["properties"] for f in items if f["properties"]["foodId"] == food]
                row["parentId"] = parent

            with self.subTest(food=food, parent=parent), patch.object(atlas, "add_regional_breads", altered):
                with self.assertRaisesRegex(ValueError, "europe-west-bread-" + food):
                    list(atlas.features())

    def test_crescione_parent(self):
        index = {f["properties"]["foodId"]: f["properties"] for f in atlas.features()}
        child, parent = index["it-guscione-fritto"], index["it-crescione-romagnolo"]
        self.assertTrue(atlas.is_crescione_child(child, parent))
        for field in ("id", "parentId", "foodId", "country", "entry", "category", "city"):
            self.assertFalse(atlas.is_crescione_child(dict(child, **{field: "other"}), parent))
        for field in ("id", "parentId", "foodId", "entry"):
            self.assertFalse(atlas.is_crescione_child(child, dict(parent, **{field: "other"})))
        self.assertFalse(atlas.is_crescione_child(child, {}))

    def test_western_editions(self):
        de, en, it = [{"language": lang} for lang in ("de", "en", "it")]
        cz = dict(id="europe-west-bread-buchteln-cechy", foodId="buchteln", country="CZ")
        pinsa = dict(id="europe-west-bread-it-pinsa-romana-area-di-roma", foodId="it-pinsa-romana", country="IT")
        atlas.validate_editions(cz, [en, de], de)
        atlas.validate_editions(pinsa, [en], en)
        for row, refs, primary in [(cz, [de], de), (cz, [de, en], en), (cz, [de, en, it], de),
                                   (dict(cz, country="DE"), [de, en], de), (pinsa, [it], it),
                                   (dict(pinsa, id="other"), [en], en)]:
            with self.assertRaises(ValueError):
                atlas.validate_editions(row, refs, primary)

    def test_polish_roll_repeat(self):
        with (atlas.INPUT / "regional/western.csv").open(encoding="utf8") as stream:
            row, = [r for r in csv.DictReader(stream) if r["foodId"] == "kifli"]
        attrs = json.loads(row["attributes"])
        atlas.validate_western([row], {"kifli"})
        with self.assertRaises(ValueError):
            atlas.validate_western([row], set())
        for other in (row, dict(row, id="copy"), dict(row, country="AT")):
            with self.assertRaises(ValueError):
                atlas.validate_western([row, other], {"kifli"})
        for changes in (dict(id="other"), dict(foodId="other"), dict(kind="product"), dict(name="Rogal PGI"),
                        dict(aliases='["Protected specialty"]'), dict(language="de"), dict(category="Sweet bread"),
                        dict(country="DE"), dict(precision="locality", locality="City"), dict(parentId="other"),
                        dict(attributes=json.dumps(dict(attrs, associationOnly=False))),
                        dict(attributes=json.dumps(dict(attrs, scope="City")))):
            with self.subTest(changes=changes), self.assertRaises(ValueError):
                atlas.validate_western([dict(row, **changes)], {"kifli", "other"})

    def test_polish_roll_sources(self):
        with (atlas.INPUT / "regional/western-sources.csv").open(encoding="utf8") as stream:
            pl, en = [atlas.wiki_citation(r) for r in csv.DictReader(stream) if r["id"] == atlas.ROGAL]
        row = dict(id=atlas.ROGAL, foodId="kifli", country="PL")
        atlas.validate_editions(row, [en, pl], pl)
        for bad, refs, primary in ((row, [pl], pl), (row, [pl, en], en), (row, [pl, pl, en], pl),
                                   (row, [pl, dict(en, revision="1")], pl),
                                   (row, [pl, dict(en, articleUrl="https://en.wikipedia.org/wiki/Other")], pl),
                                   (dict(row, id="other"), [pl, en], pl),
                                   (dict(row, foodId="other"), [pl, en], pl),
                                   (dict(row, country="DE"), [pl, en], pl)):
            with self.assertRaises(ValueError):
                atlas.validate_editions(bad, refs, primary)

    def test_protected_bread_identity(self):
        places = atlas.read_table("places")
        items = []
        atlas.add_protected_bread(items, places)
        product = items[0]["properties"]["regional"]
        dossier = dict(fileNumber="PGI-IT-1553")
        identifier = dict(giIdentifier="EUGI00000013334")
        for conflicting in (dict(dossier, giIdentifier="other"), dict(identifier, fileNumber="other")):
            with self.assertRaises(ValueError):
                atlas.protected_match(product, conflicting)
        for candidate in (dossier, identifier, {**dossier, **identifier}, dict(regional=dict(registration=dossier)),
                          dict(foodId="it-pane-casareccio-genzano"),
                          dict(name="Pane Casareccio Genzano", country="IT", locality="Genzano di Roma"),
                          dict(foodName="Pane casareccio di Genzano", country="ITA", city="Genzano di Roma")):
            with self.subTest(candidate=candidate), self.assertRaises(ValueError):
                atlas.add_protected_bread([dict(id="duplicate", properties=candidate)], places)
        with self.assertRaises(ValueError):
            atlas.add_protected_bread(items, places)
        for unrelated in (dict(fileNumber="1553"), dict(giIdentifier="13334"), dict(legalInstrument="31997R2325"),
                          dict(name="Pane di Genzano", country="IT", locality="Genzano di Roma"),
                          dict(name="Pane casareccio", country="IT", locality="Genzano di Roma"),
                          dict(name=product["name"], country="IT", locality="Genzano di Lucania")):
            self.assertFalse(atlas.protected_match(product, unrelated))

    def test_ligurian_repeats(self):
        with (atlas.INPUT / "regional/western.csv").open(encoding="utf8") as stream:
            rows = list(csv.DictReader(stream))
        for food in ("it-fazzino-val-bormida", "it-pissalandrea"):
            primary, second, third = [r for r in rows if r["foodId"] == food]
            atlas.validate_western([third, second, primary], set())
            attrs = json.loads(second["attributes"])
            for bad in ([second, third], [primary, second, dict(third, locality=second["locality"].upper())],
                        [primary, dict(second, attributes=json.dumps(dict(attrs, associationOnly=False)))],
                        [primary, dict(second, parentId="")], [primary, dict(second, category="Bread")],
                        [primary, second, dict(third, id=second["id"])]):
                with self.subTest(food=food, rows=bad), self.assertRaises(ValueError):
                    atlas.validate_western(bad, set())

    def test_german_bread_sources(self):
        de, pl = {"language": "de"}, {"language": "pl"}
        loaf = dict(id="europe-west-bread-de-kommissbrot-deutschland", foodId="de-kommissbrot",
                    country="DE", precision="country")
        roll = dict(id="europe-west-bread-graham-bread-osterreich", foodId="graham-bread",
                    country="AT", precision="country")
        atlas.validate_editions(loaf, [pl, de], de)
        atlas.validate_editions(roll, [de], de)
        for row, refs, primary in [(loaf, [de], de), (loaf, [de, pl], pl), (roll, [pl], pl),
                                   (dict(roll, country="DE"), [de], de),
                                   (dict(loaf, precision="region"), [pl, de], de)]:
            with self.assertRaises(ValueError):
                atlas.validate_editions(row, refs, primary)

    def test_reviewed_homonyms(self):
        rows = [f for f in atlas.features() if f["properties"]["foodName"] in atlas.HOMONYMS]
        self.assertEqual(len(atlas.validate_homonyms(rows[::-1])), 6)
        for name in atlas.HOMONYMS:
            extra = {"id": "extra", "properties": {"foodName": "Other", "localName": name.lower()}}
            with self.assertRaises(ValueError):
                atlas.validate_homonyms(rows + [extra])
        for row in rows:
            others = [f for f in rows if f is not row]
            for bad in (others, rows + [row], rows + [dict(row, id="unrelated")]):
                with self.assertRaises(ValueError):
                    atlas.validate_homonyms(bad)
            for change in ({"country": "FRA"}, {"city": "Elsewhere"}, {"category": "Ring"}, {"foodId": "other"}):
                with self.assertRaises(ValueError):
                    atlas.validate_homonyms(others + [dict(row, properties={**row["properties"], **change})])

    def test_western_groups(self):
        with (atlas.INPUT / "regional/western.csv").open(encoding="utf8") as stream:
            rows = list(csv.DictReader(stream))
        atlas.validate_western(list(reversed(rows)), {
            "pane-carasau", "focaccia", "it-puccia", "farinata", "it-panina-aretino", "kifli", "graham-bread", "at-kaisersemmel", "challah",
        })
        first, second, *others = [r for r in rows if r["foodId"] == "pl-pierogi-pieczone"]
        country, = [r for r in rows if r["foodId"] == "pl-korowaj"]
        self.assertEqual((country["precision"], country["country"]), ("country", "PL"))
        self.assertEqual(len(others), 4)
        atlas.validate_western([first, second, country], set())
        for bad in (
                [second],  # orphaned additional association
                [first, dict(second, attributes=first["attributes"])],  # two primaries
                [first, dict(second, id=first["id"])],
                [first, dict(second, region=first["region"].upper())],
                [first, dict(second, attributes=json.dumps(dict(json.loads(second["attributes"]), scope="Lubelskie")))],
                [first, dict(second, kind="variety")],
                [first, dict(second, category="Bread")],
                [dict(first, parentId="chapati")],
                [dict(first, kind="recipe")],
                [dict(first, region="")],
                [dict(first, locality="City")],
                [dict(country, region="District")],
                [dict(country, locality="City")],
                [dict(country, precision="locality")],
                [country, dict(country, id="another-id")]):
            with self.subTest(key=bad[-1]["id"]), self.assertRaises(ValueError):
                atlas.validate_western(bad, set())
        with self.assertRaises(ValueError):
            atlas.validate_western([first], {"pl-pierogi-pieczone"})

    def test_name_note_credits(self):
        def load(unit):
            return json.loads((atlas.INPUT / 'regional' / (unit + '.json')).read_text())['citations']

        validate = atlas.validate_name_citations
        tiger = load('tiger-name')
        swazi = load('swazi-name')
        validate('swazi-name', swazi)
        validate('tiger-name', tiger)
        for invalid in (None, [], tiger[:-1], tiger + tiger[:1], [tiger[0], tiger[0], tiger[2]]):
            with self.assertRaises(ValueError):
                validate('tiger-name', invalid)
        for i in range(3):
            for field in ('credit', 'locator', 'title', 'changes', 'history', 'revision', 'revisionUrl',
                          'sourceUrl', 'articleUrl', 'termsUrl', 'accessUrl', 'licenseUrl', 'roles', 'verifiedOn'):
                with self.subTest(i=i, field=field), self.assertRaises(ValueError):
                    damaged = load('tiger-name')
                    del damaged[i][field]
                    validate('tiger-name', damaged)
        for field, value in [('legacyNotice', ''), ('legacyLicenseUrl', atlas.WIKI),
                             ('history', tiger[0]['history']), ('sourceUrl', tiger[1]['articleUrl']),
                             ('revisionUrl', 'https://example.org/'), ('credit', 'Unknown')]:
            with self.subTest(field=field), self.assertRaises(ValueError):
                validate('tiger-name', [*tiger[:2], {**tiger[2], field: value}])
        with self.assertRaises(ValueError):
            validate('swazi-name', [{**swazi[0], 'credit': ' '}])

    def test_geography(self):
        points = {f["id"]: f["geometry"]["coordinates"] for f in atlas.features() if f["geometry"] is not None}
        self.assertEqual(points["injera-eth"], [38.698, 9.035])
        self.assertEqual(points["flatbrod-nor"], [10.748, 59.919])
        self.assertEqual(points["shokupan-jpn"], [139.749, 35.687])
        self.assertEqual(points["shoti-geo"], [44.789, 41.727])

    def test_evidence(self):
        rows = [f["properties"] for f in atlas.features()]
        # The ingredient list in the linked Simit article flags a missing citation.
        self.assertNotIn("leaven", next(r for r in rows if r["foodId"] == "simit"))
        legacy = [f["properties"] for f in atlas.baseline()]
        self.assertEqual(len(legacy), 53)
        self.assertGreaterEqual(len(rows), 232)
        self.assertEqual(len({r["foodId"] for r in legacy}), 50)
        for shared in ("injera", "sourdough", "rye-sourdough"):
            self.assertEqual(sum(r["foodId"] == shared for r in rows), 2)
        self.assertEqual(sum("bakery" in r for r in rows), 3)
        self.assertEqual({r["foodId"]: r["hydration"] for r in rows if "hydration" in r},
                         {"baguette": 71.1, "focaccia": 71.1, "ciabatta": 80})
        for r in rows:
            self.assertIn(r["sourceUrl"], r["citation"])
            self.assertEqual("bakery" in r, "evidenceUrl" in r)
            self.assertEqual("hydration" in r, "recipeUrl" in r)
            if r["id"].startswith("world-"):
                self.assertEqual(r["precision"], "country · label point")
                self.assertIn("countryName", r)
                self.assertIn("language", r)
            elif "regional" not in r and "italy" not in r and "north" not in r and "breadWiki" not in r and "asia" not in r and "west" not in r:
                self.assertIn("city", r["precision"])

    def test_contract(self):
        with (atlas.INPUT / "world.csv").open() as f:
            base = next(csv.DictReader(f))
        place = atlas.read_table("places")[base["country"]]
        for bad in [dict(lat="40"), dict(lon="181", lat="3"), dict(sourceUrl="file:///x"),
                    dict(aliases="{}"), dict(kind="alias"), dict(language="?"), dict(rights=""),
                    dict(name=""), dict(id="bad-id"), dict(attributes='{"heat": 1}'),
                    dict(attributes='{"relatedSource":"file:///x"}')]:
            with self.subTest(bad=bad), self.assertRaises(ValueError):
                atlas.record({**base, **bad}, "world", atlas.RELEASES["world"], place)
        self.assertEqual(atlas.folded("Pão de queijo"), atlas.folded("pao-de-queijo"))

    def test_review_scope(self):
        import hashlib
        with (atlas.INPUT / "world.csv").open() as f:
            source = next(csv.DictReader(f))
        row = {**source, "id": "example-local", "name": "Local name", "region": "New England",
               "precision": "region", "aliases": '["Local alias"]', "sourceUrl": "https://example.org/item"}
        target = {f["id"]: f for f in atlas.features()}[source["id"]]
        incoming = atlas.record(row, "example", atlas.RELEASES["world"], atlas.read_table("places")["US"])
        digest = hashlib.sha256(json.dumps(row, sort_keys=True, ensure_ascii=False).encode()).hexdigest()
        rules = {row["id"]: dict(action="enrich", target=source["id"], reviewedRowSha256=digest)}
        existing = {source["id"]: target}
        for field in ("language", "region", "sourceUrl", "aliases", "country"):
            with self.subTest(field=field), self.assertRaises(ValueError):
                atlas.review_identity({**row, field: "changed"}, incoming, rules, existing)
        self.assertIsNone(atlas.review_identity(row, incoming, rules, existing))
        props = target["properties"]
        self.assertEqual(props["supportUrl"], row["sourceUrl"])
        self.assertEqual(props["sourceUrl"], source["sourceUrl"])
        self.assertEqual(props["localName"], "Local name · Local alias")
        self.assertEqual(props["documentedPlace"], "New England · region")
        self.assertEqual(props["precision"], "country · label point")

    def test_list_references(self):
        rows = {f["id"]: f["properties"] for f in atlas.features()}
        listed = [p for p in rows.values() if "title=List_of_breads" in p["sourceUrl"]]
        self.assertEqual(len(listed), 139)
        self.assertEqual(len({p["sourceTitle"] for p in listed}), len(listed))
        for p in listed:
            self.assertIn("oldid=1392575986", p["sourceUrl"])
            self.assertRegex(p["sourceTitle"], r" · row [1-9][0-9]*$")
        for key in ("canadian-white", "cuban-bread", "dampfnudel", "langos", "tonis-puri", "ftira"):
            self.assertTrue(rows["world-" + key]["flatBreadReference"].startswith("https://"))
        self.assertEqual(rows["world-cuban-bread"]["country"], "USA")
        self.assertEqual(rows["world-cuban-bread"]["documentedPlace"], "Florida · region")
        self.assertNotIn("shape", rows["world-paratha"])
        self.assertEqual(rows["world-peg-bread"]["category"], "Loaf")
        self.assertEqual(rows["world-arboud"]["category"], "Bread")
        self.assertEqual(rows["world-kifli"]["foodName"], "Kipferl")
        self.assertEqual(rows["world-ngome"]["language"], "und")
