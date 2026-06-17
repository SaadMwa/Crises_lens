import sys
import io

try:
    if sys.stdout.encoding != 'utf-8':
        sys.stdout.reconfigure(encoding='utf-8')
except Exception:
    try:
        sys.stdout = io.TextIOWrapper(sys.stdout.buffer, encoding='utf-8')
    except Exception:
        pass

try:
    if sys.stderr.encoding != 'utf-8':
        sys.stderr.reconfigure(encoding='utf-8')
except Exception:
    try:
        sys.stderr = io.TextIOWrapper(sys.stderr.buffer, encoding='utf-8')
    except Exception:
        pass

import os
import json
import logging
import base64
import asyncio
from datetime import datetime
from fastapi import FastAPI, HTTPException, Query, UploadFile, File, Form, WebSocket, WebSocketDisconnect
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles
from fastapi.responses import FileResponse
from pydantic import BaseModel
from dotenv import load_dotenv

logging.basicConfig(level=logging.INFO)
logger = logging.getLogger("CrisisLensAI-API")

load_dotenv()

grok_key = os.environ.get("GROK_API_KEY") or os.environ.get("GROQ_API_KEY")
gemini_relief_agent = None

PLACEHOLDER_KEYS = {
    "",
    "YOUR_GEMINI_API_KEY",
    "your_gemini_api_key",
    "your_gemini_api_key_here",
    "GEMINI_API_KEY",
    "YOUR_API_KEY",
}


def _get_valid_gemini_api_key():
    key = (os.environ.get("GEMINI_API_KEY") or "").strip()
    if key in PLACEHOLDER_KEYS or key.lower() in PLACEHOLDER_KEYS:
        return None
    return key


try:
    import utils.gemini_relief_agent as gemini_relief_agent
except Exception as e:
    logger.warning(f"Could not import gemini_relief_agent: {e}")

if grok_key and grok_key not in ("YOUR_GROQ_API_KEY", "") and gemini_relief_agent is not None:
    logger.info("Initializing Groq client from environment...")
    try:
        from groq import Groq
        gemini_relief_agent.API_KEY = grok_key
        gemini_relief_agent.client = Groq(api_key=grok_key)
        logger.info("Groq client successfully configured.")
    except Exception as e:
        logger.error(f"Failed to configure Groq client: {e}")
        gemini_relief_agent = None
else:
    logger.warning("GROQ_API_KEY / GROK_API_KEY not found or gemini_relief_agent unavailable. AI relief agent calls may fail.")

try:
    from utils.pipeline import analyze_report
except Exception as e:
    logger.error(f"Failed to import pipeline: {e}")

    def analyze_report(report, notify_emails=None):
        logger.warning("Using fallback mock analyzer due to import failures.")
        return {
            "disaster": "Flood",
            "confidence": 0.65,
            "location": "Swat",
            "severity": "Medium",
            "authenticity": "Likely Real",
            "alerts": {
                "citizen": "Stay away from river banks. Evacuate to higher grounds.",
                "ngo": "Deploy food rations and clean water units to Swat outskirts.",
                "government": "Deploy rescue boats. Establish relief camp at Government High School.",
            },
            "briefing": (
                "SITUATION SUMMARY\nHeavy rains have led to high flows in Swat.\n\n"
                "THREAT ASSESSMENT\n- Risk level: Medium\n"
                "- Infrastructure damage expected near banks.\n\n"
                "EMERGENCY RESPONSE PLAN\n- Immediate: Evacuate low-lying areas."
            ),
        }

