var aoi = table;
Map.centerObject(aoi, 11);

var startDate = '2024-01-01';  
var endDate = '2025-01-01';    

// ============================================================================
// SECTION 1: CALCULATE NUMBER OF MONTHS
// ============================================================================

var startDateEE = ee.Date(startDate);
var endDateEE = ee.Date(endDate);

var startYear = startDateEE.get('year');
var startMonth = startDateEE.get('month');
var endYear = endDateEE.get('year');
var endMonth = endDateEE.get('month');

var numMonths = endYear.subtract(startYear).multiply(12).add(endMonth.subtract(startMonth));

// ============================================================================
// SECTION 2: DATA PREPARATION
// ============================================================================

// Extended date range for gap-filling (2 months before, 1 month after)
var extendedStartDate = startDateEE.advance(-2, 'month');
var extendedEndDate = endDateEE.advance(1, 'month');

var s2SR = ee.ImageCollection('COPERNICUS/S2_SR_HARMONIZED')
  .filterBounds(aoi)
  .filterDate(extendedStartDate, extendedEndDate)
  .filter(ee.Filter.lt('CLOUDY_PIXEL_PERCENTAGE', 10))
  .select(['B1','B2','B3','B4','B5','B6','B7','B8','B8A','B9','B11','B12','SCL']);

var s2CloudProb = ee.ImageCollection('COPERNICUS/S2_CLOUD_PROBABILITY')
  .filterBounds(aoi)
  .filterDate(extendedStartDate, extendedEndDate);

function indexJoin(collectionA, collectionB, propertyName) {
  var joined = ee.ImageCollection(
    ee.Join.saveFirst(propertyName).apply({
      primary: collectionA,
      secondary: collectionB,
      condition: ee.Filter.equals({
        leftField: 'system:index',
        rightField: 'system:index'
      })
    })
  );
  return joined.map(function(img) {
    return img.addBands(ee.Image(img.get(propertyName)));
  });
}

var s2Joined = indexJoin(s2SR, s2CloudProb, 'cloud_probability');

// ============================================================================
// SECTION 3: CLOUD MASKING FUNCTION
// ============================================================================

var spectralBands = ['B1', 'B2', 'B3', 'B4', 'B5', 'B6', 'B7', 'B8', 'B8A', 'B9', 'B11', 'B12'];

function maskCloudAndShadow(img) {
  var cloudProb = img.select('probability');
  var cdi = ee.Algorithms.Sentinel2.CDI(img);
  
  var iscloud = cloudProb.gt(65).and(cdi.lt(-0.5));
  var kernel = ee.Kernel.circle({radius: 20, units: 'meters'});
  var cloudDilated = iscloud.focal_max({kernel: kernel, iterations: 2});
  var masked = img.updateMask(cloudDilated.not());
  
  var scaled = masked.select(spectralBands)
    .multiply(0.0001)
    .clip(aoi);
  
  return scaled.copyProperties(img, ['system:time_start']);
}

var cloudFreeCollection = s2Joined.map(maskCloudAndShadow);

// ============================================================================
// SECTION 4: CREATE MONTHLY COMPOSITES
// ============================================================================

var createMonthlyCompositeWithFrequency = function(collection, start, count) {
  var sequence = ee.List.sequence(0, ee.Number(count).subtract(1));
  var origin = ee.Date(start);
  
  var emptyImage = ee.Image.constant(ee.List.repeat(0, spectralBands.length))
    .rename(spectralBands)
    .toFloat()
    .updateMask(ee.Image.constant(0));
  
  var composite = sequence.map(function(i) {
    i = ee.Number(i);
    var monthStart = origin.advance(i, 'month');
    var monthEnd = origin.advance(i.add(1), 'month');
    
    var monthlyImages = collection.filterDate(monthStart, monthEnd);
    var imageCount = monthlyImages.size();
    
    var frequencyMap = ee.Image(ee.Algorithms.If(
      imageCount.gt(0),
      monthlyImages.map(function(img) {
        return ee.Image(1)
          .updateMask(img.select('B4').mask())
          .unmask(0)
          .toInt();
      }).sum().toInt(),
      ee.Image.constant(0).toInt().clip(aoi)
    )).rename('frequency');
    
    var monthlyComposite = ee.Image(ee.Algorithms.If(
      imageCount.gt(0),
      monthlyImages.median(),
      emptyImage.clip(aoi)
    ));
    
    var validityMask = frequencyMap.gt(0).rename('validity_mask');
    
    var maskedPixelCount = ee.Algorithms.If(
      imageCount.gt(0),
      frequencyMap.eq(0).reduceRegion({
        reducer: ee.Reducer.sum(),
        geometry: aoi,
        scale: 10,
        maxPixels: 1e13
      }).get('frequency'),
      0
    );
    
    // Calculate middle of the month (for time distance calculation)
    var monthMiddle = monthStart.advance(15, 'day');
    
    var result = monthlyComposite
      .addBands(frequencyMap)
      .addBands(validityMask)
      .set('system:time_start', monthStart.millis())
      .set('system:time_end', monthEnd.millis())
      .set('month_middle', monthMiddle.millis())
      .set('month_index', i)
      .set('month_name', monthStart.format('YYYY-MM'))
      .set('image_count', imageCount)
      .set('has_data', imageCount.gt(0))
      .set('masked_pixel_count', maskedPixelCount);
    
    return result;
  });
  
  return ee.ImageCollection(composite);
};

