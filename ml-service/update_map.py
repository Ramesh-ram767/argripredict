import re
import os

filepath = r"public/agri_map.html"
with open(filepath, "r", encoding="utf-8") as f:
    html = f.read()

# 1. Add CSS for Workflow Steps & Toasts
css_injection = """
    /* Workflow Steps & Toast */
    .steps { display: flex; flex-direction: column; gap: 8px; }
    .step {
      display: flex; align-items: flex-start; gap: 10px; padding: 10px 12px;
      border-radius: 6px; border: 1px solid var(--border); background: var(--panel);
      transition: all 0.2s; position: relative; overflow: hidden;
    }
    .step.active { border-color: var(--accent-dim); background: rgba(45, 255, 122, 0.05); }
    .step.done { border-color: var(--border); opacity: 0.6; }
    .step.error { border-color: var(--danger); background: rgba(255,68,68,0.05); }
    .step-num {
      font-family: var(--mono); font-size: 10px; font-weight: 700; color: var(--muted);
      width: 18px; height: 18px; border-radius: 50%; border: 1px solid var(--border);
      display: flex; align-items: center; justify-content: center; flex-shrink: 0;
      margin-top: 1px; transition: all 0.2s;
    }
    .step.active .step-num { border-color: var(--accent); color: var(--accent); box-shadow: 0 0 8px rgba(45,255,122,0.3); }
    .step.done .step-num { border-color: var(--accent-dim); color: var(--accent-dim); background: rgba(45,255,122,0.1); }
    .step-num::after { content: attr(data-n); }
    .step.done .step-num::after { content: '✓'; }
    .step-text { flex: 1; }
    .step-title { font-size: 12px; font-weight: 500; color: var(--text); margin-bottom: 2px; }
    .step-desc { font-size: 10px; color: var(--muted); line-height: 1.4; font-family: var(--mono); }
    .step.loading::after {
      content: ''; position: absolute; bottom: 0; left: 0; height: 2px;
      background: var(--accent); animation: loading-bar 2s ease-in-out infinite;
    }
    @keyframes loading-bar { 0% { width: 0%; opacity:1; } 80% { width: 90%; opacity:1; } 100% { width: 100%; opacity:0; } }

    .toast {
      position: absolute; bottom: 20px; left: 50%; transform: translateX(-50%) translateY(60px);
      background: var(--panel); border: 1px solid var(--border); border-radius: 6px;
      padding: 10px 18px; font-family: var(--mono); font-size: 11px; color: var(--text);
      z-index: 1100; transition: transform 0.3s cubic-bezier(.34,1.56,.64,1); pointer-events: none;
    }
    .toast.show { transform: translateX(-50%) translateY(0); }
    .toast.success { border-color: var(--accent-dim); color: var(--accent); }
    .toast.error   { border-color: var(--danger);  color: var(--danger); }
    .toast.info    { border-color: var(--warn);    color: var(--warn); }
    
    .sidebar-footer { padding: 12px 18px; display: flex; flex-direction: column; gap: 8px; border-top: 1px solid var(--border); background: var(--surface); }
    .btn-ghost { background: transparent; color: var(--muted); border: 1px solid var(--border); padding: 10px; font-size:10px; text-transform:uppercase; font-family:var(--mono); border-radius:6px; cursor:pointer; }
    .btn-ghost:hover { border-color: var(--accent-dim); color: var(--text); }
"""
html = html.replace("/* Scrollbar */", css_injection + "\n    /* Scrollbar */")

# 2. Add Workflow section to Sidebar
workflow_html = """
    <!-- Workflow steps -->
    <div class="sidebar-section">
      <div class="section-label">Workflow</div>
      <div class="steps">
        <div class="step active" id="step-1">
          <div class="step-num" data-n="1"></div>
          <div class="step-text">
            <div class="step-title">Draw Farm Boundary</div>
            <div class="step-desc">Use polygon or rectangle tool on the map</div>
          </div>
        </div>
        <div class="step" id="step-2">
          <div class="step-num" data-n="2"></div>
          <div class="step-text">
            <div class="step-title">Send to Backend</div>
            <div class="step-desc">POST GeoJSON → Flask API → GEE</div>
          </div>
        </div>
        <div class="step" id="step-3">
          <div class="step-num" data-n="3"></div>
          <div class="step-text">
            <div class="step-title">NDVI Analysis</div>
            <div class="step-desc">Sentinel-2 · Cloud masked · Last 30 days</div>
          </div>
        </div>
        <div class="step" id="step-4">
          <div class="step-num" data-n="4"></div>
          <div class="step-text">
            <div class="step-title">Problem Zones Detected</div>
            <div class="step-desc">NDVI < 0.4 → polygons shown on map</div>
          </div>
        </div>
      </div>
    </div>
"""
html = html.replace("<!-- Overview stats -->", workflow_html + "\n    <!-- Overview stats -->")

