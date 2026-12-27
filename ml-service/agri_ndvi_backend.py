"""
AI AgriPredict - Zone Detection Module
NDVI-based crop health analysis using Google Earth Engine

Usage:
    python agri_ndvi_backend.py

Requirements:
    pip install earthengine-api geemap
    Run `earthengine authenticate` once before use.
"""

import ee
import geemap
import json
import os
from datetime import datetime, timedelta
from agri_ml import predict_crop_issue


# ─────────────────────────────────────────────
# 1. INITIALIZE EARTH ENGINE
# ─────────────────────────────────────────────
def initialize_earth_engine():
    """Initialize Google Earth Engine. Authenticate if needed."""
    try:
        # Check for production JSON environment variable first
        gee_creds_json = os.environ.get("GEE_CREDENTIALS_JSON")
        if gee_creds_json:
            print("[i] Found GEE_CREDENTIALS_JSON in environment. Authenticating via Service Account...")
            import json
            from google.oauth2 import service_account
            
            creds_dict = json.loads(gee_creds_json)
            credentials = service_account.Credentials.from_service_account_info(creds_dict)
            scoped_credentials = credentials.with_scopes(['https://www.googleapis.com/auth/earthengine', 'https://www.googleapis.com/auth/cloud-platform'])
            
            # Extract project_id directly from the JSON, falling back to GEE_PROJECT_ID env var
            project_id = creds_dict.get('project_id') or os.environ.get('GEE_PROJECT_ID', '')
            
            ee.Initialize(scoped_credentials, project=project_id)
            print(f"[OK] Earth Engine initialized successfully with Service Account key for project: {project_id}.")
            return

        # Fallback to local project initialization if no JSON is provided
        project_id = os.environ.get('GEE_PROJECT_ID', '')
        if not project_id:
            raise RuntimeError("GEE_CREDENTIALS_JSON or GEE_PROJECT_ID environment variable is required.")
        print("[i] GEE_CREDENTIALS_JSON not found. Attempting default ADC initialization...")
        ee.Initialize(project=project_id)
        print("[OK] Earth Engine initialized successfully with default credentials.")
    except Exception as e:
        error_msg = str(e)
        print(f"[!] EE Initialization Failed: {error_msg}")
        # Raise the actual error so the frontend can display it, instead of falling back to gcloud
        raise RuntimeError(f"Google Earth Engine Authentication Failed: {error_msg}")


# ─────────────────────────────────────────────
# 2. CLOUD MASKING (QA60 Band)
# ─────────────────────────────────────────────
def mask_s2_clouds(image):
    """
    Apply cloud mask using Sentinel-2 QA60 band.
    Bits 10 and 11 are clouds and cirrus respectively.
    """
    qa = image.select("QA60")
    cloud_bit_mask = 1 << 10
    cirrus_bit_mask = 1 << 11

    # Keep pixels where both flags are zero (clear sky)
    mask = (
        qa.bitwiseAnd(cloud_bit_mask).eq(0)
        .And(qa.bitwiseAnd(cirrus_bit_mask).eq(0))
    )
    return image.updateMask(mask).divide(10000)  # Scale reflectance to 0–1


# ─────────────────────────────────────────────
# 3. COMPUTE NDVI
# ─────────────────────────────────────────────
def compute_ndvi(image):
    """
    Compute NDVI = (B8 - B4) / (B8 + B4)
    B8 = NIR, B4 = Red (Sentinel-2 bands)
    """
    ndvi = image.normalizedDifference(["B8", "B4"]).rename("NDVI")
    return image.addBands(ndvi)


