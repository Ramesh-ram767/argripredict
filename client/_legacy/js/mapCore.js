// Shared Leaflet Map Core Logic

function initHDMap(containerId, center = [17.445, 78.355], zoom = 20) {
    const map = L.map(containerId, {
      center: center,
      zoom: zoom,
      zoomControl: true,
      preferCanvas: false
    });
  
    const satelliteLayer = L.tileLayer(
      "https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}",
      { attribution: "Esri World Imagery", maxZoom: 22, maxNativeZoom: 19 }
    ).addTo(map);
  
    const osmLayer = L.tileLayer(
      "https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png",
      { attribution: "OpenStreetMap", maxZoom: 19 }
    );
  
    return { map, satelliteLayer, osmLayer };
}

function setupMapToggles(map, satelliteLayer, osmLayer, btnSatId, btnOsmId) {
    document.getElementById(btnSatId)?.addEventListener("click", () => {
        map.addLayer(satelliteLayer);
        map.removeLayer(osmLayer);
        document.getElementById(btnSatId).classList.add("active");
        document.getElementById(btnOsmId).classList.remove("active");
    });
    
    document.getElementById(btnOsmId)?.addEventListener("click", () => {
        map.addLayer(osmLayer);
        map.removeLayer(satelliteLayer);
        document.getElementById(btnOsmId).classList.add("active");
        document.getElementById(btnSatId).classList.remove("active");
    });
}

function setupGeolocation(map, callback) {
    if (navigator.geolocation) {
        navigator.geolocation.getCurrentPosition(
            (position) => {
                const lat = position.coords.latitude;
                const lng = position.coords.longitude;
                map.setView([lat, lng], 20);
                
                L.circleMarker([lat, lng], {
                    radius: 10,
                    color: "#ffffff",
                    weight: 3,
                    fillColor: "#4488ff",
                    fillOpacity: 1.0,
                    className: 'location-pulse'
                }).addTo(map)
                .bindPopup("<div style='font-family:var(--sans); font-size:12px; color:#222; text-align:center;'>📍 <strong>You are here.</strong><br>Draw your farm polygon nearby.</div>")
                .openPopup();
                
                if (callback) callback(lat, lng);
            },
            (err) => {
                console.warn("Location access denied or unavailable.");
            }
        );
    }
}

function setupDrawControl(map, onCreated) {
    const drawnItems = new L.FeatureGroup();
    map.addLayer(drawnItems);
    
    const drawControl = new L.Control.Draw({
        draw: {
            polygon: {
                allowIntersection: false,
                showArea: true,
                shapeOptions: { color: '#2dff7a', weight: 3, fillOpacity: 0.1 }
            },
            rectangle: true,
            circle: false, marker: false, polyline: false, circlemarker: false
        },
        edit: { featureGroup: drawnItems, remove: true }
    });
    map.addControl(drawControl);
    
    map.on(L.Draw.Event.CREATED, function (e) {
        const layer = e.layer;
        drawnItems.clearLayers();
        drawnItems.addLayer(layer);
        const geojson = layer.toGeoJSON();
        onCreated(geojson, drawnItems);
    });
    
    return drawnItems;
}

function toastMsg(msg, type = "info", dur = 3000) {
    const t = document.getElementById("toast");
    if(!t) return;
    t.textContent = msg;
    t.className = `toast ${type} show`;
    setTimeout(() => t.className = `toast ${type}`, dur);
}

function updateStep(n, state) {
    const el = document.getElementById(`step-${n}`);
    if(el) el.className = `step ${state}`;
}

async function checkApiStatus(url, pillId) {
    const statusPill = document.getElementById(pillId);
    if(!statusPill) return;
    try {
        const r = await fetch(url, { signal: AbortSignal.timeout(3000) });
        if(r.ok) {
            statusPill.className = "status-pill live";
            statusPill.style.color = "var(--accent)";
            statusPill.style.borderColor = "var(--accent-dim)";
            statusPill.textContent = "● API CONNECTED";
        } else {
            throw new Error("Bad status");
        }
    } catch {
        statusPill.className = "status-pill";
        statusPill.style.color = "var(--danger)";
        statusPill.style.borderColor = "var(--danger)";
        statusPill.textContent = "● API OFFLINE";
    }
}
