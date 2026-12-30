# Bread and Fermentation photographs

[ledger.json](ledger.json) is the source and reuse ledger. Each row names the photographer, source page, exact licence, download, SHA-256 of the reviewed bytes, modifications and every approved record. The WebP derivatives retain the listed terms, including ShareAlike where applicable. Attribution is available beside the previews and in the full viewer. Food and location datasets have separate terms.

Photos illustrate a food. They make no claim about the selected location, producer, recipe or event. In particular, the sourdough photo shows home baking. The two Turkish loaves are laboratory examples from day 0 of [Yilmaz, Bekiroglu and Ozulku, Foods 15, 2392, Figure 3](https://doi.org/10.3390/foods15132392), cropped from the APSB and VKSB columns under CC BY 4.0.

## Rebuild or resume

Use Node 24 from the repository root. Sharp is isolated from the site dependencies. Set PHOTO_CACHE to a private directory on the approved USB volume, outside this checkout.

```sh
npm ci --prefix pipelines/food-photos
export PHOTO_CACHE=/mnt/usb_4t_1/map/raw/atlas-photos
node pipelines/food-photos/build.mjs
node --test src/lib/food-photos/catalog.test.mjs
```

A repeat run reuses verified cached sources. Supply food IDs after the command to build a subset, e.g. `node pipelines/food-photos/build.mjs injera aakhone`. Missing sources download serially. A changed checksum stops the run for review. Commons occasionally regenerates thumbnails. Keep verified originals until a replacement is reviewed. The three sizes are a 192 × 136 thumbnail (centre crop unless marked contain), a panel image within 600 × 480, and an enlarged image within 1000 × 1100. Smaller inputs keep their native resolution. The browser requests only current previews, the selected photo and, on demand, its larger version.

## Add an example

1. Check the specific record, ingredients, language, region and related records in each atlas. Search Commons by local name and alias. A Wikipedia lead image is only a candidate. Check the file page, description, creator, requested credit, source, reuse terms and any concerns about authorship. Inspect the actual picture and reject unrelated namesakes and mismatched varieties.
2. Save the reviewed source outside Git. Record the download URL and `sha256sum`, UTC retrieval date, descriptive alt text, attribution, modification and licence fields. Use a unique asset ID with a version suffix. Optional crop coordinates are pixels after orientation correction. Use `contain` for wide composite pictures and `example` for specific qualifications.
3. List only verified `bread/<id>` or `fermentation/<recordId>` associations under the exact top-level food ID. A separate photo may take over a subset of those records by moving their keys. Duplicates fail validation. Aliases, nested evidence IDs and new records never inherit images automatically. Leave unsupported associations out.
4. Build the changed IDs, remove retired derivatives, run tests, inspect each thumbnail, panel and enlarged view, then commit the ledger and WebPs together. To check proposed snapshots without changing the checkout, set BREAD_SNAPSHOT and FERMENTATION_SNAPSHOT to local Git revisions before running the photo tests.

## Historical Pueblo bread photograph

The Adobe bread record also names Pueblo bread. The [Library of Congress baking collection](https://blogs.loc.gov/families/2025/09/great-baking-bread-cakes-and-more-from-the-library-of-congress/) identifies [item 2010647165](https://www.loc.gov/item/2010647165/) as Milton E. Porter’s photograph of Pueblo women baking bread in New Mexico around 1907. The ledger crop shows their basin of loaves beside the oven. The caption preserves the period and place. It does not identify a recipe or a specific community.

The source print carries a 1907 US copyright notice. Even the maximum 95-year term for that vintage has expired under the [US Copyright Office duration guidance](https://www.copyright.gov/circs/circ15a.pdf). The public domain label is specific to the US. The source URL and digest identify the exact Library of Congress scan used for the crop.
