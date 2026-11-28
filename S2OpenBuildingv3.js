// upload openBuildingV3 dataset
var t = ee.FeatureCollection('GOOGLE/Research/open-buildings/v3/polygons')

var t_065_070 = t.filter('confidence >= 0.65 && confidence < 0.7');
var t_070_075 = t.filter('confidence >= 0.7 && confidence<=0.75');
var t_gte_075 = t.filter('confidence >= 0.75');

// create a mask of 75%
var t_075_mask = t_gte_075
  .reduceToImage({
    properties: ['confidence'],
    reducer: ee.Reducer.first()
  }).clip(geometry)

var t_075_mask_reproject = t_075_mask.reproject(
  {crs: 'EPSG:4326',
    scale:10
  })
// convert to binary mask
var t_075_binary_mask = t_075_mask_reproject
  .gte(0.75)  // Convert mask region to 1
  .unmask(0);  // Set unmasked (outside) areas to 0


Map.addLayer(t_075_mask, {}, 't_75_50cm')  
Map.addLayer(t_075_mask_reproject, {}, 't_75_10m') 
Map.addLayer(t_075_binary_mask, {}, 't_75_10m_mask')

Map.addLayer(t_065_070, {color: 'FF0000'}, 'Buildings confidence [0.65; 0.7)', false);
Map.addLayer(t_070_075, {color: 'FFFF00'}, 'Buildings confidence [0.7; 0.75)', false);
Map.addLayer(t_gte_075, {color: '00FF00'}, 'Buildings confidence >= 0.75', false);
Map.centerObject(geometry, 10);  // Lagos, Nigeria
Map.setOptions('SATELLITE');


///// Sentinle-2 images
var S2 = ee.ImageCollection('COPERNICUS/S2_SR_HARMONIZED')
.filterBounds(geometry)
.filterDate('2023-05-1', '2023-06-01')
.filter(ee.Filter.lte('CLOUDY_PIXEL_PERCENTAGE', 14))
.map(function(img){
  var bands = img.select(['B.*']).multiply(0.0001)
  return bands.copyProperties(img, img.propertyNames())
}).median().clip(geometry)

print('S2', S2)
Map.addLayer(S2, {}, 'Sentinle-2', false)


Export.image.toDrive({
  image:S2,
  description:"S2_building_{your_location_name}", 
  folder:'Building',
  region: geometry,
  scale:10,
  crs:'EPSG:4326',
  maxPixels:1e13})

Export.image.toDrive({
  image:t_075_binary_mask,
  description:"mask_building_{your_location_name}", 
  folder:'Building',
  region: geometry,
  scale:10,
  crs:'EPSG:4326',
  maxPixels:1e13})