# ─────────────────────────────────────────────
# 4. MAIN ANALYSIS FUNCTION
# ─────────────────────────────────────────────
def run_crop_health_analysis(farm_geojson: dict, crop: str = "wheat", soil: str = "loam", irrigation: str = "flood", temperature: float = 30.0, humidity: float = 60.0, output_path: str = "problem_zones.geojson"):
    """
    Full pipeline:
      - Accepts farm boundary as GeoJSON dict
      - Fetches Sentinel-2 imagery (last 30 days, cloud < 20%)
      - Computes NDVI
      - Classifies problem zones (NDVI < 0.4)
      - Converts raster → vector polygons
      - Exports GeoJSON

    Args:
        farm_geojson: dict with GeoJSON FeatureCollection or Feature (Polygon)
        crop: crop type
        soil: soil type
        irrigation: irrigation method
        temperature: temp in Celsius
        humidity: humidity percentage
        output_path: where to save the output GeoJSON

    Returns:
        dict with keys: 'ndvi_layer', 'problem_zones_geojson'
    """

    # ── Parse farm boundary ──
    if farm_geojson.get("type") == "FeatureCollection":
        features = farm_geojson["features"]
        if not features:
            raise ValueError("GeoJSON FeatureCollection has no features.")
        geometry_geojson = features[0]["geometry"]
    elif farm_geojson.get("type") == "Feature":
        geometry_geojson = farm_geojson["geometry"]
    elif farm_geojson.get("type") == "Polygon":
        geometry_geojson = farm_geojson
    else:
        raise ValueError("Unsupported GeoJSON type. Use Polygon, Feature, or FeatureCollection.")

    farm_boundary = ee.Geometry(geometry_geojson)
    print("[OK] Farm boundary loaded.")

    # ── Date range: last 180 days (extended for better image availability) ──
    end_date = datetime.utcnow()
    start_date = end_date - timedelta(days=180)
    start_str = start_date.strftime("%Y-%m-%d")
    end_str = end_date.strftime("%Y-%m-%d")
    print(f"[i] Date range: {start_str} -> {end_str}")

    # ── Fetch Sentinel-2 imagery ──
    s2_collection = (
        ee.ImageCollection("COPERNICUS/S2_SR_HARMONIZED")
        .filterBounds(farm_boundary)
        .filterDate(start_str, end_str)
        .filter(ee.Filter.lt("CLOUDY_PIXEL_PERCENTAGE", 30))
        .map(mask_s2_clouds)
        .map(compute_ndvi)
    )

    image_count = s2_collection.size().getInfo()
    print(f"[OK] Found {image_count} Sentinel-2 images after filtering.")

    if image_count == 0:
        raise RuntimeError(
            "No Sentinel-2 images found for this region/date range with <30% cloud cover. "
            "Try extending the date range or relaxing the cloud threshold."
        )

    # ── Create median composite ──
    composite = s2_collection.median().clip(farm_boundary)
    ndvi_layer = composite.select("NDVI")
    print("[OK] NDVI composite computed.")

    # ── Classify: NDVI < 0.4 → problem area ──
    problem_mask = ndvi_layer.lt(0.4)
    problem_image = problem_mask.selfMask()  # Only keep problem pixels (1 = problem)
    print("[OK] Problem areas classified (NDVI < 0.4).")

    # ── Convert raster → vector polygons ──
    problem_vectors = problem_image.reduceToVectors(
        geometry=farm_boundary,
        scale=10,                  # Sentinel-2 native resolution
        geometryType="polygon",
        eightConnected=False,      # 4-connected (less noisy)
        labelProperty="zone_type",
        reducer=ee.Reducer.countEvery(),
        maxPixels=1e13,
        bestEffort=True,           # Handles large areas gracefully
    )

    # ── Filter out tiny noise polygons (< 100 sq meters) ──
    problem_vectors = problem_vectors.map(
        lambda f: f.set("area_m2", f.geometry().area(maxError=1))
    ).filter(ee.Filter.gt("area_m2", 100))

    print("[OK] Vector polygons created and small noise removed.")

    # ── Add metadata to each feature ──
    problem_vectors = problem_vectors.map(lambda f: f.set({
        "health_status": "PROBLEM",
        "ndvi_threshold": 0.4,
    }))

    # ── Calculate mean NDVI per polygon ──
    problem_vectors = ndvi_layer.reduceRegions(
        collection=problem_vectors,
        reducer=ee.Reducer.mean().setOutputs(["ndvi_value"]),
        scale=10
    )

    # ── Export to GeoJSON ──
    geojson_result = problem_vectors.getInfo()  # Pulls FeatureCollection from GEE

    # Convert EE FeatureCollection format → standard GeoJSON
    output_geojson = {
        "type": "FeatureCollection",
        "features": []
    }

    if geojson_result and "features" in geojson_result:
        for idx, feat in enumerate(geojson_result["features"]):
            props = feat.get("properties", {})
            ndvi = props.get("ndvi_value")
            if ndvi is None: ndvi = 0
            
            area_m2 = props.get("area_m2", 0)
            area_ha = area_m2 / 10000.0

            zone_id = f"ZONE-{str(idx + 1).zfill(3)}"

            # ML Prediction 
            ml_input = {
                "ndvi": ndvi,
                "crop": crop,
                "soil": soil,
                "irrigation": irrigation,
                "temperature": temperature,
                "humidity": humidity
            }
            ml_result = predict_crop_issue(ml_input)
            
            ai_cause = ml_result["cause"]
            ai_confidence = ml_result["confidence"]
            ai_suggestion = ml_result["suggestion"]
            ai_chemical = ml_result.get("chemical", "General Purpose Pesticide")
            ai_dose = ml_result.get("dose_l_per_ha", 150)

            # Spray logic
            spray_required = False
            spray_priority = "NONE"
            spray_plan = None

            if ndvi < 0.2:
                spray_required = True
                spray_priority = "HIGH"
            elif 0.2 <= ndvi < 0.3:
                spray_required = True
                spray_priority = "MEDIUM"
            elif 0.3 <= ndvi <= 0.4:
                spray_required = False
                spray_priority = "LOW"

            if spray_required or spray_priority == "LOW":
                spray_plan = {
                    "chemical": ai_chemical,
                    "dose_l_per_ha": ai_dose,
                    "method": "manual",
                    "instructions": "Spray early morning or evening. Ensure uniform coverage.",
                    "estimated_time_minutes": round(area_ha * 15, 1)
                }

            # STRICT Format Output
            new_props = {
                "zone_id": zone_id,
                "ndvi_value": round(ndvi, 3),
                "area_m2": round(area_m2, 2),
                "ai_cause": ai_cause,
                "ai_confidence": round(ai_confidence, 2),
                "ai_suggestion": ai_suggestion,
                "spray_required": spray_required,
                "spray_priority": spray_priority,
                "spray_plan": spray_plan
            }

            output_geojson["features"].append({
                "type": "Feature",
                "geometry": feat.get("geometry"),
                "properties": new_props
            })

    # Write to file
    with open(output_path, "w") as f:
        json.dump(output_geojson, f, indent=2)

    zone_count = len(output_geojson["features"])
    print(f"[OK] Exported {zone_count} problem zone(s) -> {output_path}")

    return {
        "ndvi_layer": ndvi_layer,
        "problem_zones_geojson": output_geojson,
        "output_file": output_path,
        "zone_count": zone_count,
    }


