# 🌱 HarvestMind (AgriPredict) Deployment Guide

This guide outlines how to deploy your full-stack Node.js + Python + MySQL + Google Earth Engine application to production. Since your project leverages multiple languages and systems, follow these structured instructions to ensure a seamless setup.

---

## 📋 Architectural Overview

The architecture follows a secure **API Gateway** pattern:

```
Frontend (Browser)  ───>  Node.js API (Port 5000)  ───>  Python ML Service (Port 5001)  ───>  Google Earth Engine
```

The frontend **NEVER** talks to the Python ML service directly. This protects your ML infrastructure, centralized authentication, and prevents CORS issues. The Node.js server proxies all requests to the ML service.

To deploy successfully, your hosting platform must support:
1. **Node.js (v18+) Environment**: Runs the Express server (`server/index.ts`) and serves the static HTML/JS pages in `client/`.
2. **Python (v3.10+) Environment**: Runs the CatBoost and XGBoost ML prediction models and the Flask server for Google Earth Engine (GEE).
3. **MySQL (v8.0+) Database**: Stores users, crops, predictions, marketplace listings, PMFBY insurance registrations, and chats.
4. **Google Earth Engine API Access**: Authenticates satellite requests securely via ENV variables.

---

## 🗄️ Step 1: Database Migration & Setup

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

## 🛰️ Step 2: Google Earth Engine (GEE) Authentication

In production, the Flask server cannot prompt you to copy/paste an authentication code via browser. You must authenticate using a **GCP Service Account**.

1. Go to the [Google Cloud Console](https://console.cloud.google.com/).
2. Create a new Service Account and give it access to Google Earth Engine API.
3. Generate a JSON private key file for the Service Account.
4. Open the JSON file in a text editor, copy its entire contents, and set it as an Environment Variable in your deployment host:
   `GEE_CREDENTIALS_JSON='{ "type": "service_account", "project_id": ... }'`

The Python service (`agri_ndvi_backend.py`) is programmed to detect this variable automatically and authenticate headlessly, preventing you from needing to commit `.json` files to Git.

---

## ☁️ Step 3: Choose a Deployment Strategy

There are two primary ways to deploy your multi-language app for production:

### 🌟 Option A: Deploying to Railway (Recommended)

Railway is excellent for hybrid applications because you can spin up a MySQL database, a Node service, and a Python service side-by-side. 
**WARNING:** Because this is a monorepo, auto-detection will fail. You must configure the services manually.

1. **Deploy MySQL Database**:
   * Click **New Project** -> **Provision MySQL**.

2. **Deploy the Node.js API Gateway**:
   * Connect your GitHub Repository (the root folder).
   * Go to **Settings**:
     * Root Directory: `/`
     * Build Command: `npm run build`
     * Start Command: `npm run start`
   * Add Environment Variables:
     * `DATABASE_URL` (Bind to the Railway MySQL connection string)
     * `SESSION_SECRET` (A strong random string)
     * `ML_SERVICE_URL` (Leave blank for now, we will add it after Step 3)
     * `WEATHER_API_KEY` & `GEMINI_API_KEY`
   * Generate Domain. Verify it's running via `https://your-domain/health`.

3. **Deploy the Python ML Service**:
   * Connect the exact same GitHub Repository again as a new service.
   * Go to **Settings**:
     * Root Directory: `/ml-service`
     * Start Command: `gunicorn main:app --bind 0.0.0.0:$PORT`
   * Add Environment Variables:
     * `GEE_CREDENTIALS_JSON` (Your Google Cloud JSON string)
   * Generate Domain. Verify it's running via `https://your-ml-domain/health`.

4. **Link Them Together**:
   * Copy the ML Service domain.
   * Paste it into the Node API Gateway's `ML_SERVICE_URL` environment variable.

### 📦 Option B: Containerization with Docker Compose (Universal)

Never use `CMD process1 & process2` in a production Dockerfile. Instead, use `docker-compose` to run isolated, scalable containers.

Create a `docker-compose.yml` in your root directory:

```yaml
version: '3.8'

services:
  node-backend:
    build: 
      context: .
      dockerfile: Dockerfile.node
    ports:
      - "5000:5000"
    environment:
      - DATABASE_URL=${DATABASE_URL}
      - ML_SERVICE_URL=http://ml-backend:5001
    depends_on:
      - ml-backend

  ml-backend:
    build:
      context: ./ml-service
      dockerfile: Dockerfile.python
    ports:
      - "5001:5001"
    environment:
      - GEE_CREDENTIALS_JSON=${GEE_CREDENTIALS_JSON}
```
*(You will need to create separate Dockerfiles for Node and Python).*

---

## 🚀 Final Production Checklist

DO NOT DEPLOY until you have verified the following:

* [ ] **No Secrets Committed**: Ensure `.env` and `api-key.json` are strictly ignored in `.gitignore`.
* [ ] **Health Routes**: Verify `/health` on Node and `/health` on Python return `200 OK` locally.
* [ ] **Local Production Build**: Run `npm run build` and `npm start` locally. It must work before cloud deployment.
* [ ] **Local WSGI Server**: Navigate to `ml-service` and run `gunicorn main:app` (Mac/Linux) or `waitress-serve --port=5001 main:app` (Windows). It must boot without crashing.
* [ ] **ML Proxying Verified**: Draw a polygon on the map locally and ensure the Network tab shows a call to `/api/ml/analyze` (NOT `127.0.0.1:5001/analyze`).
* [ ] **GEE Authentication**: Ensure `GEE_CREDENTIALS_JSON` is populated in the cloud.
* [ ] **Database Connection**: Run `npm run db:push` against your production MySQL instance.
