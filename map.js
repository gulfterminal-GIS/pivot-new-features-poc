/**
 * Satellite Image Viewer - Map Module
 * Integrates with satellite_processor.js
 */

// =============================================
// Configuration
// =============================================
const MAP_CONFIG = {
    // Valley Sons Farms location (extracted from Google Maps URL)
    defaultCenter: [27.0625, 28.3952], // [lat, lng]
    defaultZoom: 13,
    minZoom: 5,
    maxZoom: 18,
    
    // Tile layers
    baseLayers: {
        satellite: {
            url: 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
            name: 'صور الأقمار الصناعية',
            attribution: 'Esri'
        },
        streets: {
            url: 'https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png',
            name: 'خريطة الشوارع',
            attribution: '© OpenStreetMap'
        },
        terrain: {
            url: 'https://stamen-tiles.a.ssl.fastly.net/terrain/{z}/{x}/{y}.png',
            name: 'التضاريس',
            attribution: 'Stamen Design'
        }
    }
};

// Index descriptions in Arabic
const INDEX_DESCRIPTIONS = {
    truecolor: 'عرض الألوان الطبيعية للمنطقة كما تظهر من الفضاء',
    ndvi: 'يقيس صحة النباتات والغطاء النباتي (القيم العالية = نباتات صحية)',
    ndwi: 'يكشف عن وجود المياه والمحتوى المائي في التربة',
    ndmi: 'يقيس مستوى الرطوبة في النباتات والتربة',
    savi: 'مؤشر محسن للنباتات يأخذ في الاعتبار تأثير التربة',
    mcari: 'يقيس محتوى الكلوروفيل في أوراق النباتات',
    ndsi: 'يكشف عن الثلوج والجليد على سطح الأرض',
    lwci: 'يقيس محتوى الماء في أوراق النباتات'
};

// =============================================
// Global Variables
// =============================================
let map = null;
let drawnItems = null;
let currentDrawingTool = null;
let datePicker = null;
let currentLanguage = 'ar';
let currentTheme = 'light';

// Store current results for download
let currentResults = null;
let currentOriginalImage = null;


// Center point drawing
let pendingCenterLatLng = null;
let tempMarker = null;
const FEDDAN_TO_SQM = 4200.83;
const HECTARE_TO_SQM = 10000;


let currentTrueColorImage = null;

// =============================================
// Initialization
// =============================================
document.addEventListener('DOMContentLoaded', function() {
    initializeMap();
    initializeDrawingTools();
    initializeDatePicker();
    initializeEventListeners();
    initializeTheme();
    initializeMobilePanel(); // Add this line
    initializeCenterPointDrawing(); // Add this

    // In initializeEventListeners function, add:

document.getElementById('downloadTrueColor').addEventListener('click', function() {
    if (currentTrueColorImage) {
        const link = document.createElement('a');
        link.href = `data:image/png;base64,${currentTrueColorImage}`;
        const date = document.getElementById('dateSelector').value;
        link.download = `satellite_TrueColor_${date}.png`;
        link.click();
        showToast('جاري تحميل صورة الألوان الطبيعية...', 'success');
    }
});

document.getElementById('fullscreenTrueColor').addEventListener('click', function() {
    if (currentTrueColorImage) {
        const modalImg = document.getElementById('modalImage');
        modalImg.src = `data:image/png;base64,${currentTrueColorImage}`;
        document.getElementById('imageModal').classList.remove('hidden');
        document.getElementById('imageModal').classList.add('show');
    }
});


    console.log('🗺️ Map initialized successfully');
});

/**
 * Initialize Leaflet Map
 */
function initializeMap() {
    // Create map
    map = L.map('map', {
        center: MAP_CONFIG.defaultCenter,
        zoom: MAP_CONFIG.defaultZoom,
        minZoom: MAP_CONFIG.minZoom,
        maxZoom: MAP_CONFIG.maxZoom,
        zoomControl: false
    });
    
    // Add zoom control (top-left for RTL)
    L.control.zoom({
        position: 'topleft'
    }).addTo(map);
    
    // Add default tile layer (satellite)
    const defaultLayer = L.tileLayer(MAP_CONFIG.baseLayers.satellite.url, {
        attribution: MAP_CONFIG.baseLayers.satellite.attribution,
        maxZoom: MAP_CONFIG.maxZoom
    }).addTo(map);
    
    // Add layer control
    const baseLayers = {};
    Object.keys(MAP_CONFIG.baseLayers).forEach(key => {
        const layer = MAP_CONFIG.baseLayers[key];
        baseLayers[layer.name] = L.tileLayer(layer.url, {
            attribution: layer.attribution,
            maxZoom: MAP_CONFIG.maxZoom
        });
    });
    baseLayers[MAP_CONFIG.baseLayers.satellite.name] = defaultLayer;
    
    L.control.layers(baseLayers, null, {
        position: 'topleft',
        collapsed: true
    }).addTo(map);
    
    // Add scale control
    L.control.scale({
        position: 'bottomleft',
        metric: true,
        imperial: false
    }).addTo(map);
    
    // Initialize drawn items layer
    drawnItems = new L.FeatureGroup();
    map.addLayer(drawnItems);
    
    // Track mouse position
    map.on('mousemove', updateCoordinates);
    
    // Add attribution
    map.attributionControl.setPrefix('');
}

/**
 * Initialize Drawing Tools
 */
function initializeDrawingTools() {
    // Drawing options
    const drawingOptions = {
        shapeOptions: {
            color: '#2563eb',
            weight: 3,
            opacity: 1,
            fillOpacity: 0.1,
            fillColor: '#2563eb',
            className: 'drawing-shape'
        }
    };
    
    // Store draw handlers
    window.drawHandlers = {
        circle: new L.Draw.Circle(map, drawingOptions),
        polygon: new L.Draw.Polygon(map, drawingOptions),
        rectangle: new L.Draw.Rectangle(map, drawingOptions)
    };
    
    // Handle draw created event
    map.on(L.Draw.Event.CREATED, function(e) {
        const layer = e.layer;
        
        // Clear previous drawings
        drawnItems.clearLayers();
        
        // Add new layer
        drawnItems.addLayer(layer);
        
        // Enable load button
        document.getElementById('loadImageBtn').disabled = false;
        
        // Disable drawing mode
        resetDrawingTools();
        
        // Show toast
        showToast('تم رسم المنطقة بنجاح', 'success');
    });
    
    // Handle draw stop event
    map.on('draw:drawstop', function() {
        resetDrawingTools();
    });
}