# ─────────────────────────────────────────────
# 5. EXPORT NDVI TILES
# ─────────────────────────────────────────────
def export_ndvi_tiles(ndvi_layer, geometry):
    """
    Generate NDVI tile URL for Leaflet map overlay.
    """
    try:
        vis_params = {
            'min': 0.0,
            'max': 1.0,
            'palette': ['cc2200', 'ff8800', 'ffee00', '88cc00', '00aa44']
        }
        clipped_layer = ndvi_layer.clip(geometry)
        map_id_dict = ee.Image(clipped_layer).getMapId(vis_params)
        return map_id_dict['tile_fetcher'].url_format
    except Exception as e:
        print(f"Error generating NDVI tile URL: {e}")
        return None


# ─────────────────────────────────────────────
# 6. DEMO / ENTRY POINT
# ─────────────────────────────────────────────
if __name__ == "__main__":
    initialize_earth_engine()

    # ── Example farm boundary (replace with real polygon) ──
    # This is a sample farm in Telangana, India (~50 hectares)
    sample_farm_geojson = {
        "type": "Feature",
        "geometry": {
            "type": "Polygon",
            "coordinates": [[
                [78.3500, 17.4500],
                [78.3600, 17.4500],
                [78.3600, 17.4400],
                [78.3500, 17.4400],
                [78.3500, 17.4500],
            ]]
        },
        "properties": {"name": "Sample Farm - Telangana"}
    }

    result = run_crop_health_analysis(
        farm_geojson=sample_farm_geojson,
        output_path="problem_zones.geojson"
    )

    print("\n── RESULTS ──")
    print(f"Zone count    : {result['zone_count']}")
    print(f"Output file   : {result['output_file']}")
    print(f"NDVI layer    : {result['ndvi_layer'].getInfo()['id'] if result['ndvi_layer'] else 'N/A'}")
    print("\n[✓] Zone detection complete. Run the frontend to visualize.")