# 3. Add Sidebar Footer Buttons
footer_html = """
  <div class="sidebar-footer">
    <button class="action-btn analyze-btn" id="analyze-btn" style="width:100%; margin:0;">🚀 Analyze Farm (NDVI)</button>
    <button class="btn-ghost" id="clear-btn">✕ Clear & Redraw</button>
    <button class="btn-ghost" id="export-btn" style="display:none">⬇ Export GeoJSON</button>
  </div>
"""
# Replace the old standalone analyze btn
html = html.replace('<button class="action-btn analyze-btn" id="analyze-btn">🚀 Analyze Farm (NDVI)</button>', footer_html)

# 4. Add Toast to map-wrapper
html = html.replace('<div id="error-box"></div>', '<div id="error-box"></div>\n    <div class="toast" id="toast"></div>')

# 5. Inject JS Helper Functions
js_helpers = """
    function setStep(n, state) {
      const el = document.getElementById(`step-${n}`);
      if(el) el.className = `step ${state}`;
    }

    function toast(msg, type = "info", dur = 3000) {
      const t = document.getElementById("toast");
      if(!t) return;
      t.textContent = msg;
      t.className = `toast ${type} show`;
      setTimeout(() => t.className = `toast ${type}`, dur);
    }
    
    // Global variable for storing loaded zone data to export
    let zoneData = null;

    // Check API status
    async function checkAPI() {
      const statusPill = document.getElementById("api-status");
      try {
        const r = await fetch(`${API_URL}/`, { signal: AbortSignal.timeout(3000) });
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
    checkAPI();
    setInterval(checkAPI, 10000);

    // Mock Data generator
    function getMockZones(farmGeojson) {
      const geom = farmGeojson.geometry || farmGeojson;
      const coords = geom.coordinates[0];
      const lngs = coords.map(c=>c[0]), lats = coords.map(c=>c[1]);
      const [minX,maxX,minY,maxY] = [Math.min(...lngs),Math.max(...lngs),Math.min(...lats),Math.max(...lats)];
      const W = maxX-minX, H = maxY-minY;

      const defs = [
        { sev:"Critical", ndvi:0.14, crop:"Paddy", cause:"Waterlogging", sug:"Drain stagnant water.", action:"targeted_spray" },
        { sev:"Critical", ndvi:0.11, crop:"Cotton", cause:"Bollworm", sug:"Emergency spray.", action:"emergency_spray" },
        { sev:"Moderate", ndvi:0.26, crop:"Soybean", cause:"N deficiency", sug:"Urea top-dress.", action:"targeted_spray" },
        { sev:"Low", ndvi:0.37, crop:"Maize", cause:"Early drought", sug:"Increase irrigation.", action:"monitoring_only" }
      ];

      const features = defs.map((d, i) => {
        const cx = minX + W*(0.2 + (i%2)*0.4);
        const cy = minY + H*(0.2 + Math.floor(i/2)*0.4);
        const rx = W*0.15, ry = H*0.15;
        const ring = Array.from({length:6}, (_,k) => [+(cx+rx*Math.cos((k/6)*2*Math.PI)).toFixed(6), +(cy+ry*Math.sin((k/6)*2*Math.PI)).toFixed(6)]);
        ring.push(ring[0]);
        return {
          type:"Feature",
          geometry:{ type:"Polygon", coordinates:[ring] },
          properties:{
            zone_id: `MOCK-${i+1}`, severity:d.sev, ndvi_value:d.ndvi,
            area_m2:Math.round(rx*ry*111320*111320*Math.PI),
            crop_type:d.crop, drone_action:d.action, suggestion:d.sug,
            data_source:"MOCK"
          }
        };
      });
      return { type:"FeatureCollection", features, metadata:{ mode:"mock" } };
    }
"""
html = html.replace('// ─────────────────────────────────────────────\n    // INITIALIZE HD MAP', js_helpers + '\n\n    // ─────────────────────────────────────────────\n    // INITIALIZE HD MAP')