/**
 * Initialize Date Picker
 */
function initializeDatePicker() {
    const today = new Date();
    const minDate = new Date('2015-06-23'); // Sentinel-2 launch date
    
    datePicker = flatpickr('#dateSelector', {
        locale: 'ar',
        dateFormat: 'Y-m-d',
        defaultDate: today,
        maxDate: today,
        minDate: minDate,
        disableMobile: true,
        onChange: function(selectedDates, dateStr) {
            console.log('📅 Date selected:', dateStr);
        }
    });
}

/**
 * Initialize Event Listeners
 */
function initializeEventListeners() {
    // Drawing tools
    document.getElementById('drawCircle').addEventListener('click', () => startDrawing('circle'));
    document.getElementById('drawPolygon').addEventListener('click', () => startDrawing('polygon'));
    document.getElementById('drawRectangle').addEventListener('click', () => startDrawing('rectangle'));
    
    // Control buttons
    document.getElementById('loadImageBtn').addEventListener('click', loadSatelliteImage);
    document.getElementById('clearShapeBtn').addEventListener('click', clearDrawing);
    
    // Panel controls
// Panel controls - make sure event fires
document.getElementById('collapseControl').addEventListener('click', function(e) {
    e.preventDefault();
    e.stopPropagation();
    toggleControlPanel();
});
    document.getElementById('closeResults').addEventListener('click', closeResultsPanel);
    

    // Image actions - Update download to show options
    document.getElementById('downloadImage').addEventListener('click', showDownloadOptions);
    document.getElementById('fullscreenImage').addEventListener('click', showFullscreenImage);
    document.getElementById('closeModal').addEventListener('click', closeModal);

    // Download modal
    document.getElementById('closeDownloadModal').addEventListener('click', closeDownloadModal);
    document.getElementById('downloadOriginal').addEventListener('click', downloadOriginalImage);
    document.getElementById('downloadCropped').addEventListener('click', downloadCroppedImage);


    // Close download modal on backdrop click
    document.getElementById('downloadModal').addEventListener('click', function(e) {
        if (e.target === this) closeDownloadModal();
    });


    // Index selector
    document.getElementById('indexSelector').addEventListener('change', function() {
        const description = INDEX_DESCRIPTIONS[this.value] || '';
        document.getElementById('indexDescription').textContent = description;
    });
    
    // Quick location
    document.getElementById('goToFarm').addEventListener('click', goToFarm);
    
    // Image actions
    document.getElementById('downloadImage').addEventListener('click', downloadCurrentImage);
    document.getElementById('fullscreenImage').addEventListener('click', showFullscreenImage);
    document.getElementById('closeModal').addEventListener('click', closeModal);
    
    // Theme toggle
    document.getElementById('themeToggle').addEventListener('click', toggleTheme);
    
    // Language toggle
    document.getElementById('languageToggle').addEventListener('click', toggleLanguage);
    
    // Modal close on backdrop click
    document.getElementById('imageModal').addEventListener('click', function(e) {
        if (e.target === this) closeModal();
    });
    
    // Keyboard shortcuts
    document.addEventListener('keydown', handleKeyboardShortcuts);
}

// =============================================
// Drawing Functions
// =============================================


/**
 * Initialize center point drawing mode
 */
function initializeCenterPointDrawing() {
    // Center point button click
    document.getElementById('drawCenterPoint').addEventListener('click', startCenterPointMode);
    
    // Modal tabs
    document.querySelectorAll('.radius-tab').forEach(tab => {
        tab.addEventListener('click', function() {
            document.querySelectorAll('.radius-tab').forEach(t => {
                t.classList.remove('active');
                t.style.background = 'transparent';
            });
            this.classList.add('active');
            this.style.background = 'var(--surface-color)';
            
            const type = this.dataset.type;
            document.getElementById('radiusInputGroup').style.display = type === 'radius' ? 'block' : 'none';
            document.getElementById('areaInputGroup').style.display = type === 'area' ? 'block' : 'none';
        });
    });
    
    // Area conversion (hectares <-> feddan)
    document.getElementById('modalHectares').addEventListener('input', function() {
        const ha = parseFloat(this.value);
        if (!isNaN(ha)) {
            document.getElementById('modalFeddan').value = (ha * HECTARE_TO_SQM / FEDDAN_TO_SQM).toFixed(2);
        }
    });
    
    document.getElementById('modalFeddan').addEventListener('input', function() {
        const fed = parseFloat(this.value);
        if (!isNaN(fed)) {
            document.getElementById('modalHectares').value = (fed * FEDDAN_TO_SQM / HECTARE_TO_SQM).toFixed(2);
        }
    });
    
    // Confirm button
    document.getElementById('confirmDrawCircle').addEventListener('click', confirmDrawCircleFromCenter);
    
    // Close modal
    document.getElementById('closeRadiusModal').addEventListener('click', closeRadiusModal);
    document.getElementById('radiusModal').addEventListener('click', function(e) {
        if (e.target === this) closeRadiusModal();
    });
}

/**
 * Start center point selection mode
 */
function startCenterPointMode() {
    resetDrawingTools();
    document.getElementById('drawCenterPoint').classList.add('active');
    
    // Change cursor
    document.getElementById('map').style.cursor = 'crosshair';
    
    // Show instruction toast
    showToast('انقر على الخريطة لتحديد مركز الدائرة', 'info');
    
    // Listen for map click
    map.once('click', onCenterSelected);
}

/**
 * Handle center point selection
 */
function onCenterSelected(e) {
    pendingCenterLatLng = e.latlng;
    
    // Reset cursor
    document.getElementById('map').style.cursor = '';
    document.getElementById('drawCenterPoint').classList.remove('active');
    
    // Add temporary marker
    if (tempMarker) {
        map.removeLayer(tempMarker);
    }
    tempMarker = L.circleMarker(pendingCenterLatLng, {
        radius: 8,
        color: '#2563eb',
        fillColor: '#2563eb',
        fillOpacity: 1,
        weight: 2
    }).addTo(map);
    
    // Show modal
    showRadiusModal();
}