var monthlyCloudFree = createMonthlyCompositeWithFrequency(
  cloudFreeCollection,
  startDate,
  numMonths
);

// ============================================================================
// SECTION 5: IDENTIFY MONTHS STATUS
// ============================================================================

var monthlyList = monthlyCloudFree.toList(numMonths);
var monthIndices = ee.List.sequence(0, numMonths.subtract(1));

var monthsWithData = monthIndices.map(function(i) {
  var img = ee.Image(monthlyList.get(i));
  var hasData = img.get('has_data');
  return ee.Algorithms.If(hasData, i, null);
}).removeAll([null]);

var monthsWithoutData = monthIndices.map(function(i) {
  var img = ee.Image(monthlyList.get(i));
  var hasData = img.get('has_data');
  return ee.Algorithms.If(hasData, null, i);
}).removeAll([null]);

var monthsNeedingGapFill = monthIndices.map(function(i) {
  var img = ee.Image(monthlyList.get(i));
  var hasData = ee.Number(img.get('has_data'));
  var maskedCount = ee.Number(img.get('masked_pixel_count'));
  var needsGapFill = hasData.and(maskedCount.gt(0));
  return ee.Algorithms.If(needsGapFill, i, null);
}).removeAll([null]);

var monthsComplete = monthIndices.map(function(i) {
  var img = ee.Image(monthlyList.get(i));
  var hasData = ee.Number(img.get('has_data'));
  var maskedCount = ee.Number(img.get('masked_pixel_count'));
  var isComplete = hasData.and(maskedCount.eq(0));
  return ee.Algorithms.If(isComplete, i, null);
}).removeAll([null]);

var numMonthsNeedingGapFill = monthsNeedingGapFill.size();
var numMonthsWithData = monthsWithData.size();

// ============================================================================
// SECTION 6: PIXEL STATISTICS BEFORE GAP-FILLING
// ============================================================================

print('═══════════════════════════════════════════════════════════════');
print('                    GAP-FILLING REPORT');
print('═══════════════════════════════════════════════════════════════');
print('');
print('Date Range:', startDate, 'to', endDate);
print('Total Months:', numMonths);
print('Months with Data:', numMonthsWithData);
print('Months Needing Gap-Fill:', numMonthsNeedingGapFill);
print('Months Already Complete:', monthsComplete.size());
print('');
print('Strategy: CLOSEST TIME INTERVAL (M-1, M+1, M-2)');
print('  - Collect cloud-free images from 3 months');
print('  - Sort by time distance from middle of current month');
print('  - Use closest cloud-free pixel first');
print('');
print('───────────────────────────────────────────────────────────────');
print('          PIXEL STATISTICS BEFORE GAP-FILLING');
print('───────────────────────────────────────────────────────────────');

var pixelStatsFc = ee.FeatureCollection(
  monthsWithData.map(function(i) {
    var img = ee.Image(monthlyList.get(i));
    var monthName = img.get('month_name');
    var frequency = img.select('frequency');
    
    var validPixels = frequency.gt(0);
    var maskedPixels = frequency.eq(0);
    
    var pixelStats = ee.Image.cat([
      validPixels.rename('valid'),
      maskedPixels.rename('masked')
    ]).reduceRegion({
      reducer: ee.Reducer.sum(),
      geometry: aoi,
      scale: 10,
      maxPixels: 1e13
    });
    
    var validCount = ee.Number(pixelStats.get('valid')).round();
    var maskedCount = ee.Number(pixelStats.get('masked')).round();
    var totalCount = validCount.add(maskedCount);
    var maskPercentage = ee.Number(ee.Algorithms.If(
      totalCount.gt(0),
      maskedCount.divide(totalCount).multiply(100),
      0
    ));
    
    return ee.Feature(null, {
      month_index: i,
      month_name: monthName,
      valid_pixels: validCount,
      masked_pixels: maskedCount,
      total_pixels: totalCount,
      mask_percentage: maskPercentage
    });
  })
);

