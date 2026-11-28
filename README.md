<div align="center">

# 🛰️ Earth observation workflows

**Sentinel-2 time series · Open Buildings labels · Google Earth Engine**

[![Earth Engine](https://img.shields.io/badge/Platform-Google%20Earth%20Engine-1a73e8?style=for-the-badge)](https://earthengine.google.com/)
[![Sentinel-2](https://img.shields.io/badge/Imagery-Sentinel--2-087f8c?style=for-the-badge)](https://developers.google.com/earth-engine/datasets/catalog/COPERNICUS_S2_SR_HARMONIZED)
[![Open Buildings](https://img.shields.io/badge/Labels-Open%20Buildings%20V3-238636?style=for-the-badge)](https://developers.google.com/earth-engine/datasets/catalog/GOOGLE_Research_open-buildings_v3_polygons)

Two original JavaScript workflows for exploring cloud-filtered surface reflectance and preparing building-label imagery in the Earth Engine Code Editor.

[Workflows](#-workflows) · [Cloud filtering](#-pixel-level-cloud-filtering) · [Building labels](#-open-buildings--sentinel-2) · [S12OpenBuilding](#-s12openbuilding) · [Get started](#-get-started) · [Limitations](#-technical-limitations) · [References](#-references)

</div>

## 🌍 Workflows

| | Workflow | What it produces | Typical use |
|---|---|---|---|
| ☁️ | [PixelLevelCloudFreeTimeSeriesS2.js](PixelLevelCloudFreeTimeSeriesS2.js) | Monthly 12-band composites, observation frequency and fill-source codes | Time-series exploration and land-surface monitoring |
| 🏘️ | [S2OpenBuildingv3.js](S2OpenBuildingv3.js) | Sentinel-2 median composite and a 10 m binary building-label raster | GeoAI, semantic segmentation and building mapping |

Both scripts are original examples with fixed parameters. They require an Earth Engine project and an area of interest (AOI); review the [limitations](#-technical-limitations) before analytical use.

## ☁️ Pixel-level cloud filtering

This workflow combines a scene-level metadata filter with a pixel-level cloud test. Unlike using scene cloud percentage alone, pixel masking can retain clear observations within accepted scenes and allows the monthly composite to draw on different observations at different pixels. It cannot recover clear pixels from scenes already excluded by the metadata filter, and it does not ensure that the remaining pixels are cloud-free.

```mermaid
flowchart LR
  A[Sentinel-2 SR<br/>AOI, dates, scene cloud &lt; 10%] --> C[Join by system:index]
  B[Cloud probability] --> C
  C --> D[Probability &gt; 65 AND CDI &lt; -0.5<br/>dilate; mask; scale]
  D --> E[Monthly median<br/>and B4 observation frequency]
  D --> F[Adjacent-month candidate images<br/>M−1, M+1, M−2]
  E --> G[Fill gaps in months with data]
  F --> G
  G --> H[Fill-source and completeness check]
  H --> I[Export months assessed complete<br/>12 bands + frequency + fill source]
  classDef input fill:#e1f1fb,stroke:#24719a,color:#102a43;
  classDef process fill:#e4f4ec,stroke:#24815a,color:#123e2b;
  classDef output fill:#fff2d7,stroke:#bd832a,color:#503500;
  class A,B input; class C,D,E,F,G,H process; class I output;
```

### Method and defaults

1. Filter [`COPERNICUS/S2_SR_HARMONIZED`](https://developers.google.com/earth-engine/datasets/catalog/COPERNICUS_S2_SR_HARMONIZED) by AOI, date and `CLOUDY_PIXEL_PERCENTAGE < 10`; retrieve cloud probabilities for the same extended interval and join on `system:index`.
2. Flag a pixel only when cloud probability is **greater than 65 AND** the Sentinel-2 cloud displacement index (CDI) is **less than −0.5**. Dilate the flag twice with a 20 m circular kernel, mask it, retain 12 spectral bands and multiply by `0.0001`. No separate shadow mask is implemented.
3. Build a median composite per month. `frequency` counts valid B4 observations at each pixel; `validity_mask` indicates frequency greater than zero. Counts and completeness are evaluated at 10 m over the AOI.
4. For months with images and B4 gaps, gather individually masked observations from M−1, M+1 and M−2, sort by absolute acquisition-time distance from the 16th day of the target month, mosaic them and use the result to fill gaps. **The implementation sorts ascending, but Earth Engine mosaics prioritize the last valid image; consequently the most distant available candidate is prioritized, contrary to the script's closest-first comments.** See the [mosaic documentation](https://developers.google.com/earth-engine/apidocs/ee-imagecollection-mosaic).
5. Report original and remaining masked pixels, display original/gap-filled RGB layers and `fill_source`, and create Drive export tasks for months assessed complete. Months without any input images are marked unprocessed and omitted from the exported collection.

| Setting | Script default | Customize for your study |
|---|---|---|
| AOI | `table` imported in Code Editor | Import a feature collection named `table` |
| Dates | 2024-01-01 to 2025-01-01, end exclusive | Use month-aligned dates; search extends two months before and one after |
| Cloud test | scene &lt; 10%; probability &gt; 65 **and** CDI &lt; −0.5 | Adjust thresholds only in your working copy after evaluation |
| Output | `S2_Complete_Months`, 10 m, `EPSG:32638`, `maxPixels: 1e13` | Choose an appropriate CRS and Drive folder |

**Export bands:** B1, B2, B3, B4, B5, B6, B7, B8, B8A, B9, B11, B12, `frequency`, `fill_source`; all cast to Float64. `fill_source` is 0 for original, 1 for filled and 2 for still masked pixels; an internal −1 marks an unprocessed empty month. Validity bands are used internally but not exported. The assessment is based on B4 and can miss masks in other bands.

## 🏘️ Open Buildings + Sentinel-2

The [Google Open Buildings V3 catalog](https://developers.google.com/earth-engine/datasets/catalog/GOOGLE_Research_open-buildings_v3_polygons) describes building polygons inferred from approximately 50 cm satellite imagery. Each feature has a confidence score. The script filters at **≥ 0.75**, rasterizes confidence with `first`, requests an EPSG:4326 image at 10 m, thresholds it and replaces masked values with zero. This is spatial coarsening of fine-scale polygon information, not upsampling. It is not an explicitly computed building-area fraction or a guaranteed any-intersection rule.

```mermaid
flowchart LR
  A[Open Buildings V3<br/>footprint polygons] --> B[Confidence ≥ 0.75]
  B --> C[Rasterize confidence<br/>first reducer]
  C --> D[Reproject to 10 m<br/>threshold and unmask to 0]
  E[Sentinel-2 SR<br/>AOI and May 2023] --> F[Scene cloud ≤ 14%<br/>scale B bands by 0.0001]
  F --> G[Median composite<br/>clip to AOI]
  D --> H[Drive: binary labels<br/>10 m EPSG:4326]
  G --> I[Drive: reflectance image<br/>10 m EPSG:4326]
  H -. intended pair .- I
  classDef input fill:#e1f1fb,stroke:#24719a,color:#102a43;
  classDef process fill:#e4f4ec,stroke:#24815a,color:#123e2b;
  classDef output fill:#fff2d7,stroke:#bd832a,color:#503500;
  class A,E input; class B,C,D,F,G process; class H,I output;
```

| Setting | Script default | Notes |
|---|---|---|
| AOI | `geometry` | Draw/import a geometry with this name; example comment refers to Lagos |
| Confidence | ≥ 0.75 for raster labels | 0.65–0.70 and 0.70–0.75 are also displayed; 0.75 appears in both the second and highest display groups |
| Sentinel-2 dates | 2023-05-01 through 2023-05-31 | End date 2023-06-01 is exclusive |
| Sentinel-2 filter | scene cloud cover ≤ 14% | No per-pixel cloud/shadow masking |
| Output | Drive folder `Building`, 10 m, `EPSG:4326` | Replace `{your_location_name}` in both descriptions |

The script exports all bands matching `B.*` from the surface-reflectance collection, scaled by `0.0001` and reduced to a median, plus a binary mask (`1` for retained rasterized footprints; `0` for unmasked background). Native Sentinel-2 bands have different resolutions; a 10 m export does not add original 10 m detail to coarser bands. Separate exports with the same nominal CRS and scale do **not** explicitly specify a common affine transform, and exact pixel alignment must be checked. Open Buildings inference occurred in May 2023, but the source imagery dates can differ from Sentinel-2 acquisitions; no temporal matching is implemented. The labels are model-derived, not ground truth.

### Real footprint example

<p align="center">
  <img src="https://developers.google.com/earth-engine/datasets/images/GOOGLE/GOOGLE_Research_open-buildings_v3_polygons_sample.png" alt="Google Earth Engine catalog example of Open Buildings V3 polygons" width="76%"><br>
  <sub>Actual Open Buildings V3 catalog visualization. Source: <a href="https://developers.google.com/earth-engine/datasets/catalog/GOOGLE_Research_open-buildings_v3_polygons">Google Earth Engine Data Catalog</a>; data © Google, CC BY 4.0. This is a catalog example, not an output generated by the script.</sub>
</p>

## 🌐 S12OpenBuilding

The [Sen2DINOv3 research repository](https://github.com/MehdiGolkarAmoli/Sen2DINOv3) describes S12OpenBuilding as a multispectral building-segmentation dataset with confidence-filtered Open Buildings V3 labels.

| Image patches | Geographic regions | Continents | Grid | Spectral bands | Patch size |
|:---:|:---:|:---:|:---:|:---:|:---:|
| **111,709** | **1,492** | **4** | **10 m** | **12** Sentinel-2 bands | **224 × 224** pixels |

<p align="center">
  <img src="assets/figure3_dataset_distribution.webp" alt="Geographic distribution and sample regions of the S12OpenBuilding dataset" width="94%"><br>
  <sub>Original dataset distribution figure from <a href="https://github.com/MehdiGolkarAmoli/Sen2DINOv3/blob/main/assets/figure3_dataset_distribution.webp">Sen2DINOv3</a>; reproduced with attribution to Mehdi Golkar Amoli, Mahdi Hasanlou and Mahdi Panahi.</sub>
</p>

The building script illustrates a related label-preparation step. It does not create the geographic sample, patches, splits, quality controls or complete S12OpenBuilding dataset.

## 🚀 Get started

1. [Register for Earth Engine](https://developers.google.com/earth-engine/guides/access) and open the [Code Editor](https://code.earthengine.google.com/) with an enabled Cloud project.
2. Open one of the JavaScript files above, copy its contents into a new Code Editor script and save your own working copy.
3. For the cloud workflow, import your AOI as `table`; for the building workflow, draw or import an AOI named `geometry`. In the Code Editor Imports panel, set the corresponding variable name. Choose a small AOI within the relevant data coverage for a first run.
4. In your working copy, adapt the dates, thresholds, output folder, descriptions and CRS. For the cloud script choose month-aligned start and exclusive end dates; the month count uses year/month differences.
5. Run the script. Inspect the Console and map layers; turn layers on as needed. Review coverage, masking, label quality and alignment before relying on results.
6. Open the **Tasks** tab, start the generated Drive exports and inspect the downloaded raster metadata, masks and pixels. Earth Engine processing and export quotas apply.

## ⚠️ Technical limitations

- **Cloud and shadow detection:** the AND condition is restrictive; SCL is selected but never used, and there is no explicit shadow detection. Undetected cloud, shadow or haze may remain. Scene filtering discards all pixels of rejected scenes. The [CDI API](https://developers.google.com/earth-engine/apidocs/ee-algorithms-sentinel2-cdi) describes a Level-1C input, whereas this script supplies Level-2A surface reflectance; behavior and scientific suitability require independent validation. Verify joins and band availability; missing matches or empty collections may cause errors.
- **Temporal fill:** ascending sort combined with `mosaic()` prioritizes the farthest valid candidate, not the closest; replacement imagery also may span a substantial time interval and mix dates across pixels. No-data months are not filled. The original and replacement pixels can differ seasonally.
- **Completeness:** frequency and fill decisions use B4, while other spectral bands can have different masks and native grids. Masked conditions in the fill-source construction and AOI coverage can affect the counts; a reported complete month is not a guarantee that every exported band is complete. Review per-band masks and export footprints independently.
- **Building labels:** the confidence threshold trades coverage against confidence; zeros can include missed buildings, low-confidence detections or areas outside usable coverage. Small footprints and boundaries can be lost or altered on a coarse grid. The script does not compute fractional coverage, explicitly enforce a common image/label transform, or validate registration.
- **Costs and reproducibility:** large AOIs and repeated region reductions can exceed service limits; cloud masks, collection availability, source dates and projection choices affect results. Record settings and independently validate outputs. Neither script includes training, segmentation evaluation or accuracy assessment against independent reference labels.

## 📚 References

- Google Earth Engine: [Sentinel-2 harmonized surface reflectance](https://developers.google.com/earth-engine/datasets/catalog/COPERNICUS_S2_SR_HARMONIZED), [Sentinel-2 cloud probability](https://developers.google.com/earth-engine/datasets/catalog/COPERNICUS_S2_CLOUD_PROBABILITY) and [CDI algorithm](https://developers.google.com/earth-engine/apidocs/ee-algorithms-sentinel2-cdi).
- Google Research: [Open Buildings V3 catalog and terms](https://developers.google.com/earth-engine/datasets/catalog/GOOGLE_Research_open-buildings_v3_polygons); Sirko et al., [Continental-scale building detection from high resolution satellite imagery](https://arxiv.org/abs/2107.12283), 2021. Open Buildings data are licensed under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/).
- Golkar Amoli, Hasanlou and Panahi: [Sen2DINOv3 and S12OpenBuilding](https://github.com/MehdiGolkarAmoli/Sen2DINOv3).
- Copernicus Sentinel data and European Space Agency; Google Earth Engine platform and dataset providers.