/**
 * Show radius input modal
 */
function showRadiusModal() {
    const modal = document.getElementById('radiusModal');
    
    // Show coordinates
    document.getElementById('modalCoordsDisplay').innerHTML = `
        <strong>Lat:</strong> ${pendingCenterLatLng.lat.toFixed(6)} &nbsp;|&nbsp; 
        <strong>Lng:</strong> ${pendingCenterLatLng.lng.toFixed(6)}
    `;
    
    modal.classList.remove('hidden');
    setTimeout(() => modal.classList.add('show'), 10);
    
    // Focus radius input
    document.getElementById('modalRadius').focus();
}

/**
 * Close radius modal
 */
function closeRadiusModal() {
    const modal = document.getElementById('radiusModal');
    modal.classList.remove('show');
    setTimeout(() => modal.classList.add('hidden'), 300);
    
    // Clean up temp marker if no circle drawn
    if (tempMarker && drawnItems.getLayers().length === 0) {
        map.removeLayer(tempMarker);
        tempMarker = null;
        pendingCenterLatLng = null;
    }
}

/**
 * Confirm and draw circle from modal inputs
 */
function confirmDrawCircleFromCenter() {
    if (!pendingCenterLatLng) {
        showToast('يرجى تحديد المركز أولاً', 'warning');
        return;
    }
    
    let radius;
    
    // Check which input method is active
    const isRadiusMode = document.getElementById('radiusInputGroup').style.display !== 'none';
    
    if (isRadiusMode) {
        radius = parseFloat(document.getElementById('modalRadius').value);
        if (isNaN(radius) || radius < 10) {
            showToast('يرجى إدخال نصف قطر صحيح (10 متر على الأقل)', 'warning');
            return;
        }
    } else {
        const hectares = parseFloat(document.getElementById('modalHectares').value);
        const feddan = parseFloat(document.getElementById('modalFeddan').value);
        
        let areaSqm;
        if (!isNaN(hectares) && hectares > 0) {
            areaSqm = hectares * HECTARE_TO_SQM;
        } else if (!isNaN(feddan) && feddan > 0) {
            areaSqm = feddan * FEDDAN_TO_SQM;
        } else {
            showToast('يرجى إدخال مساحة صحيحة', 'warning');
            return;
        }
        
        // Calculate radius from area: A = πr² → r = √(A/π)
        radius = Math.sqrt(areaSqm / Math.PI);
    }
    
    // Remove temp marker
    if (tempMarker) {
        map.removeLayer(tempMarker);
        tempMarker = null;
    }
    
    // Clear previous drawings
    drawnItems.clearLayers();
    
    // Draw circle
    const circle = L.circle(pendingCenterLatLng, {
        radius: radius,
        color: '#2563eb',
        weight: 3,
        opacity: 1,
        fillOpacity: 0.1,
        fillColor: '#2563eb'
    });
    
    drawnItems.addLayer(circle);
    
    // Fit map to circle
    map.fitBounds(circle.getBounds(), { padding: [50, 50] });
    
    // Enable load button
    document.getElementById('loadImageBtn').disabled = false;
    
    // Close modal
    closeRadiusModal();
    
    // Calculate area for toast
    const areaSqm = Math.PI * radius * radius;
    const areaHa = (areaSqm / HECTARE_TO_SQM).toFixed(2);
    const areaFed = (areaSqm / FEDDAN_TO_SQM).toFixed(2);
    
    showToast(`تم رسم دائرة: ${areaHa} هكتار (${areaFed} فدان)`, 'success');
    
    // Reset
    pendingCenterLatLng = null;
}



/**
 * Handle mobile panel toggle
 */
function initializeMobilePanel() {
    const panel = document.getElementById('controlPanel');
    const header = panel.querySelector('.panel-header');
    
    header.addEventListener('click', function(e) {
        // Only on mobile and if not clicking the collapse button
        if (window.innerWidth <= 768 && !e.target.closest('.btn-collapse')) {
            panel.classList.toggle('expanded');
        }
    });
}


/**
 * Start drawing with specified tool
 */
function startDrawing(toolType) {
    // Reset all tool buttons
    resetDrawingTools();
    
    // Activate selected tool
    const btn = document.getElementById(`draw${toolType.charAt(0).toUpperCase() + toolType.slice(1)}`);
    btn.classList.add('active');
    
    // Enable drawing
    if (window.drawHandlers[toolType]) {
        currentDrawingTool = toolType;
        window.drawHandlers[toolType].enable();
    }
}

/**
 * Reset drawing tools state
 */
function resetDrawingTools() {
    // Reset buttons
    document.querySelectorAll('.btn-tool').forEach(btn => btn.classList.remove('active'));
    
    // Disable all handlers
    Object.values(window.drawHandlers).forEach(handler => handler.disable());
    
    currentDrawingTool = null;
}

/**
 * Clear all drawings
 */
function clearDrawing() {
    drawnItems.clearLayers();
    document.getElementById('loadImageBtn').disabled = true;
    
    // Clear stored images
    currentResults = null;
    currentOriginalImage = null;
    
    // Remove image overlay from map
    map.eachLayer(layer => {
        if (layer instanceof L.ImageOverlay) {
            map.removeLayer(layer);
        }
    });
    
    hideResultsPanel();
    showToast('تم مسح الرسم', 'info');
}

// =============================================
// Satellite Image Functions
// =============================================

/**
 * Load satellite image for drawn area
 * Now loads both selected index AND true color
 */
