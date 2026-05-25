# 🌱 HarvestMind (AgriPredict) Deployment Guide

This guide outlines how to deploy your full-stack Node.js + Python + MySQL + Google Earth Engine application to production. Since your project leverages multiple languages and systems, follow these structured instructions to ensure a seamless setup.

---

## 📋 Architectural Overview

To deploy successfully, your hosting platform must support:
1. **Node.js (v18+) Environment**: Runs the Express server (`server/index.ts`) and serves the static HTML/JS pages in `public/`.
2. **Python (v3.8+) Environment**: Runs the CatBoost and XGBoost ML prediction scripts (`predict_yield.py`, `predict_fertilizer.py`) and the Flask server (`server.py`) for Google Earth Engine (GEE).
3. **MySQL (v8.0+) Database**: Stores users, crops, predictions, marketplace listings, PMFBY insurance registrations, and chats.
4. **Google Earth Engine API Access**: Authenticates satellite requests.

---

## 🛠️ Step 1: Make Frontend API URLs Dynamic

Currently, your frontend files hardcode `http://127.0.0.1:5001` for the Flask GEE server. When deployed, your browser will try to contact `127.0.0.1` on your local computer, which will fail. 

### 🔧 Code Patch for `public/agri_map.html` and `public/spray_map.html`

Update the backend URL logic to check if the user is running locally or in production.

For example, replace:
```javascript
const backendUrl = "http://127.0.0.1:5001/analyze";
```
With:
```javascript
const isLocal = window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1';
const backendUrl = isLocal ? "http://127.0.0.1:5001/analyze" : "https://your-flask-backend.onrender.com/analyze";
```

Do the same for the API health checks and mock endpoints, e.g.:
```javascript
const isLocal = window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1';
const flaskBaseUrl = isLocal ? "http://127.0.0.1:5001" : "https://your-flask-backend.onrender.com";

// Use flaskBaseUrl dynamically in your fetches:
const r = await fetch(`${flaskBaseUrl}/`, { ... });
const res = await fetch(`${flaskBaseUrl}/weather-timeseries/mock`, { ... });
```

---

## 🗄️ Step 2: Database Migration & Setup

Your project uses **Drizzle ORM** with MySQL. You can use any cloud MySQL provider (such as **Railway**, **Aiven**, **AWS RDS**, or **DigitalOcean**).

1. Spin up a new MySQL Database on your provider.
2. Retrieve the connection string. It will look like:
   `mysql://username:password@host:port/database`
3. Configure your production environment variable:
   `DATABASE_URL="mysql://your_username:your_password@your_host:3306/your_db"`
4. Push your schema to the database from your local machine (referencing your remote DB URL):
   ```bash
   DATABASE_URL="your_remote_db_url" npm run db:push
   ```

---

## 🛰️ Step 3: Google Earth Engine (GEE) Authentication

In production, the Flask server cannot prompt you to copy/paste an authentication code via browser. You must authenticate using a **GCP Service Account**.

1. Go to the [Google Cloud Console](https://console.cloud.google.com/).
2. Create a new Service Account and give it access to Google Earth Engine API.
3. Generate a JSON private key file (`api-key-gee.json`) for the Service Account.
4. Upload or supply the JSON credentials in your production host.
5. In your production startup code, authenticate the Earth Engine client using the private key:
   ```python
   # Inside server.py or agri_ndvi_backend.py:
   import ee
   
   def initialize_earth_engine():
       try:
           # Authenticate using private key file
           credentials = ee.ServiceAccountCredentials(
               "your-service-account-email@gserviceaccount.com", 
               "path/to/api-key-gee.json"
           )
           ee.Initialize(credentials)
           print("Earth Engine successfully initialized with Service Account key.")
       except Exception as e:
           print(f"Failed to initialize Earth Engine: {e}")
   ```

---

## ☁️ Step 4: Choose a Deployment Strategy

There are two primary ways to deploy your multi-language app:

### 🌟 Option A: Deploying to Railway (Recommended)

Railway is excellent for hybrid applications because you can easily spin up a MySQL database, a Node service, and a Python service side-by-side.

1. **Deploy MySQL Database**:
   * Click **New Project** -> **Provision MySQL**.
2. **Deploy the Node.js Backend & Frontend**:
   * Connect your GitHub Repository.
   * Add Environment Variables:
     * `DATABASE_URL` (Bind to the Railway MySQL connection string)
     * `PORT` (usually `5000` or automatically managed by Railway)
     * `SESSION_SECRET` (A strong random string)
   * Railway will automatically detect the Node.js project, run `npm run build`, and launch the web server.
3. **Deploy the Flask Backend (NDVI/GEE)**:
   * Deploy the same repository as a separate service on Railway.
   * Set the Start Command to: `python server.py`.
   * Add the required environment variables (GEE Service Account credentials, etc.).
   * Retrieve the public domain Railway gives this service and insert it into the frontend's dynamic `flaskBaseUrl` check.

### 📦 Option B: Containerization with Docker (Universal Deployment)

You can containerize both servers and run them under a single port or host them anywhere that supports Docker (Render, Railway, AWS ECS, DigitalOcean App Platform).

Here is a sample `Dockerfile` to run both services together:

```dockerfile
# Use an official Python runtime with Node installed
FROM nikolaik/python-nodejs:python3.10-nodejs18-slim

WORKDIR /app

# Install system dependencies
RUN apt-get update && apt-get install -y --no-install-recommends \
    build-essential \
    && rm -rf /var/lib/apt/lists/*

# Copy and install Node packages
COPY package*.json ./
RUN npm install

# Copy and install Python packages
COPY requirements.txt ./
RUN pip install --no-cache-dir -r requirements.txt

# Copy the rest of the application
COPY . .

# Build Vite frontend assets & Express code
RUN npm run build

# Expose Node Port (5000) and Flask Port (5001)
EXPOSE 5000
EXPOSE 5001

# Start both servers (using a process manager or a simple shell script)
CMD python server.py & npm run start
```

---

## 🚀 Checklist to Confirm Readiness

* [x] **Python Dependencies**: Created `requirements.txt` with all ML and GEE libraries.
* [ ] **Dynamic API URLs**: Updated hardcoded `127.0.0.1:5001` URLs in `agri_map.html` and `spray_map.html` to toggle dynamically between localhost (for dev) and production URLs.
* [ ] **Database URL**: Set `DATABASE_URL` to point to a production-ready MySQL instance.
* [ ] **GEE Authentication**: Created a GCP Service Account JSON key for Earth Engine headless authentication.
* [ ] **API Keys**: Configured Google Gemini API and OpenWeather API keys in the production environment settings.
