from flask import Flask, request, jsonify
from flask_cors import CORS
import ee
from agri_ndvi_backend import initialize_earth_engine, run_crop_health_analysis, export_ndvi_tiles

app = Flask(__name__)
CORS(app, resources={r"/*": {"origins": "*"}})

# Remove the blocking initialization from startup to ensure the server starts
ee_initialized = False

def ensure_ee_initialized():
    global ee_initialized
    if not ee_initialized:
        print("Initializing Earth Engine...")
        initialize_earth_engine()
        ee_initialized = True

import time

@app.route("/health")
def health():
    return jsonify({"status": "ml running"})

@app.route("/analyze", methods=["POST"])
def analyze():
    start_time = time.time()
    try:
        print("\n--- NEW ANALYSIS REQUEST ---")
        ensure_ee_initialized()
        
        body = request.get_json(silent=True)
        if not body:
            print("[!] Error: No JSON body received.")
            return jsonify({"error": "Invalid or missing JSON payload."}), 400

        print(f"[i] Processing farm boundary...")
        
        if "coordinates" in body:
            farm_geojson = {
                "type": "Feature",
                "geometry": {
                    "type": "Polygon",
                    "coordinates": body["coordinates"]
                }
            }
        else:
            farm_geojson = body

        crop = str(body.get("crop", "wheat")).strip().lower()
        soil = str(body.get("soil", "loam")).strip().lower()
        irrigation = str(body.get("irrigation", "flood")).strip().lower()
        temperature = float(body.get("temperature", 30.0))
        humidity = float(body.get("humidity", 60.0))

        # Run NDVI and classification pipeline
        result = run_crop_health_analysis(farm_geojson, crop=crop, soil=soil, irrigation=irrigation, temperature=temperature, humidity=humidity)
        
        if not result:
            print("[!] Error: Analysis result was empty.")
            return jsonify({"error": "Failed to run analysis. Result was empty."}), 500

        try:
            from agri_ndvi_backend import get_ndvi_timeseries
            ts_data = get_ndvi_timeseries(farm_geojson)
        except ImportError:
            ts_data = {"dates": [], "values": []}
            
        ndvi_stats = {"mean": 0.0, "min": 0.0, "max": 0.0}
        if result.get("problem_zones_geojson", {}).get("features"):
            vals = [f["properties"]["ndvi_value"] for f in result["problem_zones_geojson"]["features"]]
            ndvi_stats = {"mean": sum(vals)/len(vals), "min": min(vals), "max": max(vals)}
            
        from agri_ndvi_backend import compute_health_score
        health_score = compute_health_score(ndvi_stats, ts_data, result.get("zone_count", 0), 10000.0)

        # Export the NDVI overlay tiles for Leaflet
        tile_url = None
        try:
            if farm_geojson.get("type") == "FeatureCollection":
                geometry = ee.Geometry(farm_geojson["features"][0]["geometry"])
            elif farm_geojson.get("type") == "Feature":
                geometry = ee.Geometry(farm_geojson["geometry"])
            else:
                geometry = ee.Geometry(farm_geojson)
                
            tile_url = export_ndvi_tiles(result["ndvi_layer"], geometry)
        except Exception as tile_err:
            print(f"[!] Warning: Failed to export tiles: {tile_err}")

        duration = time.time() - start_time
        print(f"[OK] Analysis complete in {duration:.2f}s. Zones found: {result.get('zone_count', 0)}")
        
        return jsonify({
            "problem_zones_geojson": result["problem_zones_geojson"],
            "tile_url": tile_url,
            "zone_count": result.get("zone_count", 0),
            "health_score": health_score
        }), 200

    except RuntimeError as re:
        print(f"[!] Analysis RuntimeError: {str(re)}")
        return jsonify({"error": str(re)}), 400
    except Exception as e:
        print(f"[X] CRITICAL ERROR: {str(e)}")
        import traceback
        traceback.print_exc()
        return jsonify({"error": f"Internal Server Error: {str(e)}"}), 500

@app.route("/", methods=["GET"])
def health_check():
    return jsonify({
        "status": "ok", 
        "message": "HarvestMind Flask API is live.",
        "ee_initialized": ee_initialized
    }), 200

@app.route("/health", methods=["GET"])
def health_check_alias():
    return health_check()

