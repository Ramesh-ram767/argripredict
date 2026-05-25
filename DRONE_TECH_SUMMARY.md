# 🛰️ HarvestMind AI Drone Technology - Project Summary

This document summarizes the current state and functionalities implemented in the **AI Drone Technology & Zone Detection** module. This module uses advanced satellite imagery and AI analysis to detect crop health issues and coordinate drone actions.

## 🖥️ Frontend Interface (`agri_map.html`)

### 1. Advanced Mapping
*   **HD Satellite Imagery**: Integrated Esri World Imagery (high-resolution) to replace standard blurry maps.
*   **Dual Layer Toggle**: Switch between **Satellite** and **Street Map** (OpenStreetMap) views.
*   **User Geolocation**: Automatically zooms to the user's current GPS location on startup.

### 2. Interactive Tools
*   **Polygon Drawing**: Professional-grade Leaflet Draw tools to allow farmers to precisely outline their farm boundaries.
*   **Interactive Sidebar**:
    *   **Workflow Tracker**: Visual steps showing the progress from drawing to analysis.
    *   **Live Stats**: Real-time counters for **Problem Zones**, **Total Affected Area (m²)**, **Minimum NDVI**, and **Critical Zones**.
    *   **NDVI Scale**: A color-coded scale (0.0 to 1.0) showing the health threshold (0.4).
    *   **Zone List**: A clickable list of all detected problem areas. Clicking a zone "flies" the map to that specific spot and opens a detailed popup.

### 3. Smart Notifications & Status
*   **API Health Monitor**: A polling system that pings the Python backend every 10 seconds to show if the system is `CONNECTED` or `OFFLINE`.
*   **Toast System**: Sleek popup notifications at the bottom of the screen for success/error messages.
*   **Mock Fallback**: A built-in "Demo Mode" that allows you to see how the system works with simulated data even if the satellite backend is not running.

---

## 🐍 Backend Analysis (`server.py` & `agri_ndvi_backend.py`)

### 1. Satellite Data Pipeline (Google Earth Engine)
*   **Live Connection**: Connects to the **Sentinel-2 (Copernicus)** satellite constellation via GEE.
*   **Real-Time Retrieval**: Fetches multispectral light reflectance data from the **last 30 days** for the exact GPS polygon drawn by the user.
*   **Cloud Masking**: Automatically detects and masks out clouds and cirrus to ensure only clear ground data is used.

### 2. Scientific NDVI Analysis
*   **Formula**: Computes Normalized Difference Vegetation Index: `(NIR - Red) / (NIR + Red)`.
*   **Thresholding**: Identifies all areas where NDVI is below **0.4** (the standard threshold for stressed or unhealthy vegetation).
*   **Averaging**: Calculates the precise average health value for every detected problem zone.

### 3. AI Classification & Drone Logic
*   **Dynamic Severity**: Automatically categorizes zones based on health:
    *   🔴 **Critical (NDVI < 0.2)**: Requires "Emergency Spray".
    *   🟡 **Moderate (NDVI 0.2 - 0.33)**: Requires "Targeted Spray".
    *   🔵 **Low (NDVI 0.33 - 0.4)**: Requires "Monitoring Only".
*   **Contextual Suggestions**: Generates human-readable advice for each zone (e.g., "Urgent irrigation required").

---

## 💾 Data & Export
*   **GeoJSON Standard**: The entire system operates on the GeoJSON format, making it compatible with most modern drone flight software.
*   **Export Feature**: A "Download GeoJSON" button allows the farmer to save the problem zone coordinates to a file for use in their own drone equipment.
*   **Tile Overlay**: The backend generates a temporary map tile URL to overlay the real-time NDVI heatmap directly on the satellite map.

---

## 🚀 How to Run
1.  **Frontend**: Run `npm run dev`.
2.  **Backend**: Open a separate terminal and run `python server.py`.
3.  **Access**: Navigate to the Drone section from your dashboard.

---
*Last Updated: May 2, 2026*