# ─────────────────────────────────────────────
# NEW FEATURES ADDED BELOW
# ─────────────────────────────────────────────
import requests

def get_weather_timeseries(lat: float, lng: float, days: int = 30) -> dict:
    end_date = datetime.utcnow()
    start_date = end_date - timedelta(days=days)
    url = "https://archive-api.open-meteo.com/v1/archive"
    params = {
        "latitude": lat,
        "longitude": lng,
        "start_date": start_date.strftime("%Y-%m-%d"),
        "end_date": end_date.strftime("%Y-%m-%d"),
        "daily": "precipitation_sum,temperature_2m_max,temperature_2m_min",
        "timezone": "auto"
    }
    try:
        r = requests.get(url, params=params, timeout=10)
        r.raise_for_status()
        data = r.json()
        daily = data.get("daily", {})
        
        return {
            "dates": daily.get("time", []),
            "precipitation": daily.get("precipitation_sum", []),
            "temp_max": daily.get("temperature_2m_max", []),
            "temp_min": daily.get("temperature_2m_min", []),
            "status": "ok"
        }
    except Exception as e:
        print(f"[!] Weather API error: {e}")
        return {
            "status": "error",
            "dates": [],
            "precipitation": [],
            "temp_max": [],
            "temp_min": []
        }

def compute_health_score(ndvi_stats: dict, timeseries: dict, zone_count: int, total_area_m2: float) -> dict:
    mean_ndvi = ndvi_stats.get("mean", 0.0)
    base_score = mean_ndvi * 100
    base_score = min(100.0, max(0.0, base_score))
    
    zone_penalty = -5.0 * zone_count
    
    trend_adjustment = 0.0
    values = timeseries.get("values", [])
    if len(values) >= 3:
        import numpy as np
        x = np.arange(len(values))
        slope, _ = np.polyfit(x, values, 1)
        trend_adjustment = slope * 200
        
    final_score = base_score + zone_penalty + trend_adjustment
    final_score = min(100.0, max(0.0, final_score))
    final_score = round(final_score, 1)
    
    if final_score >= 80:
        grade = "A"
        label = "Excellent"
    elif final_score >= 60:
        grade = "B"
        label = "Good"
    elif final_score >= 40:
        grade = "C"
        label = "Fair"
    else:
        grade = "D"
        label = "Poor"
        
    return {
        "score": final_score,
        "grade": grade,
        "label": label,
        "breakdown": {
            "base": round(base_score, 1),
            "zone_penalty": round(zone_penalty, 1),
            "trend_adjustment": round(trend_adjustment, 1)
        }
    }