@app.route("/analyze/mock", methods=["POST"])
def analyze_mock():
    """
    Returns synthetic zone data for frontend testing (no GEE needed).
    """
    import random
    body = request.get_json(force=True, silent=True) or {}
    
    # Try to extract coords, else use default
    if "coordinates" in body:
        coords = body["coordinates"]
    elif body.get("type") == "Feature" and body.get("geometry", {}).get("type") == "Polygon":
        coords = body["geometry"]["coordinates"]
    else:
        coords = [[
            [78.45, 17.35], [78.50, 17.35], [78.50, 17.40], [78.45, 17.40], [78.45, 17.35]
        ]]

    causes = [
        ("waterlogging",       "Carbendazim 50% WP",       200, "Drain excess water immediately and apply Carbendazim 50% WP fungicide."),
        ("aphids",             "Imidacloprid 17.8% SL",    150, "Spray Imidacloprid 17.8% SL at 0.5 ml/L water."),
        ("nitrogen_deficiency","Urea 2% Foliar",            250, "Apply urea top dressing at 60 kg/ha or foliar spray of 2% urea."),
        ("zinc_deficiency",    "Zinc Sulphate 0.5%",        150, "Apply zinc sulphate spray at 0.5% concentration."),
        ("bollworm",           "Chlorpyrifos 20% EC",       200, "Spray Chlorpyrifos 20% EC at 2 ml/L immediately."),
        ("drought_stress",     "Potassium Nitrate",         100, "Increase irrigation frequency and apply mulch."),
    ]

    # Build synthetic polygon offset zones
    base_lng = float(coords[0][0][0])
    base_lat = float(coords[0][0][1])

    features = []
    for i in range(6):
        ndvi = round(0.08 + i * 0.05 + random.uniform(-0.01, 0.01), 3)
        ndvi = max(0.05, min(0.39, ndvi))
        area_m2 = random.randint(500, 5000)
        area_ha = area_m2 / 10000

        cause, chem, dose, suggestion = causes[i % len(causes)]
        confidence = round(random.uniform(0.72, 0.97), 2)

        if ndvi < 0.2:
            priority = "HIGH"
        elif ndvi < 0.3:
            priority = "MEDIUM"
        else:
            priority = "LOW"

        off = i * 0.008
        zone_coords = [
            [base_lng + off,       base_lat + off],
            [base_lng + off + 0.005, base_lat + off],
            [base_lng + off + 0.005, base_lat + off + 0.005],
            [base_lng + off,       base_lat + off + 0.005],
            [base_lng + off,       base_lat + off],
        ]

        features.append({
            "type": "Feature",
            "geometry": {"type": "Polygon", "coordinates": [zone_coords]},
            "properties": {
                "zone_id"       : f"ZONE-{i+1:03d}",
                "ndvi_value"    : ndvi,
                "area_m2"       : area_m2,
                "area_ha"       : round(area_ha, 4),
                "ai_cause"      : cause,
                "ai_confidence" : confidence,
                "ai_suggestion" : suggestion,
                "ai_method"     : "ml",
                "spray_required": True,
                "spray_priority": priority,
                "spray_plan": {
                    "chemical"              : chem,
                    "dose_l_per_ha"         : dose,
                    "method"                : "manual_sprayer",
                    "instructions"          : "Spray early morning or evening. Ensure uniform coverage.",
                    "estimated_time_minutes": max(5, round(area_ha * 15)),
                },
            },
        })

    from agri_ndvi_backend import compute_health_score
    ndvi_stats = {"mean": 0.25, "min": 0.1, "max": 0.4}
    ts_data = {"dates": ["2024-04-01", "2024-04-02", "2024-04-03"], "values": [0.4, 0.35, 0.25]}
    health_score = compute_health_score(ndvi_stats, ts_data, len(features), 50000.0)

    return jsonify({
        "problem_zones_geojson": {"type": "FeatureCollection", "features": features},
        "tile_url"             : "",
        "zone_count"           : len(features),
        "status"               : "ok",
        "health_score"         : health_score
    }), 200