async function loadSatelliteImage() {
    if (drawnItems.getLayers().length === 0) {
        showToast('يرجى رسم منطقة أولاً', 'warning');
        return;
    }

    const drawnLayer = drawnItems.getLayers()[0];
    const geometry = getGeometryFromLayer(drawnLayer);
    
    if (!geometry) {
        showToast('خطأ في قراءة المنطقة المرسومة', 'error');
        return;
    }

    const indexType = document.getElementById('indexSelector').value;
    const selectedDate = document.getElementById('dateSelector').value;

    const geoJSON = {
        type: "FeatureCollection",
        features: [{
            type: "Feature",
            id: "drawn_area_1",
            geometry: geometry,
            properties: { name: "المنطقة المحددة" }
        }]
    };

    console.log('📍 Processing area:', geoJSON);
    console.log('📊 Index:', indexType);
    console.log('📅 Date:', selectedDate);

    showLoading();

    try {
        // Request 1: Selected Index
        console.log(`🔄 Requesting ${indexType.toUpperCase()} image...`);
        const rawResults = await processSatelliteImagery(
            geoJSON,
            selectedDate,
            selectedDate,
            indexType
        );

        const formatted = formatFinalOutput(rawResults);
        formatted._rawResults = rawResults;
        currentResults = formatted;

        // Store original index image
        if (rawResults.polygonResults?.[0]?.dateResults) {
            const successResult = rawResults.polygonResults[0].dateResults.find(r => r.success && r.imageData);
            if (successResult) {
                currentOriginalImage = successResult.imageData;
                console.log('💾 Index image stored');
            }
        }

        // Request 2: True Color (if not already true color)
        currentTrueColorImage = null;
        if (indexType !== 'truecolor') {
            console.log('🔄 Requesting True Color image...');
            try {
                const trueColorResults = await processSatelliteImagery(
                    geoJSON,
                    selectedDate,
                    selectedDate,
                    'truecolor'
                );

                if (trueColorResults.polygonResults?.[0]?.dateResults) {
                    const tcResult = trueColorResults.polygonResults[0].dateResults.find(r => r.success && r.imageData);
                    if (tcResult) {
                        currentTrueColorImage = tcResult.imageData;
                        console.log('💾 True Color image stored');
                    }
                }
            } catch (tcError) {
                console.warn('⚠️ Could not load true color:', tcError.message);
            }
        } else {
            // If true color was selected, it's the same
            currentTrueColorImage = currentOriginalImage;
        }

        console.log('✅ Results:', formatted);

        // Display results
        displayResults(formatted, drawnLayer);

        showToast('تم تحميل الصورة بنجاح', 'success');

    } catch (error) {
        console.error('❌ Error loading satellite image:', error);
        showToast('خطأ في تحميل الصورة: ' + error.message, 'error');
    } finally {
        hideLoading();
    }
}

/**
 * Add image overlay to map - Version 2 with original image support
 */
function addImageOverlayToMapV2(formatted, drawnLayer) {
    // Remove previous overlay if exists
    map.eachLayer(layer => {
        if (layer instanceof L.ImageOverlay) {
            map.removeLayer(layer);
        }
    });
    
    // Get bounds from drawn layer
    const bounds = drawnLayer.getBounds();
    
    // Try to get original (uncropped) image from raw results
    let imageBase64 = null;
    
    if (formatted._rawResults && 
        formatted._rawResults.polygonResults && 
        formatted._rawResults.polygonResults[0] &&
        formatted._rawResults.polygonResults[0].dateResults) {
        
        const dateResults = formatted._rawResults.polygonResults[0].dateResults;
        const successfulResult = dateResults.find(r => r.success && r.imageData);
        
        if (successfulResult) {
            imageBase64 = successfulResult.imageData; // Original uncropped image
            console.log('📸 Using original uncropped image for overlay');
        }
    }
    
    // Fallback to cropped image if original not available
    if (!imageBase64 && formatted.pivots && formatted.pivots[0]) {
        imageBase64 = formatted.pivots[0].indexResults.croppedImage;
        console.log('📸 Using cropped image for overlay (fallback)');
    }
    
    if (!imageBase64) {
        console.warn('⚠️ No image data available for overlay');
        return;
    }
    
    // Create image overlay
    const imageUrl = `data:image/png;base64,${imageBase64}`;
    const imageOverlay = L.imageOverlay(imageUrl, bounds, {
        opacity: 0.85,
        interactive: true,
        className: 'satellite-overlay'
    }).addTo(map);
    
    // Fit map to bounds with padding
    map.fitBounds(bounds, { 
        padding: [50, 50],
        maxZoom: 16 
    });
    
    return imageOverlay;
}



/**
 * Get geometry from Leaflet layer
 */
function getGeometryFromLayer(layer) {
    if (layer instanceof L.Circle) {
        // Convert circle to polygon (64 points)
        const center = layer.getLatLng();
        const radius = layer.getRadius();
        const points = 64;
        const coordinates = [[]];
        
        for (let i = 0; i < points; i++) {
            const angle = (i * 360) / points;
            const rad = (angle * Math.PI) / 180;
            const lat = center.lat + (radius / 111319.9) * Math.cos(rad);
            const lng = center.lng + (radius / (111319.9 * Math.cos(center.lat * Math.PI / 180))) * Math.sin(rad);
            coordinates[0].push([lng, lat]);
        }
        coordinates[0].push(coordinates[0][0]); // Close polygon
        
        return {
            type: "Polygon",
            coordinates: coordinates
        };
        
    } else if (layer instanceof L.Polygon || layer instanceof L.Rectangle) {
        return layer.toGeoJSON().geometry;
    }
    
    return null;
}

/**
 * Display results in the results panel
 */
