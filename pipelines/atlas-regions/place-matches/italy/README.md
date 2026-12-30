# Italian geographic supplement

Local review only, checked 2026-12-30. From the parent directory use
`Lookup("italy")` and the exact four fields in [matches.csv](matches.csv).
The lookup alone grants no eligibility. Keep the separate source credits
and licences for association text. Never transfer point evidence to a
maker, a present-day availability claim or a production site.

Display coordinates and labels come from the existing IT.zip snapshot in
[the base archive manifest](../sources.csv). Keep the GeoNames CC BY 4.0
credit and record URL in [places.csv](places.csv) with each display.
The empty source manifest headers add no archives or entities. The three
[geoBoundaries gbOpen layers](boundaries.csv) from ISTAT, National Institute
of Statistics (2023, CC BY 3.0) check land containment only. Their ADM2,
ADM3 and ADM4 represent regions, provinces or comparable units, and
municipalities. The [check results](containment.csv) describe the point,
never the complete cultural extent. A province or landform representative
has no town-level meaning.

For offline reproduction, put IT.zip and the three exact downloads under
their manifest filenames in one directory. Run from the parent directory.

```sh
python -m unittest test_italy
python italy_check.py /path/to/downloads
```

## Geographic qualifications

* Trieste uses the Friuli Venezia Giulia settlement. Reject the Rome district,
  stations, hotels and Veneto namesakes. Felonica is a settlement within
  Sermide e Felonica after the [2017 incorporation](https://www.consiglio.regione.lombardia.it/wps/wcm/connect/e0455ccb-bdea-4dd7-9254-1bb97c4e9c4e/Rapporto%2B2017-18%2BX%2Blgs%2Bdef.pdf?CACHEID=ROOTWORKSPACE-e0455ccb-bdea-4dd7-9254-1bb97c4e9c4e-mgnjvxY&MOD=AJPERES#page=63).
* [Visit Tuscany](https://www.visittuscany.com/it/citta-e-borghi/regnano/)
  documents Regnano in Casola in Lunigiana. The exact GeoNames village
  string instead points to Reggio Emilia. Two settlements in the relevant
  municipality, Regnano-Villa and Regnano-Castello, remain possible. Use a
  blank region and no point. A contextual name cannot select either one.
* Preserve Neapolitan cuisine as historical text only with explicit exclusion
  from current makers. Roman cuisine does not establish statewide Lazio
  coverage. The two-province example has no single representative. Ragusa,
  Palermo and Agrigento culinary labels do not establish administrative limits.
* Keep the Euganean Hills association at landform scope and retain the wider
  southern Padua context. The Padua province example uses its own area record.
* Ogliastra uses the GeoNames AREA record. The check places it within
  [Villagrande Strisaili](https://comune.villagrandestrisaili.og.it/luoghi/2859260/comune-villagrande-strisaili),
  labelled under Nuoro in the 2023 layer. Neither the former nor current
  province record supplies the point. A separate candidate fell within
  [Villaputzu in Sarrabus](https://www.comune.villaputzu.ca.it/modules.php?cid=50&name=Pagine&pa=list_pages_categories)
  and was excluded.

Of 19 scope keys, four regional and seven locality keys have representatives.
Seven regional keys and one locality remain textual. Keep the separately
credited municipal record at Troina town scope and retain the sweet sense
at Issogne. These checks confer no publication or maker eligibility.