// Server-side formatted output for before gap-filling
var beforeMonthNames = pixelStatsFc.aggregate_array('month_name');
var beforeValidCounts = pixelStatsFc.aggregate_array('valid_pixels');
var beforeMaskedCounts = pixelStatsFc.aggregate_array('masked_pixels');
var beforeMaskPercentages = pixelStatsFc.aggregate_array('mask_percentage');

var beforeStatsOutput = ee.List.sequence(0, numMonthsWithData.subtract(1)).map(function(idx) {
  idx = ee.Number(idx);
  var name = beforeMonthNames.get(idx);
  var valid = beforeValidCounts.get(idx);
  var masked = beforeMaskedCounts.get(idx);
  var maskPct = ee.Number(beforeMaskPercentages.get(idx));
  
  return ee.String('  ')
    .cat(ee.String(name))
    .cat('  |  Valid: ').cat(ee.Number(valid).format('%,d'))
    .cat('  |  Masked: ').cat(ee.Number(masked).format('%,d'))
    .cat('  (').cat(maskPct.format('%.2f')).cat('%)');
});

print(beforeStatsOutput);

// ============================================================================
// SECTION 7: CLOSEST TIME INTERVAL GAP-FILLING (M-1, M+1, M-2)
// ============================================================================

var origin = ee.Date(startDate);

/**
 * GAP-FILL using CLOSEST TIME INTERVAL strategy
 * 
 * 1. Collect all cloud-free images from M-1, M+1, M-2
 * 2. Calculate time distance from middle of current month
 * 3. Sort by absolute time distance (closest first)
 * 4. Mosaic: first valid pixel wins (closest in time)
 */
var gapFillMonthClosest = function(monthIndex) {
  monthIndex = ee.Number(monthIndex);
  
  var currentImg = ee.Image(monthlyList.get(monthIndex));
  var originalSpectral = currentImg.select(spectralBands);
  var frequency = currentImg.select('frequency');
  var validityMask = currentImg.select('validity_mask');
  
  var gapMask = frequency.eq(0);
  
  // Current month boundaries
  var currentMonthStart = origin.advance(monthIndex, 'month');
  var currentMonthEnd = origin.advance(monthIndex.add(1), 'month');
  
  // Middle of current month (for time distance calculation)
  var monthMiddle = currentMonthStart.advance(15, 'day');
  var monthMiddleMillis = monthMiddle.millis();
  
  // Define search ranges for M-1, M+1, M-2
  var m1PastStart = origin.advance(monthIndex.subtract(1), 'month');
  var m1PastEnd = currentMonthStart;
  
  var m1FutureStart = currentMonthEnd;
  var m1FutureEnd = origin.advance(monthIndex.add(2), 'month');
  
  var m2PastStart = origin.advance(monthIndex.subtract(2), 'month');
  var m2PastEnd = m1PastStart;
  
  // Empty image template
  var emptySpectral = ee.Image.constant(ee.List.repeat(0, spectralBands.length))
    .rename(spectralBands)
    .toFloat()
    .updateMask(ee.Image.constant(0))
    .clip(aoi);
  
  // Collect images from M-1
  var m1PastImages = cloudFreeCollection.filterDate(m1PastStart, m1PastEnd);
  
  // Collect images from M+1
  var m1FutureImages = cloudFreeCollection.filterDate(m1FutureStart, m1FutureEnd);
  
  // Collect images from M-2
  var m2PastImages = cloudFreeCollection.filterDate(m2PastStart, m2PastEnd);
  
  // Merge all images from M-1, M+1, M-2
  var allCandidateImages = m1PastImages.merge(m1FutureImages).merge(m2PastImages);
  
  // Add time distance property to each image
  var imagesWithDistance = allCandidateImages.map(function(img) {
    var imgTime = ee.Number(img.get('system:time_start'));
    // Absolute time distance from middle of current month
    var timeDiff = imgTime.subtract(monthMiddleMillis).abs();
    return img.set('time_distance', timeDiff);
  });
  
  // Sort by time distance (closest first)
  var sortedImages = imagesWithDistance.sort('time_distance', true);
  
  // Create mosaic: first valid pixel wins (closest in time)
  var closestMosaic = ee.Image(ee.Algorithms.If(
    sortedImages.size().gt(0),
    sortedImages.mosaic().select(spectralBands),
    emptySpectral
  ));
  
  var hasClosest = closestMosaic.select('B4').mask();
  
  // Apply gap-filling
  var fillFromClosest = gapMask.and(hasClosest);
  var stillMasked = gapMask.and(hasClosest.not());
  
  var filledSpectral = originalSpectral
    .unmask(closestMosaic.updateMask(fillFromClosest));
  
  // Fill source: 0 = original, 1 = filled from closest, 2 = still masked
  var fillSource = ee.Image.constant(0).clip(aoi).toInt8()
    .where(fillFromClosest, 1)
    .where(stillMasked, 2)
    .rename('fill_source');
  
  var newValidityMask = filledSpectral.select('B4').mask().rename('filled_validity_mask');
  
  // Store candidate image count for reporting
  var candidateCount = allCandidateImages.size();
  
  var result = filledSpectral
    .addBands(frequency)
    .addBands(validityMask)
    .addBands(newValidityMask)
    .addBands(fillSource)
    .set('gap_filled', true)
    .set('processed', true)
    .set('candidate_images', candidateCount)
    .copyProperties(currentImg, currentImg.propertyNames());
  
  return result;
};