@app.route("/weather-timeseries", methods=["POST"])
def weather_timeseries():
    body = request.get_json(silent=True) or {}
    lat = float(body.get("lat", 0))
    lng = float(body.get("lng", 0))
    days = int(body.get("days", 30))
    from agri_ndvi_backend import get_weather_timeseries
    return jsonify(get_weather_timeseries(lat, lng, days))

@app.route("/weather-timeseries/mock", methods=["POST"])
def weather_timeseries_mock():
    import random
    from datetime import datetime, timedelta
    body = request.get_json(silent=True) or {}
    days = int(body.get("days", 30))
    end_date = datetime.utcnow()
    dates = [(end_date - timedelta(days=i)).strftime("%Y-%m-%d") for i in range(days-1, -1, -1)]
    precip = [round(random.uniform(0, 15), 1) if random.random() > 0.7 else 0.0 for _ in range(days)]
    temp_max = [round(random.uniform(28, 35), 1) for _ in range(days)]
    temp_min = [round(random.uniform(20, 25), 1) for _ in range(days)]
    return jsonify({
        "dates": dates, "precipitation": precip, "temp_max": temp_max, "temp_min": temp_min, "status": "ok"
    })

@app.route("/predict-trend", methods=["POST"])
def predict_trend():
    body = request.get_json(silent=True) or {}
    from agri_ml import predict_from_trend
    return jsonify(predict_from_trend(body))

@app.route("/predict-trend/mock", methods=["POST"])
def predict_trend_mock():
    body = request.get_json(silent=True) or {}
    from agri_ml import predict_from_trend
    return jsonify(predict_from_trend(body))

@app.route("/predict-yield", methods=["POST"])
def api_predict_yield():
    try:
        from catboost import CatBoostRegressor
        import pandas as pd
        input_data = request.get_json(silent=True) or {}
        import os
        model = CatBoostRegressor()
        model_path = os.path.join(os.path.dirname(__file__), 'yield_catboost_model.cbm')
        model.load_model(model_path)
        df = pd.DataFrame([input_data])
        prediction = model.predict(df)[0]
        return jsonify({"predictedYield": round(prediction, 2), "confidence": 0.85})
    except Exception as e:
        return jsonify({"error": str(e)}), 500

@app.route("/predict-fertilizer", methods=["POST"])
def api_predict_fertilizer():
    try:
        import pandas as pd
        import xgboost as xgb
        import joblib
        input_data = request.get_json(silent=True) or {}
        import os
        model = xgb.XGBClassifier()
        model_path = os.path.join(os.path.dirname(__file__), 'fertilizer_xgb_model.json')
        model.load_model(model_path)
        
        le_soil = joblib.load(os.path.join(os.path.dirname(__file__), 'le_soil.pkl'))
        le_crop = joblib.load(os.path.join(os.path.dirname(__file__), 'le_crop.pkl'))
        le_fert = joblib.load(os.path.join(os.path.dirname(__file__), 'le_fert.pkl'))
        
        df = pd.DataFrame([input_data])
        df.columns = df.columns.str.strip()
        
        soil_val = df['Soil Type'].iloc[0]
        if soil_val in le_soil.classes_:
            df['Soil Type'] = le_soil.transform(df['Soil Type'])
        else:
            df['Soil Type'] = 0

        crop_val = df['Crop Type'].iloc[0]
        if crop_val in le_crop.classes_:
            df['Crop Type'] = le_crop.transform(df['Crop Type'])
        else:
            df['Crop Type'] = 0
            
        probs = model.predict_proba(df)[0]
        top_indices = probs.argsort()[-3:][::-1]
        
        recommendations = []
        for idx in top_indices:
            recommendations.append({
                "fertilizer": str(le_fert.inverse_transform([idx])[0]),
                "probability": round(float(probs[idx]) * 100, 1)
            })
            
        result = {
            "optimal": recommendations[0]["fertilizer"], 
            "score": recommendations[0]["probability"], 
            "alternatives": recommendations[1:]
        }
        return jsonify(result)
    except Exception as e:
        return jsonify({"error": str(e)}), 500

if __name__ == "__main__":
    import os
    port = int(os.environ.get("PORT", "5001"))
    debug = os.environ.get("FLASK_DEBUG", "0") == "1"
    print(f"Starting HarvestMind Backend on http://0.0.0.0:{port}")
    app.run(host="0.0.0.0", port=port, debug=debug)
