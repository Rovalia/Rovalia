
var locations = [
];

var accesos = [
    [-33.41848, -70.6015,'D',""],
    [-33.41803, -70.60206,'D',""],
    [-33.418868, -70.602790,'aD',"Av. Luis Thayer Ojeda Sur"],
    [-33.418532, -70.601327,'aC',"Av. Tobalaba"],
    [-33.418078, -70.601944,'aB',"Av. Nueva Providencia"],
    [-33.418451, -70.602911,'aA',"Av. Luis Thayer Ojeda Norte"],
    [-33.41710, -70.60187,'aE',"Encomenderos"],
    [-33.41769, -70.60073,'aF',"Av. Apoquindo"],
];
var vectorSource = new ol.source.Vector({});
var vectorSource2 = new ol.source.Vector({});
for (i = 0; i < locations.length; i++) {
    var iconStyle = new ol.style.Style({
        image: new ol.style.Icon(/** @type {olx.style.IconOptions} */ ({
            anchor: [0.5, 40],
            anchorXUnits: 'fraction',
            anchorYUnits: 'pixels',
            src: '/images/icoGeo'+locations[i][3]+'.png'
        }))
    });
    var iconFeature = new ol.Feature({
            geometry: new  
                ol.geom.Point(ol.proj.fromLonLat([locations[i][2], locations[i][1]])),
        name: 'Paradero',
        caja: 'paraderoVer' + locations[i][3]
    });
    iconFeature.setStyle(iconStyle);
    vectorSource.addFeature(iconFeature);
}
for (i = 0; i < accesos.length; i++) {
    var iconStyle = new ol.style.Style({
        image: new ol.style.Icon(/** @type {olx.style.IconOptions} */ ({
            anchor: [0.5, 40],
            anchorXUnits: 'fraction',
            anchorYUnits: 'pixels',
            src: '/images/icoGeo'+accesos[i][2]+'.png'
        }))
    });
    var iconFeature = new ol.Feature({
            geometry: new  
            ol.geom.Point(ol.proj.fromLonLat([accesos[i][1], accesos[i][0]])),
            name: accesos[i][2],
            nombre: accesos[i][3]
    });
    iconFeature.setStyle(iconStyle);
    if (accesos[i][2]=="D"){
        vectorSource2.addFeature(iconFeature);
    }
    else{
        vectorSource.addFeature(iconFeature);
    }
}
var vectorLayer = new ol.layer.Vector({ source: vectorSource });
var vectorLayer2 = new ol.layer.Vector({ source: vectorSource2 });
var attribution = new ol.control.Attribution({
    collapsible: true,
});
var map = new ol.Map({
    target: 'mapaParaderos',
    controls: ol.control.defaults({
        zoom: true,
        attribution: false,
        rotate: false
    }).extend([attribution]),
    layers: [ new ol.layer.Tile({	source: new ol.source.OSM()}) , vectorLayer, vectorLayer2 ],
    view: new ol.View({
        center: ol.proj.fromLonLat([ -70.601384640,-33.418081382]),
        zoom: 18
    })
});
var element = document.getElementById('popup');
var popup = new ol.Overlay({
    element: element,
    positioning: 'bottom-center',
    stopEvent: false,
    offset: [0, -50]
});
map.addOverlay(popup);
map.on('click', function(evt) {
    var feature = map.forEachFeatureAtPixel(evt.pixel,
        function(feature) {
            return feature;
        });
    if (feature) {
        target = feature.get('caja');
        if (target){
            $(".paradero").hide();
            $("." + target).show();
            $(".fondoParaderos").show();
        }
    } else {
    }
});
var tooltipContainer = document.getElementById('tooltip');
var tooltipContent = document.getElementById('tooltip-content');

var tooltip = new ol.Overlay({
    element: tooltipContainer,
    autoPan: true,
    autoPanAnimation: {
    duration: 250
    }
});
map.addOverlay(tooltip);

var featureId = '';
map.on('pointermove', function(e) {
    if (e.dragging) {
        $(".paradero").hide();
        $(".fondoParaderos").hide();
        return;
    }
    var pixel = map.getEventPixel(e.originalEvent);
    var hit = map.hasFeatureAtPixel(pixel);
    map.getTargetElement().style.cursor = hit ? 'pointer' : '';
    var feature = map.forEachFeatureAtPixel(e.pixel, function(feature) {
        if (featureId == feature.get('nombre')) {
            return feature;
        };
        featureId = feature.get('nombre');
        var coordinates = feature.getGeometry().getCoordinates();
        if (featureId!=''){
            tooltipContent.innerHTML = '<p>' + featureId + '</p>';
            tooltip.setPosition(coordinates);
        }
        return feature;
    });
    if (!feature && (featureId != '')) {
        featureId = '';
        tooltip.setPosition(undefined);
    };
});