var prepareCompleteMonth = function(monthIndex) {
  monthIndex = ee.Number(monthIndex);
  
  var currentImg = ee.Image(monthlyList.get(monthIndex));
  var frequency = currentImg.select('frequency');
  var validityMask = currentImg.select('validity_mask');
  
  var fillSource = ee.Image.constant(0).clip(aoi).toInt8().rename('fill_source');
  
  var result = currentImg.select(spectralBands)
    .addBands(frequency)
    .addBands(validityMask)
    .addBands(validityMask.rename('filled_validity_mask'))
    .addBands(fillSource)
    .set('gap_filled', false)
    .set('processed', true)
    .set('candidate_images', 0)
    .copyProperties(currentImg, currentImg.propertyNames());
  
  return result;
};

var createEmptyMonth = function(monthIndex) {
  monthIndex = ee.Number(monthIndex);
  
  var currentImg = ee.Image(monthlyList.get(monthIndex));
  
  var emptySpectral = ee.Image.constant(ee.List.repeat(0, spectralBands.length))
    .rename(spectralBands)
    .toFloat()
    .updateMask(ee.Image.constant(0))
    .clip(aoi);
  
  var frequency = ee.Image.constant(0).toInt().rename('frequency').clip(aoi);
  var validityMask = ee.Image.constant(0).toByte().rename('validity_mask').clip(aoi);
  var filledValidityMask = ee.Image.constant(0).toByte().rename('filled_validity_mask').clip(aoi);
  var fillSource = ee.Image.constant(-1).toInt8().rename('fill_source').clip(aoi);
  
  var result = emptySpectral
    .addBands(frequency)
    .addBands(validityMask)
    .addBands(filledValidityMask)
    .addBands(fillSource)
    .set('gap_filled', false)
    .set('processed', false)
    .set('has_data', false)
    .copyProperties(currentImg, ['system:time_start', 'system:time_end', 'month_index', 'month_name', 'image_count']);
  
  return result;
};

var processedMonthsList = monthIndices.map(function(i) {
  var img = ee.Image(monthlyList.get(i));
  var hasData = ee.Number(img.get('has_data'));
  var maskedCount = ee.Number(img.get('masked_pixel_count'));
  
  return ee.Algorithms.If(
    hasData.not(),
    createEmptyMonth(i),
    ee.Algorithms.If(
      maskedCount.gt(0),
      gapFillMonthClosest(i),
      prepareCompleteMonth(i)
    )
  );
});

var gapFilledCollection = ee.ImageCollection.fromImages(
  monthsWithData.map(function(i) {
    return ee.Image(processedMonthsList.get(i));
  })
);

// ============================================================================
// SECTION 8: FINAL STATUS AND EXPORT
// ============================================================================

print('');
print('───────────────────────────────────────────────────────────────');
print('                    PROCESSING COMPLETE');
print('───────────────────────────────────────────────────────────────');

