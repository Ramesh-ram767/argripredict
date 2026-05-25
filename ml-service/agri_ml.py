import os
import json
import logging
from typing import Dict, Any, Tuple

logger = logging.getLogger(__name__)

# ─────────────────────────────────────────────
# PATHS
# ─────────────────────────────────────────────
_BASE   = os.path.dirname(__file__)
_MODEL  = os.path.join(_BASE, "crop_model.cbm")
_META   = os.path.join(_BASE, "model_meta.json")

# ─────────────────────────────────────────────
# CAUSE → SUGGESTION MAPPING
# ─────────────────────────────────────────────
CAUSE_SUGGESTION: Dict[str, str] = {
    "waterlogging"      : "Drain excess water immediately and apply Carbendazim 50% WP fungicide.",
    "aphids"            : "Spray Imidacloprid 17.8% SL at 0.5 ml/L water.",
    "nitrogen_deficiency": "Apply urea top dressing at 60 kg/ha or foliar spray of 2% urea.",
    "zinc_deficiency"   : "Apply zinc sulphate spray at 0.5% concentration.",
    "bollworm"          : "Spray Chlorpyrifos 20% EC at 2 ml/L immediately.",
    "drought_stress"    : "Increase irrigation frequency and apply mulch to retain moisture.",
    "healthy"           : "No treatment required. Crop is in good health.",
    "unknown"           : "Consult local agricultural extension officer.",
}

# ─────────────────────────────────────────────
# CAUSE → CHEMICAL + DOSE MAPPING
# ─────────────────────────────────────────────
CAUSE_CHEMICAL: Dict[str, Tuple[str, int]] = {
    # (chemical_name, dose_l_per_ha)
    "waterlogging"      : ("Carbendazim 50% WP",  200),
    "aphids"            : ("Imidacloprid 17.8% SL", 150),
    "nitrogen_deficiency": ("Urea 2% Foliar",       250),
    "zinc_deficiency"   : ("Zinc Sulphate 0.5%",   150),
    "bollworm"          : ("Chlorpyrifos 20% EC",   200),
    "drought_stress"    : ("Potassium Nitrate",      100),
    "healthy"           : ("None",                    0),
    "unknown"           : ("General Purpose Pesticide", 150),
}

# ─────────────────────────────────────────────
# NDVI RULE-BASED FALLBACK CAUSES
# ─────────────────────────────────────────────
def _ndvi_rule_based_cause(ndvi: float, crop: str = "unknown") -> str:
    """Return a rule-based cause from NDVI value alone (fallback)."""
    if ndvi < 0.10:
        return "waterlogging"
    elif ndvi < 0.20:
        return "drought_stress"
    elif ndvi < 0.25:
        return "nitrogen_deficiency"
    elif ndvi < 0.35:
        return "zinc_deficiency"
    elif ndvi < 0.40:
        return "aphids"
    else:
        return "healthy"


# ─────────────────────────────────────────────
# MODEL LOADER (lazy singleton)
# ─────────────────────────────────────────────
_model = None
_meta  = None
_model_loaded = False

def _load_model():
    global _model, _meta, _model_loaded
    if _model_loaded:
        return

    try:
        from catboost import CatBoostClassifier
        if not os.path.exists(_MODEL):
            logger.warning("[agri_ml] crop_model.cbm not found — ML disabled, using rule-based fallback.")
            _model_loaded = True
            return

        _model = CatBoostClassifier()
        _model.load_model(_MODEL)

        if os.path.exists(_META):
            with open(_META) as f:
                _meta = json.load(f)

        logger.info(f"[agri_ml] CatBoost model loaded ✓ classes={_meta.get('classes') if _meta else 'unknown'}")
    except ImportError:
        logger.warning("[agri_ml] catboost not installed — using rule-based fallback.")
    except Exception as e:
        logger.error(f"[agri_ml] Model load failed: {e}")
    finally:
        _model_loaded = True