function displayResults(formatted, drawnLayer) {
    if (!formatted.pivots || formatted.pivots.length === 0) {
        showToast('لا توجد نتائج للعرض', 'warning');
        return;
    }
    
    const pivot = formatted.pivots[0];
    const results = pivot.indexResults;
    
    // Check for error
    if (results.error) {
        showToast('خطأ: ' + results.error, 'error');
        return;
    }
    
    // // Display satellite image in panel (use cropped circular image for preview)
    // if (results.croppedImage) {
    //     const imgElement = document.getElementById('satelliteImage');
    //     imgElement.src = `data:image/png;base64,${results.croppedImage}`;
    //     imgElement.dataset.base64 = results.croppedImage;
    // }
    
    // Display satellite image - use ORIGINAL image, not cropped
    if (currentOriginalImage) {
        const imgElement = document.getElementById('satelliteImage');
        imgElement.src = `data:image/png;base64,${currentOriginalImage}`;
        imgElement.dataset.base64 = currentOriginalImage;
    }


    // In displayResults function, add:

// Update index image title
const indexNames = {
    ndvi: 'NDVI', ndwi: 'NDWI', ndmi: 'NDMI',
    savi: 'SAVI', mcari: 'MCARI', ndsi: 'NDSI',
    lwci: 'LWCI', truecolor: 'True Color'
};
document.getElementById('indexImageTitle').textContent = 
    indexNames[formatted.processMetadata.indexType.toLowerCase()] || formatted.processMetadata.indexType;

// Display index image
if (currentOriginalImage) {
    document.getElementById('satelliteImage').src = `data:image/png;base64,${currentOriginalImage}`;
}

// Display true color image
const trueColorBox = document.getElementById('trueColorBox');
if (currentTrueColorImage && formatted.processMetadata.indexType.toLowerCase() !== 'truecolor') {
    document.getElementById('trueColorImage').src = `data:image/png;base64,${currentTrueColorImage}`;
    trueColorBox.style.display = 'block';
} else {
    trueColorBox.style.display = 'none';
}


    
    // Add image overlay to map (use original bounding box image)
    addImageOverlayToMapV2(formatted, drawnLayer);
    
    // Display metadata
    displayMetadata(results);
    
    // Display health assessment
    displayHealthAssessment(results.healthAssessment);
    
    // Display category breakdown
    displayCategoryBreakdown(results.areaAnalysis);
    
    // Display legend
    displayLegend(formatted.processMetadata.indexType);
    
    // Show results panel
    showResultsPanel();
}

/**
 * Display metadata with Feddan area
 */
function displayMetadata(results) {
    const container = document.getElementById('metadataContent');
    
    // Calculate feddan
    const sqm = results.totalPivotArea?.squareMeters || 0;
    const hectares = results.totalPivotArea?.hectares || 0;
    const feddan = (sqm / 4200.83).toFixed(2);
    
    const indicators = [
        { label: 'تاريخ الصورة', value: results.imageDate || 'غير متوفر' },
        { label: 'تاريخ التحليل', value: results.analysisDate || 'غير متوفر' },
        { label: 'قيمة المؤشر', value: results.indexValue?.toFixed(4) || 'غير متوفر' },
        { label: 'المساحة (هكتار)', value: hectares.toFixed(2) },
        { label: 'المساحة (فدان)', value: feddan },
        { label: 'نسبة السحب', value: results.metadata?.cloudCoverage ? `${results.metadata.cloudCoverage.toFixed(1)}%` : 'غير متوفر' },
        { label: 'مصدر البيانات', value: results.metadata?.dataSource || 'Sentinel-2' }
    ];

    // AndroidBridge.sendIndicatorsToApp(JSON.stringify(indicators));

    container.innerHTML = indicators.map(item => `
        <div class="metadata-item">
            <span class="label">${item.label}</span>
            <span class="value">${item.value}</span>
        </div>
    `).join('');
}

/**
 * Display health assessment
 */
function displayHealthAssessment(health) {
    const container = document.getElementById('healthAssessment');
    
    if (!health) {
        container.innerHTML = '<p>لا يوجد تقييم متاح</p>';
        container.className = 'health-card';
        return;
    }
    
    container.className = `health-card ${health.level}`;
    container.innerHTML = `
        <div class="health-level">${health.level_ar || health.level}</div>
        <div class="health-description">${health.description_ar || health.description}</div>
        ${health.action_required_ar ? `
            <div class="health-action">
                <i class="fas fa-lightbulb"></i>
                ${health.action_required_ar}
            </div>
        ` : ''}
    `;
}

/**
 * Display category breakdown
 */
function displayCategoryBreakdown(areaAnalysis) {
    const container = document.getElementById('categoryBreakdown');
    
    if (!areaAnalysis || !areaAnalysis.categoryBreakdown || areaAnalysis.categoryBreakdown.length === 0) {
        container.innerHTML = '<p>لا توجد بيانات الفئات</p>';
        return;
    }
    
    container.innerHTML = areaAnalysis.categoryBreakdown.map(cat => `
        <div class="category-item">
            <div class="category-color" style="background-color: ${cat.color || '#808080'}"></div>
            <div class="category-info">
                <div class="category-name">${cat.category_ar || cat.category}</div>
                <div class="category-bar">
                    <div class="category-bar-fill" style="width: ${cat.percentage}%; background-color: ${cat.color || '#808080'}"></div>
                </div>
            </div>
            <div class="category-percentage">${cat.percentage}%</div>
        </div>
    `).join('');
}

/**
 * Display color legend based on index type
 * Using official Sentinel Hub color scales
 */
