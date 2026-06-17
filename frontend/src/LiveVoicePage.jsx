import React, { useEffect, useRef, useState } from "react";
import "./LiveVoicePage.css"; 

const WS_URL = "ws://127.0.0.1:8000/api/ws/gemini-live";

export default function LiveVoicePage() {
  const [status, setStatus] = useState("idle");
  const [messages, setMessages] = useState([]);
  const [isCameraOn, setIsCameraOn] = useState(false);
  const [questionText, setQuestionText] = useState("");
  const [selectedPhoto, setSelectedPhoto] = useState(null); // base64 string
  
  const wsRef = useRef(null);
  const mediaRecorderRef = useRef(null);
  const audioCtxRef = useRef(null);
  const videoRef = useRef(null);
  const canvasRef = useRef(null);
  const streamIntervalRef = useRef(null);

  // Initialize WebSocket connection
  useEffect(() => {
    const ws = new WebSocket(WS_URL);
    ws.binaryType = "arraybuffer";

    ws.onopen = () => {
      setStatus("connected");
      console.log("[LiveVoice] WebSocket opened");
    };
    
    ws.onmessage = (ev) => {
      if (typeof ev.data === "string") {
        console.log("[LiveVoice] Received text:", ev.data);
        try {
          const payload = JSON.parse(ev.data);
          if (payload.type === "briefing") {
            setMessages((prev) => [...prev, { role: "system", content: "Briefing Ready: " + JSON.stringify(payload.result) }]);
          }
        } catch(e) {
          setMessages((prev) => [...prev, { role: "system", content: ev.data }]);
        }
      } else {
        // Handle binary audio from Gemini
        const buf = ev.data;
        const audioCtx = audioCtxRef.current ?? new (window.AudioContext || window.webkitAudioContext)();
        audioCtxRef.current = audioCtx;
        
        audioCtx.decodeAudioData(buf, (decoded) => {
          const src = audioCtx.createBufferSource();
          src.buffer = decoded;
          src.connect(audioCtx.destination);
          src.start();
        });
      }
    };
    
    ws.onclose = () => setStatus("closed");
    ws.onerror = (e) => console.error("[LiveVoice] WebSocket error:", e);
    
    wsRef.current = ws;

    return () => {
      ws.close();
      stopMic();
      stopCamera();
    };
  }, []);

  // Audio capture
  const startMic = async () => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const mediaRecorder = new MediaRecorder(stream, { mimeType: "audio/webm;codecs=opus" });
      mediaRecorderRef.current = mediaRecorder;

      mediaRecorder.ondataavailable = async (e) => {
        const blob = e.data;
        if (blob.size > 0 && wsRef.current?.readyState === WebSocket.OPEN) {
          const arrayBuffer = await blob.arrayBuffer();
          const b64 = btoa(new Uint8Array(arrayBuffer).reduce((data, byte) => data + String.fromCharCode(byte), ''));
          wsRef.current.send(JSON.stringify({ type: "audio", data: b64 }));
        }
      };

      mediaRecorder.start(250); 
      setStatus("recording");
    } catch (err) {
      console.error("Failed to start microphone:", err);
      alert("Could not access microphone.");
    }
  };

  const stopMic = () => {
    if (mediaRecorderRef.current) {
      mediaRecorderRef.current.stop();
      mediaRecorderRef.current.stream.getTracks().forEach((t) => t.stop());
    }
    setStatus("connected");
  };

  // Video capture
  const startCamera = async () => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: true });
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
      }
      setIsCameraOn(true);
      
      // Send frames periodically
      streamIntervalRef.current = setInterval(() => {
        sendVideoFrame();
      }, 1000); // 1 FPS
      
    } catch (err) {
      console.error("Error accessing camera:", err);
      alert("Could not access camera.");
    }
  };

  const stopCamera = () => {
    if (streamIntervalRef.current) clearInterval(streamIntervalRef.current);
    if (videoRef.current && videoRef.current.srcObject) {
      videoRef.current.srcObject.getTracks().forEach(track => track.stop());
      videoRef.current.srcObject = null;
    }
    setIsCameraOn(false);
  };

  const sendVideoFrame = () => {
    if (!videoRef.current || !canvasRef.current || wsRef.current?.readyState !== WebSocket.OPEN) return;
    const ctx = canvasRef.current.getContext('2d');
    canvasRef.current.width = videoRef.current.videoWidth;
    canvasRef.current.height = videoRef.current.videoHeight;
    ctx.drawImage(videoRef.current, 0, 0);
    const b64 = canvasRef.current.toDataURL("image/jpeg", 0.7);
    wsRef.current.send(JSON.stringify({ type: "video", data: b64 }));
  };

  const takePhoto = () => {
    if (!videoRef.current || !canvasRef.current) return;
    const ctx = canvasRef.current.getContext('2d');
    canvasRef.current.width = videoRef.current.videoWidth;
    canvasRef.current.height = videoRef.current.videoHeight;
    ctx.drawImage(videoRef.current, 0, 0);
    const b64 = canvasRef.current.toDataURL("image/jpeg", 0.9);
    setSelectedPhoto(b64);
  };

  const handleFileUpload = (e) => {
    const file = e.target.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (event) => {
      setSelectedPhoto(event.target.result);
    };
    reader.readAsDataURL(file);
  };

  const askQuestion = () => {
    if (!questionText.trim() && !selectedPhoto) return;
    if (wsRef.current?.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify({ 
        type: "question", 
        text: questionText,
        image: selectedPhoto 
      }));
      setMessages((prev) => [...prev, { role: "user", content: questionText || "[Sent an image]" }]);
      setQuestionText("");
      setSelectedPhoto(null);
    }
  };

  return (
    <div className="page-container" style={{ padding: '2rem', maxWidth: '1000px', margin: '0 auto', color: '#fff' }}>
      <h1 style={{ fontSize: '2.5rem', marginBottom: '1rem', color: '#e0e0e0' }}>🎙️ Live Voice & Vision Commander</h1>
      <p style={{ marginBottom: '2rem', color: '#a0a0a0' }}>
        Speak directly or use your camera to report incidents. The model analyzes audio and vision in real-time.
      </p>

      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '2rem' }}>
        {/* Left Column: Camera and Image */}
        <div style={{ backgroundColor: '#1a1a1a', padding: '1.5rem', borderRadius: '12px', border: '1px solid #333' }}>
          <h2 style={{ fontSize: '1.2rem', marginBottom: '1rem' }}>Camera & Vision</h2>
          
          <div style={{ marginBottom: '1rem', position: 'relative', background: '#000', borderRadius: '8px', overflow: 'hidden', minHeight: '200px', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
            <video ref={videoRef} autoPlay playsInline muted style={{ width: '100%', display: isCameraOn ? 'block' : 'none' }} />
            <canvas ref={canvasRef} style={{ display: 'none' }} />
            {!isCameraOn && <p style={{ color: '#666' }}>Camera is Off</p>}
          </div>

          <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap', marginBottom: '1rem' }}>
            {!isCameraOn ? (
              <button onClick={startCamera} style={{ backgroundColor: '#4caf50', color: 'white', border: 'none', padding: '8px 16px', borderRadius: '6px', cursor: 'pointer' }}>Start Camera</button>
            ) : (
              <button onClick={stopCamera} style={{ backgroundColor: '#f44336', color: 'white', border: 'none', padding: '8px 16px', borderRadius: '6px', cursor: 'pointer' }}>Stop Camera</button>
            )}
            
            <button onClick={takePhoto} disabled={!isCameraOn} style={{ backgroundColor: '#2196f3', color: 'white', border: 'none', padding: '8px 16px', borderRadius: '6px', cursor: isCameraOn ? 'pointer' : 'not-allowed', opacity: isCameraOn ? 1 : 0.5 }}>Take Photo</button>
            
            <label style={{ backgroundColor: '#9c27b0', color: 'white', padding: '8px 16px', borderRadius: '6px', cursor: 'pointer', display: 'inline-block' }}>
              Upload Photo
              <input type="file" accept="image/*" onChange={handleFileUpload} style={{ display: 'none' }} />
            </label>
          </div>

          {selectedPhoto && (
            <div style={{ marginTop: '1rem', background: '#222', padding: '10px', borderRadius: '8px' }}>
              <p style={{ marginBottom: '5px', fontSize: '0.9rem' }}>Selected Photo:</p>
              <img src={selectedPhoto} alt="Selected" style={{ width: '100%', maxHeight: '200px', objectFit: 'contain', borderRadius: '4px' }} />
              <button onClick={() => setSelectedPhoto(null)} style={{ marginTop: '5px', backgroundColor: '#555', color: 'white', border: 'none', padding: '4px 8px', borderRadius: '4px', cursor: 'pointer', fontSize: '0.8rem' }}>Clear Photo</button>
            </div>
          )}
        </div>

        {/* Right Column: Audio & Chat */}
        <div style={{ backgroundColor: '#1a1a1a', padding: '1.5rem', borderRadius: '12px', border: '1px solid #333', display: 'flex', flexDirection: 'column' }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '1.5rem' }}>
            <div>
              <span style={{ fontSize: '1.1rem', marginRight: '10px' }}>Connection:</span>
              <span style={{ padding: '4px 10px', borderRadius: '20px', fontSize: '0.9rem', fontWeight: 'bold', backgroundColor: status === 'connected' ? '#2e7d32' : status === 'recording' ? '#c62828' : '#424242' }}>
                {status.toUpperCase()}
              </span>
            </div>
            <div>
              {status === "connected" && (
                <button onClick={startMic} style={{ backgroundColor: '#1976d2', color: 'white', border: 'none', padding: '8px 16px', borderRadius: '6px', cursor: 'pointer', fontWeight: 'bold' }}>▶️ Start Speaking</button>
              )}
              {status === "recording" && (
                <button onClick={stopMic} style={{ backgroundColor: '#d32f2f', color: 'white', border: 'none', padding: '8px 16px', borderRadius: '6px', cursor: 'pointer', fontWeight: 'bold' }}>⏹ Stop</button>
              )}
            </div>
          </div>

          {/* Ask Question Area */}
          <div style={{ display: 'flex', gap: '10px', marginBottom: '1.5rem' }}>
            <input 
              type="text" 
              value={questionText}
              onChange={(e) => setQuestionText(e.target.value)}
              placeholder="Ask a question about the photo..." 
              style={{ flex: 1, padding: '10px', borderRadius: '6px', border: '1px solid #444', backgroundColor: '#111', color: '#fff' }}
              onKeyDown={(e) => e.key === 'Enter' && askQuestion()}
            />
            <button onClick={askQuestion} style={{ backgroundColor: '#ff9800', color: 'white', border: 'none', padding: '10px 20px', borderRadius: '6px', cursor: 'pointer', fontWeight: 'bold' }}>Ask</button>
          </div>

          <div style={{ flex: 1, backgroundColor: '#0d0d0d', padding: '1rem', borderRadius: '8px', overflowY: 'auto', maxHeight: '350px' }}>
            {messages.length === 0 ? (
              <p style={{ color: '#666', textAlign: 'center', marginTop: '2rem' }}>Waiting for analysis...</p>
            ) : (
              messages.map((msg, idx) => (
                <div key={idx} style={{ marginBottom: '10px', padding: '10px', backgroundColor: msg.role === 'user' ? '#1e3a8a' : '#263238', borderRadius: '6px', alignSelf: msg.role === 'user' ? 'flex-end' : 'flex-start' }}>
                  <strong>{msg.role === 'user' ? 'You: ' : 'Gemini: '}</strong>
                  {msg.content}
                </div>
              ))
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