# ─────────────────────────────────────────────
# MAIN INFERENCE FUNCTION
# ─────────────────────────────────────────────
def predict_crop_issue(input_data: Dict[str, Any]) -> Dict[str, Any]:
    """
    Predict crop issue from input features.

    Parameters
    ----------
    input_data : dict
        Required keys: ndvi (float)
        Optional keys: crop, soil, irrigation, temperature, humidity

    Returns
    -------
    dict with keys:
        cause        : str
        confidence   : float (0.0–1.0)
        suggestion   : str
        chemical     : str
        dose_l_per_ha: int
        method       : "ml" | "rule_based"
    """
    _load_model()

    ndvi        = float(input_data.get("ndvi", 0.0))
    crop        = str(input_data.get("crop", "cotton")).strip().lower()
    soil        = str(input_data.get("soil", "loam")).strip().lower()
    irrigation  = str(input_data.get("irrigation", "drip")).strip().lower()
    temperature = float(input_data.get("temperature", 30))
    humidity    = float(input_data.get("humidity", 60))

    # Healthy shortcut
    if ndvi > 0.4:
        chem, dose = CAUSE_CHEMICAL["healthy"]
        return {
            "cause"        : "healthy",
            "confidence"   : 1.0,
            "suggestion"   : CAUSE_SUGGESTION["healthy"],
            "chemical"     : chem,
            "dose_l_per_ha": dose,
            "method"       : "rule_based",
        }

    # ── Try ML prediction ──────────────────────
    cause      = None
    confidence = 0.0
    method     = "rule_based"

    if _model is not None:
        try:
            import pandas as pd
            row = pd.DataFrame([{
                "ndvi"       : ndvi,
                "crop"       : crop,
                "soil"       : soil,
                "irrigation" : irrigation,
                "temperature": temperature,
                "humidity"   : humidity,
            }])

            proba  = _model.predict_proba(row)[0]
            idx    = int(proba.argmax())
            conf   = float(proba[idx])
            classes = _meta["classes"] if _meta else list(_model.classes_)
            pred   = classes[idx]

            if conf >= 0.7:
                cause      = pred
                confidence = round(conf, 4)
                method     = "ml"
            else:
                logger.debug(f"[agri_ml] Low confidence ({conf:.2f}) — falling back to rules.")

        except Exception as e:
            logger.warning(f"[agri_ml] ML inference error: {e} — using rule-based fallback.")

    # ── Rule-based fallback ─────────────────────
    if cause is None:
        cause      = _ndvi_rule_based_cause(ndvi, crop)
        confidence = 0.60   # rule-based confidence indicator
        method     = "rule_based"

    suggestion = CAUSE_SUGGESTION.get(cause, CAUSE_SUGGESTION["unknown"])
    chem, dose = CAUSE_CHEMICAL.get(cause, CAUSE_CHEMICAL["unknown"])

    return {
        "cause"        : cause,
        "confidence"   : confidence,
        "suggestion"   : suggestion,
        "chemical"     : chem,
        "dose_l_per_ha": dose,
        "method"       : method,
    }


def get_suggestion(cause: str) -> str:
    return CAUSE_SUGGESTION.get(cause, CAUSE_SUGGESTION["unknown"])


def get_chemical(cause: str) -> Tuple[str, int]:
    return CAUSE_CHEMICAL.get(cause, CAUSE_CHEMICAL["unknown"])

# ─────────────────────────────────────────────
# NEW FEATURES ADDED BELOW
# ─────────────────────────────────────────────
def predict_from_trend(trend_data: dict) -> dict:
    import numpy as np
    
    dates = trend_data.get("dates", [])
    values = trend_data.get("values", [])
    
    if not values:
        return {
            "cause": "unknown",
            "confidence": 0.0,
            "suggestion": "No trend data available.",
            "chemical": "None",
            "dose_l_per_ha": 0,
            "trend_features": {},
            "trend_alert": None
        }
        
    ndvi_current = values[-1]
    ndvi_mean = float(np.mean(values))
    ndvi_min = float(np.min(values))
    
    if len(values) > 1:
        x = np.arange(len(values))
        slope, _ = np.polyfit(x, values, 1)
    else:
        slope = 0.0
        
    if len(values) >= 7:
        ndvi_drop_7d = ndvi_current - values[-7]
    else:
        ndvi_drop_7d = ndvi_current - values[0]
        
    input_data = {
        "ndvi": ndvi_current,
        "crop": trend_data.get("crop", "wheat"),
        "soil": trend_data.get("soil", "loam"),
        "irrigation": trend_data.get("irrigation", "flood"),
        "temperature": trend_data.get("temperature", 30.0),
        "humidity": trend_data.get("humidity", 60.0)
    }
    
    result = predict_crop_issue(input_data)
    
    alert = None
    if slope < -0.01:
        alert = "⚠️ Rapid NDVI decline detected"
        
    result["trend_features"] = {
        "slope": float(slope),
        "mean": float(ndvi_mean),
        "min": float(ndvi_min),
        "drop_7d": float(ndvi_drop_7d),
        "current": float(ndvi_current)
    }
    result["trend_alert"] = alert
    return result