function displayLegend(indexType) {
    const container = document.getElementById('colorLegend');
    
    // Official legends with exact color codes
    const legends = {
        NDVI: [
            { color: '#004400', label: 'نباتات كثيفة جداً', range: '0.6 < NDVI ≤ 1.0' },
            { color: '#0f540a', label: 'نباتات كثيفة', range: '0.5 < NDVI ≤ 0.6' },
            { color: '#306d1c', label: 'نباتات جيدة', range: '0.4 < NDVI ≤ 0.5' },
            { color: '#4f892d', label: 'نباتات متوسطة', range: '0.3 < NDVI ≤ 0.4' },
            { color: '#70a33f', label: 'نباتات خفيفة', range: '0.2 < NDVI ≤ 0.3' },
            { color: '#91bf51', label: 'نباتات قليلة', range: '0.1 < NDVI ≤ 0.2' },
            { color: '#ccc682', label: 'تربة/نباتات ضعيفة', range: '0 < NDVI ≤ 0.1' },
            { color: '#eaeaea', label: 'تربة جرداء', range: '-0.5 < NDVI ≤ 0' },
            { color: '#0c0c0c', label: 'مياه/ظلال', range: 'NDVI < -0.5' }
        ],
        NDWI: [
            { color: '#0000CC', label: 'مياه عميقة', range: 'NDWI > 0.5' },
            { color: '#0066FF', label: 'مياه سطحية', range: '0.3 < NDWI ≤ 0.5' },
            { color: '#66B3E6', label: 'رطوبة عالية', range: '0.1 < NDWI ≤ 0.3' },
            { color: '#CCFFFF', label: 'رطوبة متوسطة', range: '0 < NDWI ≤ 0.1' },
            { color: '#FFFFFF', label: 'جاف', range: '-0.2 < NDWI ≤ 0' },
            { color: '#90EE90', label: 'نباتات', range: '-0.5 < NDWI ≤ -0.2' },
            { color: '#008000', label: 'نباتات كثيفة', range: 'NDWI < -0.5' }
        ],
        NDMI: [
            { color: '#000080', label: 'رطوبة عالية جداً', range: 'NDMI > 0.6' },
            { color: '#0000FF', label: 'رطوبة عالية', range: '0.4 < NDMI ≤ 0.6' },
            { color: '#00FFFF', label: 'رطوبة جيدة', range: '0.2 < NDMI ≤ 0.4' },
            { color: '#FFFF00', label: 'رطوبة متوسطة', range: '0 < NDMI ≤ 0.2' },
            { color: '#FFA500', label: 'جفاف خفيف', range: '-0.2 < NDMI ≤ 0' },
            { color: '#FF0000', label: 'جفاف شديد', range: '-0.4 < NDMI ≤ -0.2' },
            { color: '#800000', label: 'جفاف حاد', range: 'NDMI < -0.4' }
        ],
        SAVI: [
            { color: '#004400', label: 'نباتات كثيفة جداً', range: 'SAVI > 0.6' },
            { color: '#0f540a', label: 'نباتات كثيفة', range: '0.5 < SAVI ≤ 0.6' },
            { color: '#306d1c', label: 'نباتات جيدة', range: '0.4 < SAVI ≤ 0.5' },
            { color: '#4f892d', label: 'نباتات متوسطة', range: '0.3 < SAVI ≤ 0.4' },
            { color: '#70a33f', label: 'نباتات خفيفة', range: '0.2 < SAVI ≤ 0.3' },
            { color: '#91bf51', label: 'نباتات قليلة', range: '0.1 < SAVI ≤ 0.2' },
            { color: '#ccc682', label: 'تربة', range: '0 < SAVI ≤ 0.1' },
            { color: '#eaeaea', label: 'تربة جرداء', range: 'SAVI ≤ 0' }
        ],
        MCARI: [
            { color: '#004400', label: 'كلوروفيل عالي جداً', range: 'MCARI > 0.5' },
            { color: '#306d1c', label: 'كلوروفيل عالي', range: '0.3 < MCARI ≤ 0.5' },
            { color: '#70a33f', label: 'كلوروفيل متوسط', range: '0.1 < MCARI ≤ 0.3' },
            { color: '#ccc682', label: 'كلوروفيل منخفض', range: '0 < MCARI ≤ 0.1' },
            { color: '#eaeaea', label: 'لا يوجد كلوروفيل', range: 'MCARI ≤ 0' }
        ],
        NDSI: [
            { color: '#FFFFFF', label: 'ثلج/جليد', range: 'NDSI > 0.42' },
            { color: '#E0E0E0', label: 'ثلج محتمل', range: '0.2 < NDSI ≤ 0.42' },
            { color: '#A0A0A0', label: 'سحب/ضباب', range: '0 < NDSI ≤ 0.2' },
            { color: '#808080', label: 'أسطح مختلطة', range: '-0.2 < NDSI ≤ 0' },
            { color: '#996633', label: 'تربة/صخور', range: 'NDSI < -0.2' }
        ],
        LWCI: [
            { color: '#f1eac8', label: 'محتوى مائي عالي', range: 'LWCI > -0.5' },
            { color: '#e8c8a0', label: 'محتوى مائي متوسط', range: '-1 < LWCI ≤ -0.5' },
            { color: '#d0587e', label: 'محتوى مائي منخفض', range: '-1.3 < LWCI ≤ -1' },
            { color: '#FFFFFF', label: 'إجهاد مائي', range: 'LWCI < -1.3' }
        ],
        TRUECOLOR: [
            { color: 'linear-gradient(90deg, #2563eb, #22c55e, #eab308, #996633)', label: 'ألوان طبيعية', range: 'RGB' }
        ]
    };
    
    const indexLegend = legends[indexType.toUpperCase()] || legends.NDVI;
    
    // Create gradient bar for NDVI (main use case)
    if (indexType.toUpperCase() === 'NDVI') {
        container.innerHTML = `
            <div class="legend-gradient-container">
                <div class="legend-gradient" style="background: linear-gradient(to left, 
                    #004400 0%, 
                    #0f540a 12.5%, 
                    #306d1c 25%, 
                    #4f892d 37.5%, 
                    #70a33f 50%, 
                    #91bf51 62.5%, 
                    #ccc682 75%, 
                    #eaeaea 87.5%, 
                    #0c0c0c 100%
                );"></div>
                <div class="legend-labels">
                    <span>1.0</span>
                    <span>0.5</span>
                    <span>0</span>
                    <span>-0.5</span>
                </div>
            </div>
            <div class="legend-items-detailed">
                ${indexLegend.map(item => `
                    <div class="legend-item-row">
                        <div class="legend-color-box" style="background: ${item.color}"></div>
                        <div class="legend-item-info">
                            <span class="legend-item-label">${item.label}</span>
                            <span class="legend-item-range">${item.range}</span>
                        </div>
                    </div>
                `).join('')}
            </div>
        `;
    } else {
        // Standard legend for other indices
        container.innerHTML = `
            <div class="legend-items-detailed">
                ${indexLegend.map(item => `
                    <div class="legend-item-row">
                        <div class="legend-color-box" style="background: ${item.color}"></div>
                        <div class="legend-item-info">
                            <span class="legend-item-label">${item.label}</span>
                            <span class="legend-item-range">${item.range}</span>
                        </div>
                    </div>
                `).join('')}
            </div>
        `;
    }
}

/**
 * Add image overlay to map
 */