# 6. Update Analyze button logic
analyze_block_old = """    document.getElementById("analyze-btn").addEventListener("click", async () => {
      if (!selectedFarmGeoJSON) {
        showError("Please draw your farm boundary using the polygon tool on the map first.");
        return;
      }

      const btn = document.getElementById("analyze-btn");
      btn.disabled = true;
      btn.textContent = "⏳ Analyzing Satellite Data...";
      updateStatus("● PROCESSING NDVI");

      try {
        // Port 5001 ensures no conflict with Node backend
        // Use 127.0.0.1 explicitly to prevent Windows localhost IPv6 blocking
        const backendUrl = `${API_URL}/analyze`;
        const res = await fetch(backendUrl, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(selectedFarmGeoJSON)
        });

        const data = await res.json();

        if (!res.ok) {
          throw new Error(data.error || "Failed to analyze farm region.");
        }

        console.log("Analysis Result:", data);

        // Check if zones are empty
        if (!data.problem_zones_geojson || !data.problem_zones_geojson.features || data.problem_zones_geojson.features.length === 0) {
          showError("No problem zones detected (NDVI > 0.4 everywhere) or no satellite data found for the boundary.");
          document.getElementById("zone-list").innerHTML = `<div style="color:var(--accent); font-size:11px; font-family:var(--mono);">✅ Farm looks healthy! No critical zones detected.</div>`;
        } else {
          loadZones(data.problem_zones_geojson);
          document.getElementById("btn-fit").style.display = "block";
        }

        if (data.tile_url) {
          loadNDVI(data.tile_url);
        }

        updateStatus("● ANALYSIS COMPLETE");

      } catch (err) {
        console.error(err);
        showError(err.message);
        updateStatus("● FAILED", true);
      } finally {
        btn.disabled = false;
        btn.textContent = "🚀 Analyze Farm (NDVI)";
      }
    });"""

analyze_block_new = """    document.getElementById("analyze-btn").addEventListener("click", async () => {
      if (!selectedFarmGeoJSON) {
        toast("Please draw your farm boundary first.", "error");
        return;
      }

      const btn = document.getElementById("analyze-btn");
      btn.disabled = true;
      btn.textContent = "⏳ Analyzing...";
      setStep(2, "loading"); setStep(3, "active");
      toast("Sending to backend... (GEE takes 3-10s)", "info", 5000);

      try {
        const backendUrl = `${API_URL}/analyze`;
        const res = await fetch(backendUrl, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(selectedFarmGeoJSON)
        });

        if (!res.ok) throw new Error((await res.json()).error || "Failed to analyze farm.");

        const data = await res.json();
        
        zoneData = data.problem_zones_geojson;
        setStep(3, "done"); setStep(4, "done");
        toast(`✓ ${zoneData.features.length} zones detected`, "success");
        loadZones(zoneData);
        document.getElementById("export-btn").style.display = "block";

        if (data.tile_url) loadNDVI(data.tile_url);
      } catch (err) {
        console.error(err);
        setStep(2, "error"); setStep(3, "error");
        
        const useMock = confirm("Backend API unreachable or failed. Load DEMO data to see the map visualization?");
        if (useMock) {
          zoneData = getMockZones(selectedFarmGeoJSON);
          loadZones(zoneData);
          setStep(3, "done"); setStep(4, "done");
          toast("⚠ Demo data loaded — not real satellite", "info", 5000);
          document.getElementById("export-btn").style.display = "block";
        } else {
          toast(`❌ API error: ${err.message}`, "error", 6000);
        }
      } finally {
        btn.disabled = false;
        btn.textContent = "🚀 Analyze Farm (NDVI)";
      }
    });

    document.getElementById("clear-btn").addEventListener("click", () => {
      drawnItems.clearLayers();
      if(window.zoneLayer) { map.removeLayer(window.zoneLayer); window.zoneLayer = null; }
      if(window.ndviLayer) { map.removeLayer(window.ndviLayer); window.ndviLayer = null; }
      selectedFarmGeoJSON = null; zoneData = null;
      document.getElementById("export-btn").style.display = "none";
      document.getElementById("zone-list").innerHTML = `<div style="color:var(--muted); font-size:11px; font-family:var(--mono);">Draw a polygon and click Analyze Farm.</div>`;
      setStep(1, "active"); setStep(2, ""); setStep(3, ""); setStep(4, "");
      toast("Cleared. Draw a new boundary.", "info");
      document.getElementById("zone-count").textContent = "0";
      document.getElementById("area-total").textContent = "0";
      document.getElementById("ndvi-min").textContent = "—";
      document.getElementById("critical-count").textContent = "0";
    });

    document.getElementById("export-btn").addEventListener("click", () => {
      if (!zoneData) return;
      const blob = new Blob([JSON.stringify(zoneData, null, 2)], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url; a.download = "problem_zones.geojson"; a.click();
      URL.revokeObjectURL(url);
      toast("GeoJSON downloaded", "success");
    });
"""
html = html.replace(analyze_block_old, analyze_block_new)

# Update map.on(L.Draw.Event.CREATED) to set steps
html = html.replace('document.getElementById("zone-list").innerHTML = `<div style="color:var(--muted); font-size:11px; font-family:var(--mono);">Farm selected. Click "Analyze Farm" to run AI detection.</div>`;',
                    'document.getElementById("zone-list").innerHTML = `<div style="color:var(--muted); font-size:11px; font-family:var(--mono);">Farm selected. Click "Analyze Farm" to run AI detection.</div>`;\n      setStep(1, "done"); setStep(2, "active"); toast("Farm boundary drawn.", "success");')

with open(filepath, "w", encoding="utf-8") as f:
    f.write(html)
print("Updated successfully")