// Convert processedMonthsList to proper ee.List
var processedMonthsListEE = ee.List(processedMonthsList);

// If no gap-filling was needed, use monthsComplete directly
// Otherwise, check processed images for still-masked pixels
var completeMonthIndices = ee.List(ee.Algorithms.If(
  numMonthsNeedingGapFill.eq(0),
  // All months were already complete - use monthsComplete
  monthsComplete,
  // Some months needed gap-filling - check which are now complete
  monthsWithData.map(function(i) {
    var img = ee.Image(processedMonthsListEE.get(i));
    var fillSource = img.select('fill_source');
    
    // Count still masked (fill_source = 2)
    var stillMaskedCount = fillSource.eq(2).reduceRegion({
      reducer: ee.Reducer.sum(),
      geometry: aoi,
      scale: 10,
      maxPixels: 1e13
    }).get('fill_source');
    stillMaskedCount = ee.Number(ee.Algorithms.If(
      ee.Algorithms.IsEqual(stillMaskedCount, null),
      0,
      stillMaskedCount
    )).round();
    
    // Return index if complete, null otherwise
    return ee.Algorithms.If(stillMaskedCount.eq(0), i, null);
  }).removeAll([null])
));

// Get month names for complete months
var completeMonthNames = completeMonthIndices.map(function(i) {
  var img = ee.Image(monthlyList.get(i));
  return img.get('month_name');
});

print('');
print('  ✓ COMPLETE MONTHS (0% masked - ready for export):');
print(completeMonthNames);

print('');
print('═══════════════════════════════════════════════════════════════');
print('Fill Source: 0=Original | 1=Filled (closest) | 2=Still Masked');
print('═══════════════════════════════════════════════════════════════');

// ============================================================================
// SECTION 9: VISUALIZATION
// ============================================================================

var visParams = {bands: ['B4', 'B3', 'B2'], min: 0, max: 0.35};
var fillSourcePalette = {min: 0, max: 2, palette: ['00ff00', '0066ff', 'ff0000']};

// ORIGINAL composites for ALL months with data
monthsWithData.evaluate(function(indices) {
  if (indices && indices.length > 0) {
    indices.forEach(function(idx) {
      var img = ee.Image(monthlyList.get(idx));
      img.get('month_name').evaluate(function(monthName) {
        Map.addLayer(
          img.select(['B4', 'B3', 'B2']),
          visParams,
          'Original: ' + monthName,
          false
        );
      });
    });
  }
});

// GAP-FILLED composites and FILL SOURCE for months that needed it
monthsNeedingGapFill.evaluate(function(gapFillIndices) {
  if (gapFillIndices && gapFillIndices.length > 0) {
    gapFillIndices.forEach(function(idx) {
      var img = ee.Image(processedMonthsListEE.get(idx));
      img.get('month_name').evaluate(function(monthName) {
        Map.addLayer(
          img.select(['B4', 'B3', 'B2']),
          visParams,
          'Gap-filled: ' + monthName,
          false
        );
        
        Map.addLayer(
          img.select('fill_source'),
          fillSourcePalette,
          'Fill source: ' + monthName,
          false
        );
      });
    });
  }
});

// ============================================================================
// SECTION 10: EXPORT ONLY COMPLETE MONTHS (0% masked)
// ============================================================================

// Export complete months
completeMonthIndices.evaluate(function(indices) {
  if (indices && indices.length > 0) {
    print('');
    print('───────────────────────────────────────────────────────────────');
    print('  EXPORTING ' + indices.length + ' COMPLETE MONTH(S)...');
    print('───────────────────────────────────────────────────────────────');
    
    indices.forEach(function(idx) {
      var img = ee.Image(processedMonthsListEE.get(idx));
      img.get('month_name').evaluate(function(monthName) {
        // Cast ALL bands to Double (Float64) for consistency
        var exportImg = img.select(spectralBands.concat(['frequency', 'fill_source'])).toDouble();
        
        Export.image.toDrive({
          image: exportImg,
          description: 'Complete_' + monthName,
          folder: 'S2_Complete_Months',
          fileNamePrefix: 'S2_Complete_' + monthName,
          region: aoi,
          scale: 10,
          maxPixels: 1e13,
          crs: 'EPSG:32638'
        });
      });
    });
  } else {
    print('');
    print('  ⚠ No complete months to export (all months still have masked pixels).');
  }
});