function addImageOverlayToMap(base64Image, drawnLayer) {
    // Remove previous overlay if exists
    map.eachLayer(layer => {
        if (layer instanceof L.ImageOverlay) {
            map.removeLayer(layer);
        }
    });
    
    // Get bounds from drawn layer
    const bounds = drawnLayer.getBounds();
    
    // Create image overlay
    const imageUrl = `data:image/png;base64,${base64Image}`;
    const imageOverlay = L.imageOverlay(imageUrl, bounds, {
        opacity: 0.9,
        interactive: true
    }).addTo(map);
    
    // Fit map to bounds
    map.fitBounds(bounds, { padding: [50, 50] });
}

// =============================================
// UI Helper Functions
// =============================================

/**
 * Show loading overlay
 */
function showLoading() {
    document.getElementById('loadingOverlay').classList.remove('hidden');
}

/**
 * Hide loading overlay
 */
function hideLoading() {
    document.getElementById('loadingOverlay').classList.add('hidden');
}

/**
 * Show toast notification
 */
function showToast(message, type = 'info') {
    const toast = document.getElementById('toast');
    const icon = toast.querySelector('.toast-icon');
    const messageEl = toast.querySelector('.toast-message');
    
    // Set icon based on type
    const icons = {
        success: 'fas fa-check-circle',
        error: 'fas fa-times-circle',
        warning: 'fas fa-exclamation-triangle',
        info: 'fas fa-info-circle'
    };
    
    icon.className = `toast-icon ${icons[type] || icons.info}`;
    messageEl.textContent = message;
    
    // Set toast type
    toast.className = `toast ${type}`;
    
    // Show toast
    setTimeout(() => toast.classList.add('show'), 10);
    
    // Hide after 4 seconds
    setTimeout(() => {
        toast.classList.remove('show');
    }, 4000);
}

/**
 * Show results panel
 */
function showResultsPanel() {
    const panel = document.getElementById('resultsPanel');
    panel.classList.remove('hidden');
    
    // On mobile, expand the panel
    if (window.innerWidth <= 768) {
        panel.classList.add('expanded');
    }
}

/**
 * Hide results panel
 */
function hideResultsPanel() {
    const panel = document.getElementById('resultsPanel');
    panel.classList.add('hidden');
    panel.classList.remove('expanded');
}

/**
 * Close results panel
 */
function closeResultsPanel() {
    hideResultsPanel();
}

/**
 * Toggle control panel collapse
 */
function toggleControlPanel() {
    const panel = document.getElementById('controlPanel');
    const content = panel.querySelector('.panel-content');
    const btn = document.getElementById('collapseControl');
    const icon = btn.querySelector('i');
    
    const isCollapsed = panel.classList.toggle('collapsed');
    
    if (isCollapsed) {
        content.style.display = 'none';
        icon.classList.remove('fa-chevron-left');
        icon.classList.add('fa-chevron-right');
    } else {
        content.style.display = 'block';
        icon.classList.remove('fa-chevron-right');
        icon.classList.add('fa-chevron-left');
    }
}
/**
 * Update coordinates display
 */
function updateCoordinates(e) {
    const lat = e.latlng.lat.toFixed(6);
    const lng = e.latlng.lng.toFixed(6);
    
    document.getElementById('latDisplay').textContent = `خط العرض: ${lat}`;
    document.getElementById('lngDisplay').textContent = `خط الطول: ${lng}`;
}

/**
 * Go to Valley Sons Farm location
 */
function goToFarm() {
    map.setView(MAP_CONFIG.defaultCenter, MAP_CONFIG.defaultZoom, {
        animate: true,
        duration: 1
    });
    showToast('تم الانتقال إلى مزارع أبناء الوادي', 'info');
}

// =============================================
// Image Actions
// =============================================

/**
 * Download current satellite image
 * Downloads the original full bounding box image (same as displayed on map)
 */
function downloadCurrentImage() {
    // Use original image (matches map display)
    const base64 = currentOriginalImage;
    
    if (!base64) {
        showToast('لا توجد صورة للتحميل', 'warning');
        return;
    }
    
    const indexType = document.getElementById('indexSelector').value;
    const date = document.getElementById('dateSelector').value;
    
    // Get actual date from results if available
    let actualDate = date;
    if (currentResults && currentResults.pivots && currentResults.pivots[0]) {
        actualDate = currentResults.pivots[0].indexResults.imageDate || date;
    }
    
    const link = document.createElement('a');
    link.href = `data:image/png;base64,${base64}`;
    link.download = `satellite_${indexType.toUpperCase()}_${actualDate}.png`;
    link.click();
    
    showToast('جاري تحميل الصورة...', 'success');
}

/**
 * Show fullscreen image modal
 */
function showFullscreenImage() {
    const imgElement = document.getElementById('satelliteImage');
    const modalImg = document.getElementById('modalImage');
    const modalInfo = document.getElementById('modalInfo');
    const modal = document.getElementById('imageModal');
    
    if (!imgElement.src || imgElement.src === window.location.href) {
        showToast('لا توجد صورة للعرض', 'warning');
        return;
    }
    
    modalImg.src = imgElement.src;
    
    const indexType = document.getElementById('indexSelector').value;
    const date = document.getElementById('dateSelector').value;
    modalInfo.textContent = `${INDEX_DESCRIPTIONS[indexType]} - ${date}`;
    
    modal.classList.remove('hidden');
    setTimeout(() => modal.classList.add('show'), 10);
}

/**
 * Close modal
 */
function closeModal() {
    const modal = document.getElementById('imageModal');
    modal.classList.remove('show');
    setTimeout(() => modal.classList.add('hidden'), 300);
}



/**
 * Show download options modal
 */
function showDownloadOptions() {
    if (!currentOriginalImage && !currentResults) {
        showToast('لا توجد صورة للتحميل', 'warning');
        return;
    }
    
    const modal = document.getElementById('downloadModal');
    modal.classList.remove('hidden');
    setTimeout(() => modal.classList.add('show'), 10);
}

/**
 * Close download modal
 */
function closeDownloadModal() {
    const modal = document.getElementById('downloadModal');
    modal.classList.remove('show');
    setTimeout(() => modal.classList.add('hidden'), 300);
}

/**
 * Download original full image
 */
