import { useEffect, useRef, useState, useCallback } from "react";
import { Upload, Camera, Mic, MicOff, Image as ImageIcon } from "lucide-react";
import "./VideoAnalyzer.css";

export default function VideoAnalyzerPage() {
  const [videoFile, setVideoFile] = useState(null);
  const [videoUrl, setVideoUrl] = useState("");
  const [videoResult, setVideoResult] = useState(null);
  const [videoStatusText, setVideoStatusText] = useState("IDLE");
  const [aiDialogue, setAiDialogue] = useState("");
  const [videoError, setVideoError] = useState("");
  const [isSpeaking, setIsSpeaking] = useState(false);
  const [cameraOn, setCameraOn] = useState(false);
  const [micOn, setMicOn] = useState(false);
  const [audioLevel, setAudioLevel] = useState(0);
  const [timeline, setTimeline] = useState([
    { id: '001', title: "System Initialized", state: "success" },
    { id: '002', title: "Awaiting visual/audio input", state: "active" },
    { id: '003', title: "Analyzing risk factors", state: "pending" },
    { id: '004', title: "Generating recommendations", state: "pending" }
  ]);
  
  const videoRef = useRef(null);
  const canvasRef = useRef(null);
  const audioContextRef = useRef(null);
  const analyzerRef = useRef(null);
  const mediaRecorderRef = useRef(null);
  const streamRef = useRef(null);
  const fileInputRef = useRef(null);
  const webSocketRef = useRef(null);
  const processorRef = useRef(null);
  const frameRequestInFlightRef = useRef(false);
  const nextAudioTimeRef = useRef(0);
  const manualDisconnectRef = useRef(false);
  const liveNativeAudioRef = useRef(false);
  const lastHeardAtRef = useRef(0);
  const [lastSpokenSummary, setLastSpokenSummary] = useState("");

  useEffect(() => {
    if (!("speechSynthesis" in window)) return;
    window.speechSynthesis.getVoices();
    const loadVoices = () => window.speechSynthesis.getVoices();
    window.speechSynthesis.onvoiceschanged = loadVoices;
    return () => {
      window.speechSynthesis.cancel();
      window.speechSynthesis.onvoiceschanged = null;
    };
  }, []);

  const stopSpeech = () => {
    if (!("speechSynthesis" in window)) return;
    window.speechSynthesis.cancel();
    setIsSpeaking(false);
  };

  const speakResponse = useCallback((text) => {
    const cleanText = (text || "").trim();
    if (!cleanText || !("speechSynthesis" in window)) {
      if (!("speechSynthesis" in window)) {
        setVideoError("Voice output is not supported in this browser.");
      }
      return;
    }

    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(cleanText);
    utterance.rate = 1.0;
    utterance.pitch = 1.0;
    utterance.volume = 1.0;
    utterance.lang = "en-US";

    const voices = window.speechSynthesis.getVoices();
    const preferredVoice =
      voices.find((voice) => voice.lang === "en-US" && voice.name.includes("Google")) ||
      voices.find((voice) => voice.lang === "en-US") ||
      voices[0];

    if (preferredVoice) {
      utterance.voice = preferredVoice;
    }

    utterance.onstart = () => setIsSpeaking(true);
    utterance.onend = () => setIsSpeaking(false);
    utterance.onerror = () => setIsSpeaking(false);
    window.speechSynthesis.speak(utterance);
  }, []);

  const readApiResponse = async (res) => {
    const contentType = res.headers.get("content-type") || "";
    if (contentType.includes("application/json")) {
      return res.json();
    }
    const text = await res.text();
    return { error: text || `Unexpected ${contentType || "unknown"} response.` };
  };

  const applyVideoResult = useCallback((data, options = {}) => {
    const shouldSpeak = options.speak !== false && !liveNativeAudioRef.current;
    const responseText =
      data.dialogue ||
      data.scene_description ||
      data.gemini_raw_response ||
      "AI analysis complete.";

    setVideoResult(data);
    setAiDialogue(responseText);
    if (shouldSpeak) {
      speakResponse(responseText);
    }
    setVideoError("");
    setTimeline([
      { id: '001', title: "Frame captured", state: "success" },
      { id: '002', title: "Gemini vision response received", state: "success" },
      { id: '003', title: `${data.disaster_type || "Scene"} / ${data.severity || "Unknown"}`, state: "active" },
      { id: '004', title: data.risk_level || "Generating recommendations", state: "pending" }
    ]);
  }, [speakResponse]);

  const getGeminiWebSocketUrl = () => {
    const wsBase = (import.meta.env.VITE_WS_BASE_URL || "").replace(/\/$/, "");
    if (wsBase) {
      return `${wsBase}/api/ws/gemini-live`;
    }

    const apiBase = (import.meta.env.VITE_API_BASE_URL || "").replace(/\/$/, "");
    if (apiBase) {
      return apiBase.replace(/^http/, "ws") + "/api/ws/gemini-live";
    }

    const isDevServerPort = window.location.port && window.location.port !== "8000";
    if (isDevServerPort) {
      return "ws://127.0.0.1:8000/api/ws/gemini-live";
    }

    const protocol = window.location.protocol === "https:" ? "wss:" : "ws:";
    return `${protocol}//${window.location.host}/api/ws/gemini-live`;
  };

  const waitForWebSocketOpen = (ws) => (
    new Promise((resolve, reject) => {
      const timeout = window.setTimeout(() => reject(new Error("Gemini Live connection timed out.")), 8000);

      ws.onopen = () => {
        window.clearTimeout(timeout);
        resolve();
      };

      ws.onerror = () => {
        window.clearTimeout(timeout);
        reject(new Error("Gemini Live WebSocket failed to connect. Confirm the backend is running on port 8000."));
      };
    })
  );

  const stopGeminiLive = (manual = true) => {
    manualDisconnectRef.current = manual;
    liveNativeAudioRef.current = false;
    if (webSocketRef.current) {
      webSocketRef.current.close(1000, manual ? "User stopped Gemini Live" : "Gemini Live cleanup");
      webSocketRef.current = null;
    }
    if (processorRef.current) {
      processorRef.current.disconnect();
      processorRef.current = null;
    }
    if (mediaRecorderRef.current) {
      mediaRecorderRef.current.getTracks().forEach((t) => t.stop());
      mediaRecorderRef.current = null;
    }
    if (audioContextRef.current) {
      audioContextRef.current.close().catch(() => {});
      audioContextRef.current = null;
    }
    setMicOn(false);
    setAudioLevel(0);
  };

  const speakUrdu = (text) => {
    if (!("speechSynthesis" in window)) return;
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.lang = "ur-PK";
    utterance.rate = 1;
    utterance.pitch = 1;
    window.speechSynthesis.cancel();
    window.speechSynthesis.speak(utterance);
  };

  const handleVideoRef = useCallback((node) => {
    videoRef.current = node;
    if (node && streamRef.current) {
      node.srcObject = streamRef.current;
    }
  }, []);

  const analyzeVideo = async (fileOverride = null) => {
    const fileToAnalyze = fileOverride || videoFile;
    if (!fileToAnalyze) return;
    setVideoStatusText("ANALYZING");
    setVideoError("");
    const form = new FormData();
    form.append("frame", fileToAnalyze);
    form.append("source", "upload");
    try {
      const res = await fetch("/api/video/analyze", { method: "POST", body: form });
      const data = await readApiResponse(res);
      if (!res.ok) {
        throw new Error(data.detail || data.error || `Video analysis failed with ${res.status}`);
      }
      applyVideoResult(data);
      setVideoStatusText("COMPLETE");

      const disaster = data.disaster_type || "آفت";
      const severity = data.severity || "متوسط";
      const risk = data.risk_level || "خطرہ موجود ہے";
      const summary = `یہ ${disaster} کی صورتحال ہے، شدت ${severity} ہے، ${risk}.`;
      if (summary !== lastSpokenSummary) {
        setLastSpokenSummary(summary);
        speakUrdu(summary);
      }
    } catch (err) {
      console.error("Video analysis failed:", err);
      setVideoResult(null);
      setAiDialogue("");
      setVideoError(err.message || "Video analysis failed.");
      setVideoStatusText("FAILED");
    }
  };

  const startCamera = async () => {
    if (cameraOn) {
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((t) => t.stop());
        streamRef.current = null;
      }
      setCameraOn(false);
      setVideoStatusText("OFFLINE");
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ 
        video: { 
          width: { ideal: 1280 }, 
          height: { ideal: 720 },
          facingMode: "user"
        }, 
        audio: false 
      });
      streamRef.current = stream;
      setCameraOn(true);
      setVideoError("");
      const readyMessage = 'Camera ready. Say "Hey Commander" when you want AI help.';
      setAiDialogue(readyMessage);
      speakResponse(readyMessage);
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
      }
      setVideoStatusText("CAMERA READY");
    } catch (err) {
      console.error(err);
      setVideoError(err.message || "Camera permission denied or unavailable.");
      setVideoStatusText("DENIED");
    }
  };

  const toggleMicrophone = async () => {
    if (micOn) {
      stopGeminiLive(true);
      return;
    }

    try {
      setVideoError("");
      setVideoStatusText("CONNECTING GEMINI");
      manualDisconnectRef.current = false;
      liveNativeAudioRef.current = true;
      const wsUrl = getGeminiWebSocketUrl();
      const ws = new WebSocket(wsUrl);
      ws.binaryType = "arraybuffer";
      webSocketRef.current = ws;

      ws.onclose = (event) => {
        const stoppedByUser = manualDisconnectRef.current || event.code === 1000;
        setMicOn(false);
        if (stoppedByUser) {
          setVideoStatusText("IDLE");
          return;
        }
        setVideoStatusText("GEMINI DISCONNECTED");
        setVideoError(
          event.reason ||
          `Gemini Live disconnected (${event.code || "unknown"}). Check backend logs, GEMINI_API_KEY, and GEMINI_LIVE_MODEL.`
        );
      };

      ws.onmessage = (event) => {
        if (event.data instanceof ArrayBuffer) {
          if (!audioContextRef.current) return;
          const int16Array = new Int16Array(event.data);
          const float32Array = new Float32Array(int16Array.length);
          for (let i = 0; i < int16Array.length; i++) {
            float32Array[i] = int16Array[i] / 32768.0;
          }
          const audioBuffer = audioContextRef.current.createBuffer(1, float32Array.length, 24000);
          audioBuffer.getChannelData(0).set(float32Array);
          
          const source = audioContextRef.current.createBufferSource();
          source.buffer = audioBuffer;
          source.connect(audioContextRef.current.destination);
          
          const startTime = Math.max(audioContextRef.current.currentTime, nextAudioTimeRef.current || 0);
          source.start(startTime);
          nextAudioTimeRef.current = startTime + audioBuffer.duration;
        } else if (typeof event.data === "string") {
          try {
            const data = JSON.parse(event.data);
            if (data.type === "briefing") {
              applyVideoResult(data.result, { speak: false });
              setVideoStatusText("COMPLETE");
            } else if (data.type === "gemini_text" && data.text) {
              setAiDialogue(data.text);
              setVideoError("");
              setVideoStatusText("GEMINI RESPONDING");
            } else if (data.error) {
              setVideoError(data.error);
              setVideoStatusText("FAILED");
            }
          } catch (e) {
            console.error("WebSocket message parsing error:", e);
          }
        }
      };

      await waitForWebSocketOpen(ws);
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true
        }
      });
      mediaRecorderRef.current = stream;
      setVideoStatusText("MIC CONNECTED");

      const audioContext = new (window.AudioContext || window.webkitAudioContext)({ sampleRate: 16000 });
      audioContextRef.current = audioContext;
      if (audioContext.state === 'suspended') {
        audioContext.resume();
      }
      const analyzer = audioContext.createAnalyser();
      analyzerRef.current = analyzer;
      const source = audioContext.createMediaStreamSource(stream);
      
      const processor = audioContext.createScriptProcessor(4096, 1, 1);
      processorRef.current = processor;
      
      source.connect(analyzer);
      source.connect(processor);
      processor.connect(audioContext.destination);
      
      processor.onaudioprocess = (e) => {
        if (!ws || ws.readyState !== WebSocket.OPEN) return;
        const inputData = e.inputBuffer.getChannelData(0);
        const pcmData = new Int16Array(inputData.length);
        for (let i = 0; i < inputData.length; i++) {
          let s = Math.max(-1, Math.min(1, inputData[i]));
          pcmData[i] = s < 0 ? s * 0x8000 : s * 0x7FFF;
        }
        const u8 = new Uint8Array(pcmData.buffer);
        const chunks = [];
        for (let i = 0; i < u8.length; i += 4096) {
          chunks.push(String.fromCharCode.apply(null, u8.subarray(i, i + 4096)));
        }
        const rms = Math.sqrt(inputData.reduce((sum, sample) => sum + sample * sample, 0) / inputData.length);
        setAudioLevel(Math.min(100, Math.round(rms * 400)));
        if (rms > 0.015) {
          lastHeardAtRef.current = Date.now();
          setVideoStatusText("HEARING YOU");
        }
        const b64 = btoa(chunks.join(''));
        ws.send(JSON.stringify({
          type: "audio",
          data: b64,
          sampleRate: audioContext.sampleRate || 16000
        }));
      };
      
      setMicOn(true);
      setVideoStatusText("GEMINI ACTIVE");
    } catch (err) {
      console.error("Gemini Live failed:", err);
      stopGeminiLive(false);
      setVideoError(err.message || "Microphone or Gemini Live connection failed.");
      setVideoStatusText("FAILED");
    }
  };

  const handleDragOver = (e) => {
    e.preventDefault();
  };

  const handleDrop = (e) => {
    e.preventDefault();
    const files = e.dataTransfer.files;
    if (files.length > 0) {
      const file = files[0];
      if (file.type.startsWith("video/") || file.type.startsWith("image/")) {
        setVideoFile(file);
        setVideoUrl(URL.createObjectURL(file));
      }
    }
  };

  const capturePhoto = () => {
    if (!videoRef.current || !canvasRef.current || !cameraOn) return;
    const video = videoRef.current;
    const canvas = canvasRef.current;
    const ctx = canvas.getContext("2d");
    canvas.width = video.videoWidth || 1280;
    canvas.height = video.videoHeight || 720;
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    
    canvas.toBlob((blob) => {
      if (blob) {
        const file = new File([blob], "capture.jpg", { type: "image/jpeg" });
        setVideoFile(file);
        setVideoUrl(URL.createObjectURL(file));
        // Turn off camera so the user can review the photo, but keep mic on
        if (streamRef.current) {
          streamRef.current.getTracks().forEach((t) => t.stop());
          streamRef.current = null;
        }
        setCameraOn(false);
        setVideoStatusText("CAPTURED");
      }
    }, "image/jpeg", 0.9);
  };

  useEffect(() => {
    if (!cameraOn) return;

    const interval = setInterval(async () => {
      if (!videoRef.current || !canvasRef.current || frameRequestInFlightRef.current) return;
      const video = videoRef.current;
      if (!video.videoWidth || !video.videoHeight) return;
      const canvas = canvasRef.current;
      const ctx = canvas.getContext("2d");
      canvas.width = video.videoWidth || 1280;
      canvas.height = video.videoHeight || 720;
      ctx.drawImage(video, 0, 0, canvas.width, canvas.height);

      canvas.toBlob(async (blob) => {
        if (!blob) return;
        frameRequestInFlightRef.current = true;

        const form = new FormData();
        form.append("frame", blob, "webcam_frame.jpg");
        form.append("source", "webcam");
        try {
          setVideoStatusText("GEMINI ANALYZING");
          const res = await fetch("/api/video/analyze", { method: "POST", body: form });
          const data = await readApiResponse(res);
          if (!res.ok) {
            throw new Error(data.detail || data.error || `Frame analysis failed with ${res.status}`);
          }
          applyVideoResult(data, { speak: false });
          setVideoStatusText(data.gemini_fallback ? "FALLBACK ANALYSIS" : "GEMINI LIVE");

          const disaster = data.disaster_type || "آفت";
          const severity = data.severity || "متوسط";
          const summary = `${disaster} - ${severity}`;
          if (summary !== lastSpokenSummary) {
            setLastSpokenSummary(summary);
            // speakUrdu(summary); // Removed per user request
          }
        } catch (err) {
          console.error("Webcam frame analysis failed:", err);
          setVideoError(err.message || "Webcam frame analysis failed.");
          setVideoStatusText("FAILED");
        } finally {
          frameRequestInFlightRef.current = false;
        }
      }, "image/jpeg");
    }, 6000);

    return () => clearInterval(interval);
  }, [cameraOn, lastSpokenSummary, applyVideoResult]);

  // Gemini Live Camera 1fps Stream
  useEffect(() => {
    if (!cameraOn || !micOn) return;

    const interval = setInterval(() => {
      if (!videoRef.current || !webSocketRef.current || webSocketRef.current.readyState !== WebSocket.OPEN) return;
      if (Date.now() - lastHeardAtRef.current > 2500) return;
      
      const video = videoRef.current;
      const offscreenCanvas = document.createElement("canvas");
      offscreenCanvas.width = 320;
      offscreenCanvas.height = 240;
      const ctx = offscreenCanvas.getContext("2d");
      ctx.drawImage(video, 0, 0, 320, 240);

      offscreenCanvas.toBlob((blob) => {
        if (!blob) return;
        const reader = new FileReader();
        reader.onloadend = () => {
          const b64 = reader.result;
          webSocketRef.current.send(JSON.stringify({ type: "video", data: b64 }));
        };
        reader.readAsDataURL(blob);
      }, "image/jpeg", 0.4);
    }, 1000);

    return () => clearInterval(interval);
  }, [cameraOn, micOn]);

  return (
    <div className="va-root">
      {/* Header */}
      <header className="va-topbar">
        <div className="va-brand">
          <span className="va-dot blue-dot"></span>
          <h1>CrisisLens AI</h1>
          <span className="va-subtitle">LIVE INTELLIGENCE SYSTEM</span>
        </div>
        <div className="va-sys-status">
          <div className="status-item">
            <span className="va-dot green-dot"></span>
            <div>
              <div className="st-label">SYSTEM</div>
              <div className="st-val green-text">ONLINE</div>
            </div>
          </div>
          <div className="status-item">
            <span className="va-dot blue-dot"></span>
            <div>
              <div className="st-label">AI ENGINE</div>
              <div className="st-val blue-text">READY</div>
            </div>
          </div>
          <div className="status-item">
            <span className="va-dot orange-dot"></span>
            <div>
              <div className="st-label">CAMERA</div>
              <div className="st-val orange-text">{cameraOn ? "ACTIVE" : "STANDBY"}</div>
            </div>
          </div>
        </div>
      </header>

      <div className="va-main-grid">
        {/* Left Sidebar */}
        <aside className="va-sidebar-left">
          <div className="va-section-title">CONTROL CENTER</div>
          
          <div className="va-box">
            <div className="va-box-label">MODE</div>
            <div className="va-box-value blue-text">Visual Detection</div>
          </div>

          <div className="va-box">
            <div className="va-box-label">BEST USE</div>
            <div className="va-box-value">Floods  Fires  Smoke</div>
          </div>

          <div className="va-section-title mt-4">RECENT ALERTS</div>
          <div className="va-alert-list">
            <div className="va-alert-item safe">
              <div className="va-al-info">
                <strong>SYSTEM READY</strong>
                <span>Waiting for data...</span>
                <span className="time">--:--</span>
              </div>
              <span className="va-dot green-dot"></span>
            </div>
            {videoResult && (
               <div className={`va-alert-item ${videoResult.severity === 'Critical' || videoResult.severity === 'High' ? 'critical' : videoResult.severity === 'Moderate' ? 'warning' : 'safe'}`}>
                <div className="va-al-info">
                  <strong>{videoResult.disaster_type?.toUpperCase() || "ALERT"}</strong>
                  <span>{videoResult.location || "Detected Area"}</span>
                  <span className="time">Just now</span>
                </div>
                <span className={`va-dot ${videoResult.severity === 'Critical' || videoResult.severity === 'High' ? 'red-dot' : videoResult.severity === 'Moderate' ? 'orange-dot' : 'green-dot'}`}></span>
              </div>
            )}
          </div>
        </aside>

        {/* Center Main */}
        <main className="va-center-main">
          {/* Video Container */}
          <div className="va-video-wrapper">
            <div className="va-vid-header">
              <div className="va-vid-title">
                <span className="va-dot red-dot blink"></span> {micOn ? "GEMINI LIVE CAMERA" : "LIVE CAMERA FEED"}
              </div>
              <div className="va-vid-meta">
                <span>REC</span>
                <span>1080p</span>
                <span>30fps</span>
              </div>
            </div>

            <div 
              className="va-vid-frame"
              onDragOver={handleDragOver}
              onDrop={handleDrop}
            >
              <div className="va-vid-grid-bg"></div>
              
              <div className="va-crosshairs">
                <div className="ch-tl"></div>
                <div className="ch-tr"></div>
                <div className="ch-bl"></div>
                <div className="ch-br"></div>
                <div className="ch-center"></div>
                {cameraOn && <div className="ch-analyzing">ANALYZING FRAME...</div>}
              </div>

              {cameraOn ? (
                <video
                  ref={handleVideoRef}
                  muted
                  autoPlay
                  playsInline
                  className="va-video-element"
                />
              ) : videoUrl ? (
                <video src={videoUrl} autoPlay muted loop className="va-video-element" />
              ) : (
                <div className="va-vid-placeholder">
                  CAMERA OFFLINE
                </div>
              )}

              {(aiDialogue || videoError) && (
                <div className={`va-ai-dialogue ${videoError ? "error" : ""}`}>
                  <div className="va-dialogue-label">{videoError ? "SYSTEM ERROR" : "GEMINI VISION"}</div>
                  <div className="va-dialogue-text">{videoError || aiDialogue}</div>
                  {aiDialogue && !videoError && (
                    <div className="va-voice-controls">
                      <button type="button" onClick={() => speakResponse(aiDialogue)}>
                        Listen
                      </button>
                      <button type="button" onClick={stopSpeech}>
                        Stop
                      </button>
                      {isSpeaking && <span>Speaking...</span>}
                    </div>
                  )}
                </div>
              )}

              <div className="va-vid-footer">
                <div className="va-ai-status">
                  <span className="va-dot orange-dot"></span>
                  AI STATUS: {videoStatusText}
                </div>
                <div className="va-confidence">
                  <span>CONFIDENCE</span>
                  <div className="conf-bar-bg">
                    <div className="conf-bar-fill" style={{ width: videoResult ? `${videoResult.confidence * 100}%` : '78%' }}></div>
                  </div>
                  <span>{videoResult ? Math.round(videoResult.confidence * 100) : 78}%</span>
                </div>
              </div>
            </div>
          </div>

          {/* Controls Bottom */}
          <div className="va-action-bar">
            <button className={`va-action-btn ${cameraOn ? 'active' : ''}`} onClick={startCamera}>
              <Camera size={16} /> START CAMERA
            </button>
            <button className="va-action-btn" onClick={capturePhoto}>
              <ImageIcon size={16} /> TAKE PHOTO
            </button>
            <button className="va-action-btn" onClick={() => fileInputRef.current?.click()}>
              <Upload size={16} /> UPLOAD IMAGE
            </button>
            <button className={`va-action-btn ${micOn ? 'active' : ''}`} onClick={toggleMicrophone}>
              {micOn ? <Mic size={16} /> : <MicOff size={16} />} {micOn ? "GEMINI ACTIVE" : "VOICE INPUT"}
            </button>
            <input
              ref={fileInputRef}
              type="file"
              accept="video/*,image/*"
              style={{ display: "none" }}
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) {
                  setVideoFile(f);
                  setVideoUrl(URL.createObjectURL(f));
                  analyzeVideo(f);
                }
              }}
            />
            <canvas ref={canvasRef} style={{ display: "none" }} />
          </div>
        </main>

        {/* Right Sidebar */}
        <aside className="va-sidebar-right">
          <div className="va-section-title">
            AI ANALYSIS <span className="va-live-badge"><span className="va-dot green-dot blink"></span> LIVE</span>
          </div>

          <div className="va-analysis-block">
            <div className="va-block-label">SEVERITY LEVEL</div>
            <div className="va-severity-selector">
              <div className={`sev-opt ${videoResult?.severity === 'Low' ? 'active' : ''}`}>LOW</div>
              <div className={`sev-opt ${videoResult?.severity === 'Moderate' ? 'active warning' : ''}`}>MED</div>
              <div className={`sev-opt ${videoResult?.severity === 'High' || videoResult?.severity === 'Critical' ? 'active critical' : ''}`}>HIGH</div>
            </div>
          </div>

          <div className="va-analysis-block">
            <div className="va-block-label">DETECTED TAGS</div>
            <div className="va-tags">
              {videoResult ? (
                <>
                  <span className="va-tag">{videoResult.disaster_type || "UNKNOWN"}</span>
                  {videoResult.objects_detected?.map((tag, i) => (
                    <span key={i} className="va-tag">{tag.toUpperCase()}</span>
                  ))}
                  {videoResult.overlay_tags?.map((tag, i) => (
                    <span key={i + 100} className="va-tag">{tag.toUpperCase()}</span>
                  ))}
                </>
              ) : (
                <span className="va-tag-empty" style={{ opacity: 0.5, fontSize: "11px" }}>Awaiting visual/audio data...</span>
              )}
            </div>
          </div>

          <div className="va-analysis-block">
            <div className="va-block-label">AI REPORT</div>
            <div className="va-report-text">
              {videoResult ? (
                <>
                  <p>{videoResult.dialogue || videoResult.scene_description || "Analysis complete."}</p>
                  <br/>
                  {videoResult.timeline?.map((t, i) => <p key={i}>{t}</p>)}
                  <br/>
                  {videoResult.risk_level && <p className="blue-text">Risk Assessment: {videoResult.risk_level.toUpperCase()}</p>}
                  {videoResult.overlay_tags && <p className="blue-text">Recommend: {videoResult.overlay_tags.join(" | ")}</p>}
                  <br/>
                  <p>Confidence: {Math.round(videoResult.confidence * 100)}% | Inference: {videoResult.inference_ms || 0}ms</p>
                </>
              ) : (
                <p style={{ opacity: 0.6 }}>System is idle. Waiting for live camera feed, image upload, or voice input to generate the emergency response report...</p>
              )}
            </div>
          </div>

          <div className="va-analysis-block">
            <div className="va-block-label">VOICE INPUT</div>
            <div className="va-voice-visualizer">
              <div className="bars">
                {Array.from({ length: 30 }).map((_, i) => {
                  const height = micOn ? `${20 + ((i * 37) % 80)}%` : '10%';
                  return <div key={i} className="bar" style={{ height }}></div>;
                })}
              </div>
              <div className="voice-status">{micOn ? (audioLevel > 5 ? `Hearing you (${audioLevel}%)` : "Mic active - speak louder") : "Voice input is off"}</div>
              <button className="va-mic-btn" onClick={toggleMicrophone}>
                <Mic size={16} />
              </button>
            </div>
          </div>
        </aside>
      </div>

      {/* Footer Timeline */}
      <footer className="va-timeline-footer">
        <div className="va-section-title">TIMELINE ANALYSIS</div>
        <div className="va-timeline-track">
          {timeline.map((item) => (
            <div key={item.id} className={`va-tl-node ${item.state}`}>
              <div className="tl-id">F-{item.id}</div>
              <div className="tl-circle"></div>
              <div className="tl-label">{item.title}</div>
            </div>
          ))}
          <div className="tl-line"></div>
        </div>
      </footer>
    </div>
  );
}