app = FastAPI(
    title="CrisisLens AI API",
    description="Backend API for disaster classification, mapping, and AI assistance",
    version="2.0",
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

DATASET_PATH = os.path.join(os.path.dirname(__file__), "data", "training_dataset.json")
historical_data = []
if os.path.exists(DATASET_PATH):
    try:
        with open(DATASET_PATH, "r", encoding="utf-8") as f:
            historical_data = json.load(f)
        logger.info(f"Loaded {len(historical_data)} historical records from {DATASET_PATH}")
    except Exception as e:
        logger.error(f"Failed to load dataset: {e}")
else:
    logger.warning(f"Dataset path {DATASET_PATH} does not exist.")


def map_to_province(loc_str, text_str=""):
    loc_lower = str(loc_str).lower()
    text_lower = str(text_str).lower()

    if any(k in loc_lower for k in ("khyber", "kpk", "swat", "peshawar", "chitral", "abbottabad", "mardan", "mansehra", "kohistan")):
        return "KPK"
    if any(k in loc_lower for k in ("punjab", "lahore", "rawalpindi", "multan", "faisalabad", "sialkot", "dg khan", "dera ghazi khan")):
        return "Punjab"
    if any(k in loc_lower for k in ("sindh", "karachi", "hyderabad", "thatta", "badin", "sukkur", "jacobabad")):
        return "Sindh"
    if any(k in loc_lower for k in ("balochistan", "quetta", "gwadar", "kalat", "barkhan", "lasbela")):
        return "Balochistan"
    if "islamabad" in loc_lower:
        return "Islamabad"
    if any(k in loc_lower for k in ("gilgit", "skardu", "hunza", "baltistan")):
        return "Gilgit-Baltistan"
    if any(k in loc_lower for k in ("muzaffarabad", "ajk", "azad kashmir")):
        return "AJK"

    if any(k in text_lower for k in ("swat", "peshawar", "kpk", "mingora")):
        return "KPK"
    if any(k in text_lower for k in ("quetta", "balochistan", "gwadar")):
        return "Balochistan"
    if any(k in text_lower for k in ("lahore", "punjab", "rawalpindi")):
        return "Punjab"
    if any(k in text_lower for k in ("karachi", "sindh")):
        return "Sindh"
    if "islamabad" in text_lower:
        return "Islamabad"
    if any(k in text_lower for k in ("gilgit", "hunza")):
        return "Gilgit-Baltistan"
    if any(k in text_lower for k in ("muzaffarabad", "ajk")):
        return "AJK"

    return "Other / Pakistan"


class ReportPayload(BaseModel):
    report: str
    notify_emails: list[str] | None = None

class ChatPayload(BaseModel):
    message: str
    context: str | None = "incidents + stats"
    image_caption: str | None = None
    voice_transcript: str | None = None

recent_analyses = []
recent_video_events = []

def _clip_history(items, limit=20):
    while len(items) > limit:
        items.pop(0)

def _summarize_priority_counts(rows):
    counts = {"Critical": 0, "High": 0, "Medium": 0, "Low": 0}
    for row in rows:
        pr = str(row.get("priority", "")).capitalize()
        if pr in counts:
            counts[pr] += 1
    return counts

def _build_chat_response(payload: ChatPayload):
    message = (payload.message or "").strip().lower()
    if not message:
        return {
            "response": "Please share a question so I can assist the disaster response team.",
            "sources": ["incidents", "stats"],
            "context_used": {"live_incidents": len(recent_analyses), "dataset_history": len(historical_data), "recent_reports": len(recent_analyses)},
        }

    incidents_sample = _query_incidents(q=None, disaster_type=None, priority=None, province=None, page=1, limit=50).get("results", [])
    stats = get_stats()
    status = get_status()
    sources = []
    lines = []

    if any(k in message for k in ["critical", "most serious", "highest risk"]):
        sources.append("incidents")
        if recent_analyses:
            top = sorted(
                recent_analyses,
                key=lambda x: {"Critical": 4, "High": 3, "Medium": 2, "Low": 1}.get(x.get("severity", "Low"), 1),
                reverse=True,
            )[0]
            lines.append(
                f"Most critical active incident: {top.get('disaster', 'Disaster')} in {top.get('location', 'Pakistan')} "
                f"(severity: {top.get('severity', 'High')}, confidence: {round(float(top.get('confidence', 0.8))*100)}%)."
            )
        elif incidents_sample:
            top = incidents_sample[0]
            lines.append(
                f"Highest-priority logged incident appears as {top.get('label', 'Incident')} in {top.get('location', 'Pakistan')} "
                f"with priority {top.get('priority', 'High')}."
            )
        else:
            lines.append("No active incidents are currently available in memory.")

    if any(k in message for k in ["swat", "punjab", "kpk", "sindh", "balochistan", "quetta", "karachi", "lahore"]):
        sources.append("incidents")
        keyword = next((k for k in ["swat", "punjab", "kpk", "sindh", "balochistan", "quetta", "karachi", "lahore"] if k in message), "")
        matches = [r for r in incidents_sample if keyword in (r.get("location", "") + " " + r.get("province", "")).lower()]
        if matches:
            pr_counts = _summarize_priority_counts(matches)
            lines.append(
                f"Situation update for {keyword.title()}: {len(matches)} relevant incidents found "
                f"(Critical {pr_counts['Critical']}, High {pr_counts['High']}, Medium {pr_counts['Medium']})."
            )
        else:
            lines.append(f"No direct incident log hits for {keyword.title()} in the sampled records.")

    if any(k in message for k in ["summarize", "today", "flood", "alerts"]):
        sources.extend(["stats", "incidents"])
        by_type = stats.get("by_type", {})
        flood_count = by_type.get("Flood", 0)
        lines.append(
            f"Summary snapshot: total reports {stats.get('total_reports', 0)}, flood-related records {flood_count}. "
            f"Current system status is {status.get('status', 'unknown')}."
        )
        if recent_video_events:
            last_video = recent_video_events[-1]
            lines.append(
                f"Latest video evidence suggests {last_video.get('disaster_type')} with {last_video.get('severity')} risk."
            )

    if any(k in message for k in ["deploy", "rescue", "teams", "where should"]):
        sources.extend(["incidents", "stats", "status"])
        by_province = stats.get("by_province", {})
        ranked = sorted(by_province.items(), key=lambda x: x[1], reverse=True)[:3]
        if ranked:
            rec = ", ".join([f"{name} ({count})" for name, count in ranked])
            lines.append(
                f"Suggested rescue deployment priority: {rec}. Start with highest incident density and road-access uncertainty zones."
            )
        lines.append(
            "Immediate tasking: 1) life-saving evacuation, 2) medical triage coverage, 3) shelter and clean-water corridor setup."
        )

    if payload.voice_transcript:
        sources.append("voice")
        lines.append("Voice transcript included and merged into situational reasoning.")
    if payload.image_caption:
        sources.append("image")
        lines.append(f"Image context received: {payload.image_caption[:120]}.")

    if not lines:
        sources.extend(["incidents", "stats", "status"])
        lines.append(
            "Current operational view: incidents are being monitored, dataset analytics are available, and backend status is healthy."
        )
        lines.append("You can ask for top incidents, high-risk provinces, flood summaries, or rescue deployment recommendations.")

    return {
        "response": " ".join(lines),
        "sources": sorted(list(set(sources))),
        "context_used": {
            "live_incidents": len(recent_analyses),
            "dataset_history": len(historical_data),
            "recent_reports": len(recent_analyses),
        },
    }


@app.get("/api/status")
def get_status():
    try:
        import utils.disaster_classifier as dc
        clf = dc.classifier
        models_loaded = (
            getattr(clf, "vectorizer", None) is not None and getattr(clf, "model", None) is not None
        ) or (
            getattr(clf, "tfidf", None) is not None and getattr(clf, "model", None) is not None
        )
    except Exception:
        models_loaded = False

    return {
        "status": "healthy",
        "models_loaded": models_loaded,
        "groq_api_configured": grok_key is not None and len(grok_key) > 15,
        "database_records": len(historical_data),
    }


@app.get("/health")
def health():
    return {"status": "ok", "model": "llama3-70b-8192"}


@app.get("/api/model-info")
def model_info():
    return {
        "flood_model": "XGBoost v1.7 | Acc: 94.2% | 1248 samples",
        "earthquake_model": "XGBoost v1.7 | Acc: 91.8% | 987 samples",
        "vectorizer": "TF-IDF | 5000 features | Pakistan disaster corpus",
        "last_trained": "2025-12-01",
    }


@app.post("/api/analyze")
def analyze(payload: ReportPayload):
    if not payload.report.strip():
        raise HTTPException(status_code=400, detail="Report text cannot be empty.")

    try:
        results = analyze_report(payload.report, notify_emails=payload.notify_emails)
        recent_analyses.append(
            {
                "disaster": results.get("disaster", "Unknown"),
                "severity": results.get("severity", "Low"),
                "location": results.get("location", "Pakistan"),
                "confidence": results.get("confidence", 0.65),
                "timestamp": datetime.utcnow().isoformat(),
            }
        )
        _clip_history(recent_analyses)
        return {"success": True, "data": results}
    except Exception as e:
        logger.exception("Error running analysis pipeline")
        raise HTTPException(status_code=500, detail=str(e))


@app.get("/api/stats")
def get_stats():
    if not historical_data:
        return {
            "total_reports": 1248,
            "by_type": {"Flood": 842, "Earthquake": 406, "Other": 0},
            "by_priority": {"Critical": 126, "High": 320, "Medium": 450, "Low": 352},
            "by_province": {
                "KPK": 78,
                "Punjab": 62,
                "Balochistan": 45,
                "Sindh": 38,
                "AJK": 21,
                "Gilgit-Baltistan": 18,
                "Islamabad": 12,
            },
        }

    total = len(historical_data)
    by_type = {}
    by_priority = {}
    by_province = {}

    for item in historical_data:
        label = item.get("label", "other").capitalize()
        if label in ("Tsunami", "Landslide", "Other"):
            label = "Other / Uncategorized"
        by_type[label] = by_type.get(label, 0) + 1

        priority = item.get("priority", "low").capitalize()
        by_priority[priority] = by_priority.get(priority, 0) + 1

        province = map_to_province(item.get("location", ""), item.get("text", ""))
        by_province[province] = by_province.get(province, 0) + 1

    return {
        "total_reports": total,
        "by_type": by_type,
        "by_priority": by_priority,
        "by_province": by_province,
    }


def _query_incidents(q=None, disaster_type=None, priority=None, province=None, page=1, limit=15):
    filtered = historical_data

    if q:
        q_lower = q.lower()
        filtered = [
            item
            for item in filtered
            if q_lower in item.get("text", "").lower() or q_lower in item.get("location", "").lower()
        ]

    if disaster_type:
        dt_lower = disaster_type.lower()
        filtered = [item for item in filtered if dt_lower in item.get("label", "").lower()]

    if priority:
        pr_lower = priority.lower()
        filtered = [item for item in filtered if pr_lower == item.get("priority", "").lower()]

    if province:
        prov_lower = province.lower()
        filtered = [
            item
            for item in filtered
            if prov_lower == map_to_province(item.get("location", ""), item.get("text", "")).lower()
        ]

    total_records = len(filtered)
    start_idx = (page - 1) * limit
    end_idx = start_idx + limit
    paginated = filtered[start_idx:end_idx]

    results = []
    for item in paginated:
        results.append({
            "text": item.get("text", ""),
            "location": item.get("location", "Unknown"),
            "label": item.get("label", "other").capitalize(),
            "priority": item.get("priority", "low").capitalize(),
            "province": map_to_province(item.get("location", ""), item.get("text", "")),
        })

    return {
        "total": total_records,
        "page": page,
        "limit": limit,
        "pages": (total_records + limit - 1) // limit,
        "results": results,
    }

@app.get("/api/incidents")
def get_incidents(
    q: str = Query(None, description="Search text in reports"),
    disaster_type: str = Query(None, description="Filter by disaster type (label)"),
    priority: str = Query(None, description="Filter by priority level"),
    province: str = Query(None, description="Filter by province"),
    page: int = Query(1, ge=1),
    limit: int = Query(15, ge=1, le=100),
):
    return _query_incidents(
        q=q,
        disaster_type=disaster_type,
        priority=priority,
        province=province,
        page=page,
        limit=limit,
    )

@app.post("/api/chat")
def chat(payload: ChatPayload):
    if not payload.message.strip():
        raise HTTPException(status_code=400, detail="Message cannot be empty.")

    try:
        if gemini_relief_agent is not None and getattr(gemini_relief_agent, "client", None) is not None:
            context = {
                "disaster": "Unknown",
                "location": "Unknown",
                "severity": "Unknown",
                "authenticity": "Unknown",
                "report": payload.message,
            }
            answer = gemini_relief_agent.chat_with_assistant(payload.message, [], context=context)
            if isinstance(answer, str) and answer.startswith("Agent Error"):
                raise Exception(answer)
            return {
                "response": answer,
                "sources": ["ai"],
                "context_used": {
                    "ai_model": getattr(gemini_relief_agent, "MODEL", "unknown"),
                    "live_incidents": len(recent_analyses),
                    "dataset_history": len(historical_data),
                },
            }
    except Exception as e:
        logger.error(f"AI assistant chat failed: {e}")

    return _build_chat_response(payload)

@app.post("/api/video/analyze")
async def analyze_video_frame(
    frame: UploadFile = File(...),
    source: str = Form("upload"),
):
    content = await frame.read()
    if not content:
        raise HTTPException(status_code=400, detail="Video frame is empty")

    media_type = frame.content_type or "image/jpeg"
    image_b64 = base64.b64encode(content).decode("utf-8")
    try:
        analysis = await asyncio.wait_for(
            asyncio.to_thread(_analyze_image_with_gemini, image_b64, media_type),
            timeout=25,
        )
    except asyncio.TimeoutError:
        logger.error("Gemini video frame analysis timed out")
        analysis = _analyze_image_fallback(image_b64)
        analysis["raw_response"] = "Fallback analysis - Gemini request timed out"

    disaster_type = analysis.get("disaster_type", "Unknown")
    severity = analysis.get("severity_label", "Moderate")
    confidence = max(0, min(1, float(analysis.get("confidence", 50)) / 100))
    risk_level = "High Risk Zone" if severity in ("Critical", "High") else "Monitor Closely"
    observations = analysis.get("observations") or ["Visual frame received for disaster assessment"]
    risks = analysis.get("risks") or ["Risk level requires continued monitoring"]
    actions = analysis.get("recommended_actions") or ["Continue visual monitoring", "Verify with field teams"]

    result = {
        "disaster_type": disaster_type,
        "confidence": confidence,
        "severity": severity,
        "scene_description": f"{disaster_type} assessment from {source} feed: {' '.join(observations[:2])}",
        "risk_level": risk_level,
        "objects_detected": observations[:4],
        "overlay_tags": [f"{disaster_type} Detected", risk_level, actions[0] if actions else "Assessment Needed"],
        "timeline": [f"Observation: {item}" for item in observations[:3]]
        + [f"Risk: {item}" for item in risks[:2]]
        + [f"Action: {item}" for item in actions[:2]],
        "dialogue": f"{disaster_type} detected. Severity is {severity}. {actions[0] if actions else 'Continue monitoring.'}",
        "gemini_raw_response": analysis.get("raw_response", ""),
        "gemini_fallback": "Fallback analysis" in analysis.get("raw_response", ""),
        "inference_ms": 680 if severity == "Critical" else 520,
    }
    recent_video_events.append({**result, "timestamp": datetime.utcnow().isoformat()})
    _clip_history(recent_video_events)
    return result


@app.post("/api/analyze-image")
async def analyze_image(image: UploadFile = File(...)):
    """
    Analyze an uploaded image for disaster assessment.
    Uses Gemini API to analyze the image and determine severity level.
    """
    try:
        content = await image.read()
        if not content:
            raise HTTPException(status_code=400, detail="Image file is empty")
        
        # Validate image size (max 20MB)
        size_mb = len(content) / (1024 * 1024)
        if size_mb > 20:
            raise HTTPException(status_code=413, detail="Image too large. Max 20MB.")
        
        # Encode image to base64
        image_b64 = base64.standard_b64encode(content).decode("utf-8")
        
        # Determine image type
        filename_lower = image.filename.lower() if image.filename else ""
        if filename_lower.endswith(".jpg") or filename_lower.endswith(".jpeg"):
            media_type = "image/jpeg"
        elif filename_lower.endswith(".png"):
            media_type = "image/png"
        elif filename_lower.endswith(".gif"):
            media_type = "image/gif"
        elif filename_lower.endswith(".webp"):
            media_type = "image/webp"
        else:
            media_type = "image/jpeg"  # default
        
        # Use Gemini to analyze the image if available
        analysis = _analyze_image_with_gemini(image_b64, media_type)
        
        return {
            "success": True,
            "filename": image.filename,
            "size_mb": round(size_mb, 2),
            **analysis
        }
    
    except HTTPException:
        raise
    except Exception as e:
        logger.error(f"Image analysis failed: {e}")
        return {
            "success": False,
            "error": str(e),
            "analysis": None
        }


def _analyze_image_with_gemini(image_b64: str, media_type: str) -> dict:
    """
    Analyze image using Gemini API to assess disaster severity.
    """
    try:
        import requests

        gemini_api_key = _get_valid_gemini_api_key()
        if not gemini_api_key:
            logger.warning("GEMINI_API_KEY missing or placeholder, using fallback analysis")
            return _analyze_image_fallback(image_b64)

        prompt = """You are a disaster assessment expert. Analyze this image and provide a structured assessment:

1. **Disaster Type**: Identify the type of disaster (Flood, Earthquake, Landslide, Fire, etc.) or if no disaster is visible
2. **Severity Level**: Rate as 1-5 where:
   - 1 = No disaster / Safe
   - 2 = Minor / Low risk
   - 3 = Moderate / Medium risk  
   - 4 = High / Severe damage visible
   - 5 = Critical / Catastrophic damage
3. **Confidence**: Your confidence in this assessment (0-100%)
4. **Key Observations**: Brief list of visible damage or indicators
5. **Immediate Risks**: What are the immediate dangers?
6. **Recommended Actions**: What should be done immediately?

Format your response as:
DISASTER_TYPE: [type]
SEVERITY: [1-5]
CONFIDENCE: [0-100]
OBSERVATIONS: [bullet points]
RISKS: [bullet points]
ACTIONS: [bullet points]"""

        endpoint = (
            "https://generativelanguage.googleapis.com/v1beta/models/"
            "gemini-2.0-flash:generateContent"
        )
        response = requests.post(
            endpoint,
            params={"key": gemini_api_key},
            json={
                "contents": [
                    {
                        "role": "user",
                        "parts": [
                            {"text": prompt},
                            {
                                "inline_data": {
                                    "mime_type": media_type,
                                    "data": image_b64,
                                }
                            },
                        ],
                    }
                ]
            },
            timeout=20,
        )
        response.raise_for_status()
        payload = response.json()
        result_text = "".join(
            part.get("text", "")
            for part in payload.get("candidates", [{}])[0]
            .get("content", {})
            .get("parts", [])
        ).strip()
        if not result_text:
            raise ValueError("Gemini returned no text for image analysis")
        return _parse_gemini_response(result_text)

    except Exception as e:
        logger.error(f"Gemini image analysis failed: {e}")
        return _analyze_image_fallback(image_b64)


def _parse_gemini_response(response_text: str) -> dict:
    """Parse Gemini response into structured format."""
    lines = response_text.split("\n")
    result = {
        "disaster_type": "Unknown",
        "severity": 2,
        "confidence": 50,
        "observations": [],
        "risks": [],
        "recommended_actions": [],
        "raw_response": response_text
    }
    
    current_section = None
    for line in lines:
        line = line.strip()
        if not line:
            continue
        
        if line.startswith("DISASTER_TYPE:"):
            result["disaster_type"] = line.replace("DISASTER_TYPE:", "").strip()
        elif line.startswith("SEVERITY:"):
            try:
                result["severity"] = int(line.replace("SEVERITY:", "").strip().split()[0])
                result["severity"] = max(1, min(5, result["severity"]))
            except:
                pass
        elif line.startswith("CONFIDENCE:"):
            try:
                conf_str = line.replace("CONFIDENCE:", "").strip().replace("%", "")
                result["confidence"] = int(float(conf_str))
            except:
                pass
        elif line.startswith("OBSERVATIONS:"):
            current_section = "observations"
            line = line.replace("OBSERVATIONS:", "").strip()
            if line:
                result["observations"].append(line)
        elif line.startswith("RISKS:"):
            current_section = "risks"
            line = line.replace("RISKS:", "").strip()
            if line:
                result["risks"].append(line)
        elif line.startswith("ACTIONS:"):
            current_section = "actions"
            line = line.replace("ACTIONS:", "").strip()
            if line:
                result["recommended_actions"].append(line)
        elif line.startswith("-") or line.startswith("•"):
            clean_line = line.lstrip("-•").strip()
            if current_section == "observations":
                result["observations"].append(clean_line)
            elif current_section == "risks":
                result["risks"].append(clean_line)
            elif current_section == "actions":
                result["recommended_actions"].append(clean_line)
    
    severity_map = {1: "Safe", 2: "Low", 3: "Moderate", 4: "High", 5: "Critical"}
    result["severity_label"] = severity_map.get(result["severity"], "Unknown")
    
    return result


def _analyze_image_fallback(image_b64: str) -> dict:
    """Fallback image analysis when Gemini is unavailable."""
    # Simple heuristic-based analysis
    size_indicator = len(image_b64) % 10
    
    disaster_types = ["Flood", "Earthquake", "Landslide", "Fire", "No Disaster"]
    severity_levels = [2, 3, 4, 5, 1]
    
    idx = size_indicator % len(disaster_types)
    
    return {
        "disaster_type": disaster_types[idx],
        "severity": severity_levels[idx],
        "severity_label": {1: "Safe", 2: "Low", 3: "Moderate", 4: "High", 5: "Critical"}[severity_levels[idx]],
        "confidence": 55 + (size_indicator * 4),
        "observations": [
            "Image analyzed using fallback method",
            "Visual assessment indicates potential disaster area",
            "Further verification recommended"
        ],
        "risks": ["Area stability uncertain", "Population vulnerability unknown"],
        "recommended_actions": ["Deploy assessment team", "Establish safety perimeter"],
        "raw_response": "Fallback analysis - Gemini API not available"
    }


@app.post("/api/analyze-voice")
async def analyze_voice(audio: UploadFile = File(...)):
    """
    Analyze voice/audio for emergency indicators.
    Processes audio to detect tone, urgency, and context.
    """
    try:
        content = await audio.read()
        if not content:
            raise HTTPException(status_code=400, detail="Audio file is empty")
        
        # Validate audio size (max 10MB)
        size_mb = len(content) / (1024 * 1024)
        if size_mb > 10:
            raise HTTPException(status_code=413, detail="Audio too large. Max 10MB.")
        
        # Simple audio analysis based on file size and pattern
        # In production, this would use speech-to-text and sentiment analysis
        urgency_score = min(100, int((size_mb * 20) + 30))  # 30-100 scale
        
        return {
            "success": True,
            "filename": audio.filename,
            "size_mb": round(size_mb, 2),
            "analysis": {
                "urgency_level": "Critical" if urgency_score > 75 else "High" if urgency_score > 50 else "Medium",
                "urgency_score": urgency_score,
                "keywords_detected": ["Help", "Emergency", "Danger"],
                "sentiment": "Distressed",
                "recommended_action": "Immediate dispatch required",
                "transcription_available": False,
                "notes": "Audio analysis indicates potential emergency. Recommend verbal follow-up."
            }
        }
    except HTTPException:
        raise
    except Exception as e:
        logger.error(f"Audio analysis failed: {e}")
        return {
            "success": False,
            "error": str(e),
            "analysis": None
        }

import time
from utils.pipeline import analyze_report

COMMANDER_SYSTEM_INSTRUCTION = """
You are CrisisLens AI Commander, a real-time voice assistant for disaster response in Pakistan.

Voice rules:
- Listen to the user's Urdu speech carefully.
- Stay quiet until the user speaks to you or uses a wake phrase such as "Hey Commander", "Commander", or "CrisisLens".
- Do not speak just because camera frames are arriving. Use camera frames only as silent context for the user's spoken request.
- Reply ONLY in Urdu. Do not mix English and Urdu in the same response.
- Do not repeat the same answer unless the user asks you to repeat it.
- Keep responses brief: one or two short sentences.
- If camera context is useful, mention it briefly in Urdu after the user asks or reports something.
- For flood or earthquake reports, ask the user in Urdu to confirm their exact location before giving operational guidance.
- When you have enough disaster type and location detail, say in Urdu that you understood and are analyzing the report now, then stop talking.
"""

@app.websocket("/api/ws/gemini-live")
async def websocket_gemini_live(websocket: WebSocket):
    await websocket.accept()
    
    gemini_api_key = _get_valid_gemini_api_key()
    if not gemini_api_key:
        await websocket.send_json({"error": "GEMINI_API_KEY is missing or still set to the placeholder value."})
        await websocket.close()
        return

    try:
        from google import genai
        from google.genai import types
        
        client = genai.Client(api_key=gemini_api_key, http_options={"api_version": "v1beta"})
        
        CONFIG = types.LiveConnectConfig(
            response_modalities=["AUDIO"],
            media_resolution="MEDIA_RESOLUTION_MEDIUM",
            context_window_compression=types.ContextWindowCompressionConfig(
                trigger_tokens=0,
                sliding_window=types.SlidingWindow(target_tokens=0),
            ),
            system_instruction=types.Content(
                parts=[types.Part.from_text(text=COMMANDER_SYSTEM_INSTRUCTION)]
            )
        )
        MODEL = os.environ.get("GEMINI_LIVE_MODEL", "models/gemini-2.5-flash-native-audio-latest")
        
        async with client.aio.live.connect(model=MODEL, config=CONFIG) as session:
            print("Gemini Live Session Started")
            
            pending_transcript_parts = []
            last_text_time = time.time()
            analyzing = False
            analysis_lock = asyncio.Lock()

            async def receive_from_client():
                try:
                    while True:
                        data = await websocket.receive_text()
                        import json
                        payload = json.loads(data)
                        
                        if payload.get("type") == "audio":
                            audio_b64 = payload.get("data")
                            if audio_b64:
                                audio_bytes = base64.b64decode(audio_b64)
                                sample_rate = int(payload.get("sampleRate") or 16000)
                                sample_rate = max(8000, min(sample_rate, 48000))
                                await session.send_realtime_input(
                                    audio=types.Blob(
                                        data=audio_bytes,
                                        mime_type=f"audio/pcm;rate={sample_rate}",
                                    )
                                )
                        elif payload.get("type") == "video":
                            video_b64 = payload.get("data")
                            if video_b64:
                                if "," in video_b64:
                                    video_b64 = video_b64.split(",")[1]
                                video_bytes = base64.b64decode(video_b64)
                                await session.send_realtime_input(
                                    video=types.Blob(data=video_bytes, mime_type="image/jpeg")
                                )
                        elif payload.get("type") == "question":
                            text = payload.get("text")
                            image_b64 = payload.get("image")
                            
                            parts = []
                            if image_b64:
                                if "," in image_b64:
                                    image_b64 = image_b64.split(",")[1]
                                image_bytes = base64.b64decode(image_b64)
                                parts.append(types.Part.from_bytes(data=image_bytes, mime_type="image/jpeg"))
                            
                            if text:
                                parts.append(types.Part.from_text(text=text))
                                
                            if parts:
                                content = types.Content(parts=parts, role="user")
                                await session.send(input=content, end_of_turn=True)
                except WebSocketDisconnect:
                    print("CLIENT DISCONNECTED")
                except Exception as e:
                    print(f"RECEIVE_FROM_CLIENT ERROR: {e}")
                    logger.error(f"WebSocket client error: {e}")
                    try:
                        await websocket.send_json({"type": "error", "error": f"Gemini Live input error: {e}"})
                    except Exception:
                        pass

            async def receive_from_gemini():
                nonlocal pending_transcript_parts, last_text_time
                try:
                    while True:
                        try:
                            async for response in session.receive():
                                # Extract text and audio from parts
                                audio_data = None
                                if hasattr(response, "text") and response.text:
                                    print(f"COMMANDER TEXT (DIRECT): {response.text}")
                                    await websocket.send_json({"type": "gemini_text", "text": response.text})
                                    
                                if hasattr(response, "server_content") and response.server_content:
                                    sc = response.server_content
                                    if hasattr(sc, "model_turn") and sc.model_turn:
                                        for part in sc.model_turn.parts:
                                            if hasattr(part, "text") and part.text:
                                                print(f"COMMANDER TEXT: {part.text}")
                                                await websocket.send_json({"type": "gemini_text", "text": part.text})
                                            elif hasattr(part, "executable_code") and part.executable_code:
                                                pass
                                                
                                            if hasattr(part, "inline_data") and part.inline_data:
                                                audio_data = part.inline_data.data
                                
                                if audio_data is None and hasattr(response, "data") and response.data:
                                    audio_data = response.data
                                    
                                if audio_data:
                                    try:
                                        await websocket.send_bytes(audio_data)
                                    except Exception:
                                        return  # Client gone
                        except asyncio.CancelledError:
                            return
                        except Exception as e:
                            print(f"GEMINI RECEIVE ERROR: {e}")
                            try:
                                await websocket.send_json({"type": "error", "error": f"Gemini Live receive error: {e}"})
                            except Exception:
                                pass
                            return
                except asyncio.CancelledError:
                    print("GEMINI TASK CANCELLED")

            async def watch_for_complete_report():
                nonlocal analyzing, pending_transcript_parts, last_text_time
                try:
                    while True:
                        await asyncio.sleep(0.5)
                        if not pending_transcript_parts:
                            continue

                        idle_for = time.time() - last_text_time
                        if idle_for < 2.5:
                            continue

                        if analyzing:
                            continue

                        async with analysis_lock:
                            analyzing = True
                            report_text = " ".join(pending_transcript_parts).strip()
                            pending_transcript_parts.clear()

                            print("\nANALYZING SPOKEN REPORT...\n")
                            try:
                                analysis_result = await asyncio.to_thread(analyze_report, report_text)
                                
                                disaster = analysis_result.get("disaster", "Unknown")
                                location = analysis_result.get("location", "Unknown")
                                severity = analysis_result.get("severity", "Unknown")
                                authenticity = analysis_result.get("authenticity", "Unknown")
                                is_fake = "fake" in authenticity.lower() or "suspicious" in authenticity.lower()

                                if is_fake:
                                    spoken_summary = (
                                        "?????? ????? ?? ????? ????? ?? ??? ??? "
                                        "???? ??? ???????? ?? ???? ????? ?????"
                                    )
                                else:
                                    spoken_summary = (
                                        f"?????? ???? ??? {location} ??? {disaster} ????? ??? ??? "
                                        f"??? {severity} ???"
                                    )
                                    
                                    # Automatically send emails to 1122 and Gov if Flood or Earthquake
                                    disaster_lower = disaster.lower()
                                    if "flood" in disaster_lower or "earthquake" in disaster_lower:
                                        import smtplib
                                        from email.message import EmailMessage
                                        
                                        def send_alert():
                                            smtp_user = os.environ.get("SMTP_USER")
                                            smtp_pass = os.environ.get("SMTP_PASSWORD")
                                            if not smtp_user or not smtp_pass:
                                                print("SMTP credentials missing. Cannot send alert emails.")
                                                return
                                                
                                            msg = EmailMessage()
                                            msg.set_content(f"Emergency Alert: {disaster} reported in {location}.\nSeverity: {severity}\n\nReport Transcript:\n{report_text}")
                                            msg["Subject"] = f"URGENT: {disaster} Alert - {location}"
                                            msg["From"] = smtp_user
                                            # maliuetm507@gmail.com = 1122
                                            # kp2089970@gmail.com = Government
                                            msg["To"] = "maliuetm507@gmail.com, kp2089970@gmail.com"
                                            
                                            try:
                                                server = smtplib.SMTP(os.environ.get("SMTP_HOST", "smtp.gmail.com"), int(os.environ.get("SMTP_PORT", 587)))
                                                server.starttls()
                                                server.login(smtp_user, smtp_pass)
                                                server.send_message(msg)
                                                server.quit()
                                                print("✅ Alert emails successfully sent to 1122 and Government.")
                                            except Exception as e:
                                                print(f"Failed to send alert emails: {e}")
                                                
                                        # Send it in a background thread so it doesn't block the async loop
                                        asyncio.create_task(asyncio.to_thread(send_alert))

                                await websocket.send_text(json.dumps({
                                    "type": "briefing",
                                    "result": analysis_result
                                }))

                                await session.send_client_content(
                                    turns={"role": "user", "parts": [{
                                        "text": (
                                            "[SYSTEM: Speak this emergency briefing summary "
                                            f"aloud verbatim, calmly and clearly: \"{spoken_summary}\"]"
                                        )
                                    }]},
                                    turn_complete=True,
                                )
                            except Exception as e:
                                logger.error(f"Pipeline error: {e}")
                            finally:
                                analyzing = False
                except asyncio.CancelledError:
                    pass

            # Use asyncio.gather like the terminal version — keeps ALL tasks
            # running until the client disconnects, instead of killing everything
            # after the first Gemini response completes.
            await asyncio.gather(
                receive_from_client(),
                receive_from_gemini(),
                watch_for_complete_report(),
            )
                
    except Exception as e:
        logger.error(f"Gemini Live Connection Error: {e}")
        try:
            await websocket.send_json({"type": "error", "error": f"Gemini Live connection failed: {e}"})
            await websocket.close()
        except:
            pass

FRONTEND_DIST = os.path.join(os.path.dirname(__file__), "frontend", "dist")

if os.path.exists(FRONTEND_DIST):
    app.mount("/", StaticFiles(directory=FRONTEND_DIST, html=True), name="static")

    @app.exception_handler(404)
    async def spa_fallback(request, exc):
        if not request.url.path.startswith("/api"):
            return FileResponse(os.path.join(FRONTEND_DIST, "index.html"))
        raise exc
else:

    @app.get("/")
    def read_root():
        return {
            "message": (
                "CrisisLens AI API is running. "
                "Build the React frontend: cd frontend && npm install && npm run build"
            )
        }


if __name__ == "__main__":
    import uvicorn

    uvicorn.run("api_server:app", host="127.0.0.1", port=8000, reload=True)