function downloadOriginalImage() {
    if (!currentOriginalImage) {
        showToast('الصورة الأصلية غير متوفرة', 'warning');
        return;
    }
    
    const indexType = document.getElementById('indexSelector').value;
    let actualDate = document.getElementById('dateSelector').value;
    
    if (currentResults && currentResults.pivots && currentResults.pivots[0]) {
        actualDate = currentResults.pivots[0].indexResults.imageDate || actualDate;
    }
    
    const link = document.createElement('a');
    link.href = `data:image/png;base64,${currentOriginalImage}`;
    link.download = `satellite_${indexType.toUpperCase()}_${actualDate}_full.png`;
    link.click();
    
    closeDownloadModal();
    showToast('جاري تحميل الصورة الكاملة...', 'success');
}

/**
 * Download cropped circular image
 */
function downloadCroppedImage() {
    let croppedImage = null;
    
    if (currentResults && currentResults.pivots && currentResults.pivots[0]) {
        croppedImage = currentResults.pivots[0].indexResults.croppedImage;
    }
    
    if (!croppedImage) {
        showToast('الصورة المقصوصة غير متوفرة', 'warning');
        return;
    }
    
    const indexType = document.getElementById('indexSelector').value;
    let actualDate = document.getElementById('dateSelector').value;
    
    if (currentResults.pivots[0].indexResults.imageDate) {
        actualDate = currentResults.pivots[0].indexResults.imageDate;
    }
    
    const link = document.createElement('a');
    link.href = `data:image/png;base64,${croppedImage}`;
    link.download = `satellite_${indexType.toUpperCase()}_${actualDate}_circular.png`;
    link.click();
    
    closeDownloadModal();
    showToast('جاري تحميل الصورة الدائرية...', 'success');
}


// =============================================
// Theme & Language
// =============================================

/**
 * Initialize theme from localStorage
 */
function initializeTheme() {
    const savedTheme = localStorage.getItem('theme') || 'light';
    setTheme(savedTheme);
}

/**
 * Toggle theme
 */
function toggleTheme() {
    const newTheme = currentTheme === 'light' ? 'dark' : 'light';
    setTheme(newTheme);
    localStorage.setItem('theme', newTheme);
}

/**
 * Set theme
 */
function setTheme(theme) {
    currentTheme = theme;
    document.documentElement.setAttribute('data-theme', theme);
    
    const icon = document.querySelector('#themeToggle i');
    icon.className = theme === 'light' ? 'fas fa-moon' : 'fas fa-sun';
}

/**
 * Toggle language
 */
function toggleLanguage() {
    currentLanguage = currentLanguage === 'ar' ? 'en' : 'ar';
    
    document.documentElement.lang = currentLanguage;
    document.documentElement.dir = currentLanguage === 'ar' ? 'rtl' : 'ltr';
    
    // Update texts (simplified - you can expand this)
    if (currentLanguage === 'en') {
        document.querySelector('.logo h1').textContent = 'Satellite Image Viewer';
        showToast('Language changed to English', 'info');
    } else {
        document.querySelector('.logo h1').textContent = 'عارض صور الأقمار الصناعية';
        showToast('تم تغيير اللغة إلى العربية', 'info');
    }
}

// =============================================
// Keyboard Shortcuts
// =============================================

/**
 * Handle keyboard shortcuts
 */
function handleKeyboardShortcuts(e) {
    // Escape - close modal or cancel drawing
    if (e.key === 'Escape') {
        closeModal();
        resetDrawingTools();
    }
    
    // Ctrl/Cmd + C - draw circle
    if ((e.ctrlKey || e.metaKey) && e.key === 'c') {
        e.preventDefault();
        startDrawing('circle');
    }
    
    // Ctrl/Cmd + P - draw polygon
    if ((e.ctrlKey || e.metaKey) && e.key === 'p') {
        e.preventDefault();
        startDrawing('polygon');
    }
    
    // Ctrl/Cmd + R - draw rectangle
    if ((e.ctrlKey || e.metaKey) && e.key === 'r') {
        e.preventDefault();
        startDrawing('rectangle');
    }
    
    // Ctrl/Cmd + Enter - load image
    if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
        e.preventDefault();
        loadSatelliteImage();
    }
    
    // Delete - clear drawing
    if (e.key === 'Delete') {
        clearDrawing();
    }
}

// =============================================
// Utility Functions
// =============================================

/**
 * Format number with Arabic numerals (optional)
 */
function formatNumberArabic(num) {
    if (currentLanguage !== 'ar') return num.toString();
    
    const arabicNumerals = ['٠', '١', '٢', '٣', '٤', '٥', '٦', '٧', '٨', '٩'];
    return num.toString().replace(/\d/g, d => arabicNumerals[d]);
}

/**
 * Calculate area of drawn shape in hectares
 */
function calculateDrawnArea(layer) {
    if (layer instanceof L.Circle) {
        const radius = layer.getRadius();
        const areaSquareMeters = Math.PI * radius * radius;
        return (areaSquareMeters / 10000).toFixed(2);
    } else if (layer instanceof L.Polygon || layer instanceof L.Rectangle) {
        const latlngs = layer.getLatLngs()[0];
        let area = 0;
        
        for (let i = 0; i < latlngs.length; i++) {
            const j = (i + 1) % latlngs.length;
            area += latlngs[i].lng * latlngs[j].lat;
            area -= latlngs[j].lng * latlngs[i].lat;
        }
        
        area = Math.abs(area) / 2;
        const squareMeters = area * (111320 * 111320);
        return (squareMeters / 10000).toFixed(2);
    }
    
    return 0;
}

// =============================================
// Export for external use
// =============================================
window.SatelliteMapViewer = {
    map,
    loadSatelliteImage,
    clearDrawing,
    showToast,
    goToFarm
};

console.log('🚀 Satellite Map Viewer Ready');
console.log('📌 Keyboard shortcuts:');
console.log('   Ctrl+C: Draw Circle');
console.log('   Ctrl+P: Draw Polygon');
console.log('   Ctrl+R: Draw Rectangle');
console.log('   Ctrl+Enter: Load Image');
console.log('   Delete: Clear Drawing');
console.log('   Escape: Cancel/Close');