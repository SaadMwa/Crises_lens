# CrisisLensAI

CrisisLensAI is a React + FastAPI disaster intelligence platform for flood and earthquake monitoring, predictions, analytics, mapping, and AI-assisted crisis response support.

## Overview

This project brings together:
- a React frontend (Vite) with role-based command center UI,
- a FastAPI backend exposing the ML/AI pipeline,
- disaster classification and severity prediction utilities,
- map and alerting components,
- AI-based relief planning helpers,
- local datasets and trained model artifacts.

---

## Project Structure

- `api_server.py` — FastAPI backend entry point
- `frontend/` — React UI (Home, Live Map, Analytics, Prediction, Command Center)
- `utils/` — classification, severity prediction, alerts, maps, and AI integration
- `models/` — pre-trained model files and encoders
- `data/` — datasets and training assets
- `tests/` — automated tests
- `requirements.txt` — Python dependencies
- `.env.example` — example environment file

---

## Requirements

- Python 3.10+
- Node.js 18+ and npm
- Groq API key for AI relief planning features

---

## Installation

### Backend

```bash
python -m venv venv
.\venv\Scripts\activate
pip install -r requirements.txt
copy .env.example .env
```

Update `.env` with your `GROQ_API_KEY`.

### Frontend

```bash
cd frontend
npm install
```

---

## Running the App

**Terminal 1 — Backend (port 8000):**

```bash
python -m uvicorn api_server:app --reload
```

**Terminal 2 — Frontend dev server (port 5173):**

```bash
cd frontend
npm run dev
```

Open http://localhost:5173 in your browser. The Vite dev server proxies `/api` requests to the FastAPI backend.

### Production build

```bash
cd frontend
npm run build
python -m uvicorn api_server:app --host 0.0.0.0 --port 8000
```

The built React app is served from `frontend/dist` by FastAPI.

---

## Environment Variables

- `GROQ_API_KEY` — required for AI relief planning (also accepts `GROK_API_KEY`)
- `GEMINI_API_KEY` — optional, for Gemini integrations
- `GOOGLE_CLOUD_PROJECT` — optional

Do not commit your real `.env` file.

---

## API Endpoints

| Method | Endpoint | Description |
|--------|----------|-------------|
| GET | `/api/status` | Health and model status |
| POST | `/api/analyze` | Run disaster analysis pipeline |
| GET | `/api/stats` | Aggregated dataset statistics |
| GET | `/api/incidents` | Searchable historical incidents |

---

## Testing

```bash
pytest
```

---

## Summary

CrisisLensAI combines a React command center with a Python AI pipeline for disaster intelligence and response workflows in Pakistan.
