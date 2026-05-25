import os
import sys
import pandas as pd
import numpy as np
from catboost import CatBoostClassifier, Pool
from sklearn.model_selection import train_test_split
from sklearn.metrics import classification_report, accuracy_score
import json

# ─────────────────────────────────────────────
# CONFIG
# ─────────────────────────────────────────────
DATASET_PATH = os.path.join(os.path.dirname(__file__), "dataset.csv")
MODEL_PATH   = os.path.join(os.path.dirname(__file__), "crop_model.cbm")
META_PATH    = os.path.join(os.path.dirname(__file__), "model_meta.json")

CAT_FEATURES = ["crop", "soil", "irrigation"]
FEATURE_COLS = ["ndvi", "crop", "soil", "irrigation", "temperature", "humidity"]
TARGET_COL   = "cause"

CATBOOST_PARAMS = {
    "iterations"   : 200,
    "depth"        : 6,
    "learning_rate": 0.1,
    "loss_function": "MultiClass",
    "eval_metric"  : "Accuracy",
    "random_seed"  : 42,
    "verbose"      : 50,
}


def load_and_validate_dataset(path: str) -> pd.DataFrame:
    print(f"[train] Loading dataset: {path}")
    df = pd.read_csv(path)

    # Basic validation
    for col in FEATURE_COLS + [TARGET_COL]:
        if col not in df.columns:
            raise ValueError(f"Missing column: {col}")

    # Drop null rows
    before = len(df)
    df.dropna(inplace=True)
    dropped = before - len(df)
    if dropped:
        print(f"[train] Dropped {dropped} rows with null values")

    # Clip NDVI to valid range
    df["ndvi"] = df["ndvi"].clip(0.0, 1.0)
    df["temperature"] = pd.to_numeric(df["temperature"], errors="coerce")
    df["humidity"]    = pd.to_numeric(df["humidity"],    errors="coerce")
    df.dropna(inplace=True)

    # Normalise string columns
    for col in CAT_FEATURES + [TARGET_COL]:
        df[col] = df[col].str.strip().str.lower()

    print(f"[train] Dataset shape: {df.shape}")
    print(f"[train] Class distribution:\n{df[TARGET_COL].value_counts()}")
    return df


def train(df: pd.DataFrame):
    X = df[FEATURE_COLS]
    y = df[TARGET_COL]

    cat_feature_indices = [FEATURE_COLS.index(c) for c in CAT_FEATURES]

    X_train, X_val, y_train, y_val = train_test_split(
        X, y, test_size=0.2, random_state=42, stratify=y
    )

    train_pool = Pool(X_train, y_train, cat_features=cat_feature_indices)
    val_pool   = Pool(X_val,   y_val,   cat_features=cat_feature_indices)

    model = CatBoostClassifier(**CATBOOST_PARAMS)
    print("\n[train] Training CatBoost model …")
    model.fit(train_pool, eval_set=val_pool, early_stopping_rounds=30)

    # Evaluate
    preds = model.predict(val_pool)
    acc   = accuracy_score(y_val, preds)
    print(f"\n[train] Validation Accuracy: {acc:.4f}")
    print("\n[train] Classification Report:")
    print(classification_report(y_val, preds))

    # Save model
    model.save_model(MODEL_PATH)
    print(f"[train] Model saved → {MODEL_PATH}")

    # Save metadata
    classes = list(model.classes_)
    meta = {
        "classes"         : classes,
        "feature_cols"    : FEATURE_COLS,
        "cat_features"    : CAT_FEATURES,
        "accuracy"        : round(acc, 4),
        "cat_feature_idx" : cat_feature_indices,
    }
    with open(META_PATH, "w") as f:
        json.dump(meta, f, indent=2)
    print(f"[train] Metadata saved → {META_PATH}")

    return model, meta


def main():
    if not os.path.exists(DATASET_PATH):
        print(f"[ERROR] dataset.csv not found at {DATASET_PATH}")
        sys.exit(1)

    df    = load_and_validate_dataset(DATASET_PATH)
    model, meta = train(df)
    print("\n[train] ✅ Training complete!")
    print(f"  Classes : {meta['classes']}")
    print(f"  Accuracy: {meta['accuracy']}")


if __name__ == "__main__":
    main()
