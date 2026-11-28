<div align="center">

# 🛰️ Earth observation workflows

**Sentinel-2 time series · Open Buildings labels · Google Earth Engine**

[![Earth Engine](https://img.shields.io/badge/Platform-Google%20Earth%20Engine-1a73e8?style=for-the-badge)](https://earthengine.google.com/)
[![Sentinel-2](https://img.shields.io/badge/Imagery-Sentinel--2-087f8c?style=for-the-badge)](https://developers.google.com/earth-engine/datasets/catalog/COPERNICUS_S2_SR_HARMONIZED)
[![Open Buildings](https://img.shields.io/badge/Labels-Open%20Buildings%20V3-238636?style=for-the-badge)](https://developers.google.com/earth-engine/datasets/catalog/GOOGLE_Research_open-buildings_v3_polygons)

Two ready-to-explore Earth Engine scripts: make monthly satellite images and create building labels for your study area.

[Cloud filtering](#-pixel-level-cloud-filtering) · [Building labels](#-open-buildings--sentinel-2) · [S12OpenBuilding](#-s12openbuilding) · [Get started](#-get-started) · [Limitations](#-technical-limitations) · [References](#-references)

</div>

## ☁️ Pixel-level cloud filtering

**[PixelLevelCloudFreeTimeSeriesS2.js](PixelLevelCloudFreeTimeSeriesS2.js)** brings clear satellite observations together into one image per month. It counts available observations and tries to fill gaps using nearby months. It first removes very cloudy scenes, so clear areas in those rejected scenes are not used.

![Sentinel-2 cloud filtering workflow: join, mask, monthly median, temporal fill, assessment and export](assets/cloud_filtering_workflow.svg)

| Stage | Implemented method |
|---|---|
| **Inputs** | 2024-01-01 to 2025-01-01 (exclusive), with two months before and one after for candidates; scene cloud cover < 10%. Join surface reflectance and cloud probability by system:index. |
| **Mask** | Cloud probability > 65 **and** CDI < −0.5; dilate twice using a 20 m circular kernel. Scale the 12 spectral bands by 0.0001. |
| **Composite + fill** | Monthly median and valid B4 observation frequency. Fill B4 gaps in months with data using masked images from M−2, M−1 and M+1. |
| **Export** | Months assessed complete: 12 spectral bands, frequency and fill_source (0 original, 1 filled, 2 still masked), Float64, 10 m, EPSG:32638, to Drive. |

> **Ordering caveat:** candidates are sorted by increasing time distance, but Earth Engine’s mosaic prioritizes the last valid image. The script can select the **most distant**, rather than the closest, available candidate. See the [mosaic documentation](https://developers.google.com/earth-engine/apidocs/ee-imagecollection-mosaic).

### Understand the output

The exported `fill_source` band explains where each pixel came from. The script creates export tasks only for months it assesses as complete, so inspect masks separately as described below.

![Fill source guide: zero is original, one is filled from another month, and two is still masked](assets/fill_source_guide.svg)

## 🏘️ Open Buildings + Sentinel-2

**[S2OpenBuildingv3.js](S2OpenBuildingv3.js)** turns building outlines into a simple 0/1 map and exports it with a Sentinel-2 image of the same area. The outlines come from approximately 50 cm imagery. Moving to a 10 m grid is **spatial coarsening**, so small buildings may be lost.

![Open Buildings and Sentinel-2 workflow: confidence-filtered footprints become a 10 m label while Sentinel-2 scenes become a median composite](assets/openbuilding_workflow.svg)

| Branch | Implemented method | Drive output |
|---|---|---|
| **Buildings** | Confidence ≥ 0.75 → first confidence raster → reproject at 10 m → threshold and fill masked pixels with zero. | Binary label, 0 / 1 |
| **Sentinel-2** | May 2023 scenes, cloud cover ≤ 14% → scale B bands by 0.0001 → median → clip. | Reflectance composite |

Both exports use nominal 10 m scale and EPSG:4326. A common pixel transform and exact temporal correspondence are **not** specified; verify alignment and dates before using the files as paired training data. The script does not calculate building-area fractions or guarantee that every intersecting footprint is represented.

### 📍 A real Open Buildings example

<p align="center">
  <img src="https://developers.google.com/earth-engine/datasets/images/GOOGLE/GOOGLE_Research_open-buildings_v3_polygons_sample.png" alt="Google Earth Engine catalog visualization of Open Buildings V3 polygons" width="76%"><br>
  <sub>Actual V3 catalog visualization, not an output of this script. Source: <a href="https://developers.google.com/earth-engine/datasets/catalog/GOOGLE_Research_open-buildings_v3_polygons">Google Earth Engine Data Catalog</a>; data © Google, CC BY 4.0.</sub>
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

### 🏙️ Building predictions on real imagery

<p align="center">
  <img src="assets/figure17_qualitative_results.webp" alt="Building predictions shown in green on satellite images in different landscapes" width="94%"><br>
  <sub>Original qualitative-results figure from <a href="https://github.com/MehdiGolkarAmoli/Sen2DINOv3/blob/main/assets/figure17_qualitative_results.webp">Sen2DINOv3</a>, by Mehdi Golkar Amoli, Mahdi Hasanlou and Mahdi Panahi. Green overlays are research-model predictions; they are not outputs of the Earth Engine scripts or verified building footprints.</sub>
</p>

## 🚀 Get started

![Steps to run a workflow: open Earth Engine, choose an area, set options, then run and review](assets/get_started.svg)

1. [Register for Earth Engine](https://developers.google.com/earth-engine/guides/access) and open the [Code Editor](https://code.earthengine.google.com/) with an enabled Cloud project.
2. Copy a script into the editor. Import an AOI named **table** for the cloud workflow, or draw/import **geometry** for the building workflow.
3. In your working copy, adjust dates, thresholds, export descriptions, folder and CRS. Use month-aligned dates for the cloud script; the end date is exclusive.
4. Run the script, inspect the Console and map layers, then start exports in the **Tasks** tab. Inspect raster masks, coverage and grid alignment after download.

## ⚠️ Technical limitations

- **Clouds and shadows:** the AND condition is restrictive; SCL is unused and no explicit shadow mask is implemented. The [CDI API](https://developers.google.com/earth-engine/apidocs/ee-algorithms-sentinel2-cdi) describes Level-1C input, while the script supplies Level-2A surface reflectance; validate suitability. Missing joins or empty collections can cause errors.
- **Gap filling and completeness:** the mosaic ordering is described above. Months without input scenes are omitted. Frequency and completeness checks use B4, so they do not guarantee all bands are valid; independently inspect masks and export coverage.
- **Building labels:** confidence filtering can omit buildings; zeros are not confirmed non-buildings. Labels are model-derived. Neither exact grid alignment nor temporal matching is implemented. Coarser native Sentinel-2 bands do not gain detail from a 10 m export.
- **Reproducibility:** choose an appropriate CRS and review thresholds, source coverage, processing limits and imagery dates. The scripts do not train models or evaluate accuracy against independent reference data.

## 📚 References

- Google Earth Engine: [Sentinel-2 harmonized surface reflectance](https://developers.google.com/earth-engine/datasets/catalog/COPERNICUS_S2_SR_HARMONIZED), [Sentinel-2 cloud probability](https://developers.google.com/earth-engine/datasets/catalog/COPERNICUS_S2_CLOUD_PROBABILITY) and [CDI algorithm](https://developers.google.com/earth-engine/apidocs/ee-algorithms-sentinel2-cdi).
- Google Research: [Open Buildings V3 catalog and terms](https://developers.google.com/earth-engine/datasets/catalog/GOOGLE_Research_open-buildings_v3_polygons); Sirko et al., [Continental-scale building detection from high resolution satellite imagery](https://arxiv.org/abs/2107.12283), 2021. Open Buildings data are licensed under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/).
- Golkar Amoli, Hasanlou and Panahi: [Sen2DINOv3 and S12OpenBuilding](https://github.com/MehdiGolkarAmoli/Sen2DINOv3).
- Copernicus Sentinel data and European Space Agency; Google Earth Engine platform and dataset providers.
