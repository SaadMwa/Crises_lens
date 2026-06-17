import React, { useState, useEffect, useRef } from "react";
import { 
  Bot, Mic, MicOff, Send, Volume2, Upload, Trash2, 
  Activity, Database, AlertTriangle, CloudRain, Wind, 
  Thermometer, ShieldAlert, Navigation, User, Map, AlertCircle
} from "lucide-react";
import "./AIAssistant.css";

const SUGGESTIONS = [
  "Is it safe to go outside during the flood alert?",
  "What emergency supplies do I need?",
  "How to protect my family during an earthquake?",
  "What does Critical severity mean?",
  "Best evacuation routes in Sindh?",
  "Symptoms of waterborne diseases?"
];

const API_BASE_URL = (import.meta.env.VITE_API_BASE_URL || "").replace(/\/$/, "");

const readApiResponse = async (res) => {
  const contentType = res.headers.get("content-type") || "";
  if (contentType.includes("application/json")) {
    return res.json();
  }

  const text = await res.text();
  return {
    error: text || `Unexpected ${contentType || "unknown"} response from assistant service.`
  };
};

const ParticlesOverlay = () => {
  const canvasRef = useRef(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    let particles = [];
    
    const resizeCanvas = () => {
      canvas.width = window.innerWidth;
      canvas.height = window.innerHeight;
    };
    resizeCanvas();
    window.addEventListener('resize', resizeCanvas);
    
    for (let i = 0; i < 40; i++) {
      particles.push({ 
        x: Math.random() * canvas.width, 
        y: Math.random() * canvas.height, 
        r: Math.random() * 1.5 + 0.5, 
        dx: (Math.random() - 0.5) * 0.3, 
        dy: (Math.random() - 0.5) * 0.3, 
        o: Math.random() * 0.5 + 0.2 
      });
    }
    
    let animationFrameId;
    const animateParticles = () => {
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      particles.forEach(p => {
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
        ctx.fillStyle = `rgba(72, 241, 240, ${p.o})`;
        ctx.fill();
        p.x += p.dx;
        p.y += p.dy;
        if (p.x < 0 || p.x > canvas.width) p.dx *= -1;
        if (p.y < 0 || p.y > canvas.height) p.dy *= -1;
      });
      animationFrameId = requestAnimationFrame(animateParticles);
    };
    animateParticles();
    
    return () => {
      window.removeEventListener('resize', resizeCanvas);
      cancelAnimationFrame(animationFrameId);
    };
  }, []);

  return <canvas ref={canvasRef} className="particles-overlay" />;
};

export default function AIAssistantPage() {
  const [chatInput, setChatInput] = useState("");
  const [chatLoading, setChatLoading] = useState(false);
  const [chatMessages, setChatMessages] = useState([]);
  const [showSuggestions, setShowSuggestions] = useState(true);
  const [selectedImage, setSelectedImage] = useState(null);
  const [imagePreview, setImagePreview] = useState(null);
  const chatContainerRef = useRef(null);
  const messagesEndRef = useRef(null);
  const fileInputRef = useRef(null);

  const scrollToBottom = () => {
    if (messagesEndRef.current) {
      messagesEndRef.current.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      return;
    }
    if (chatContainerRef.current) {
      chatContainerRef.current.scrollTop = chatContainerRef.current.scrollHeight;
    }
  };

  useEffect(() => {
    scrollToBottom();
  }, [chatMessages, chatLoading]);

  const sendChat = async (messageOverride = "") => {
    const msg = (messageOverride || chatInput).trim();
    if (!msg) return;
    
    setShowSuggestions(false);
    setChatMessages((prev) => [...prev, { role: "user", text: msg }]);
    setChatInput("");
    setChatLoading(true);
    
    try {
      const res = await fetch(`${API_BASE_URL}/api/chat`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          message: msg,
          context: "incidents + stats + status + recent reports"
        }),
      });
      const data = await readApiResponse(res);
      const assistantText = res.ok
        ? data.response || data.answer || "Unable to generate response."
        : data.error || data.detail || `Assistant service returned ${res.status}.`;
      setChatMessages((prev) => [
        ...prev,
        { role: "assistant", text: assistantText }
      ]);
    } catch (err) {
      console.error("AI chat request failed:", err);
      setChatMessages((prev) => [
        ...prev,
        { role: "assistant", text: "Assistant is temporarily unavailable. Please retry in a moment." }
      ]);
    } finally {
      setChatLoading(false);
    }
  };

  const clearChat = () => {
    setChatMessages([]);
    setShowSuggestions(true);
  };

  const handleKey = (e) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      sendChat();
    }
  };

  const handleImageSelect = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;

    // Validate file size (max 20MB)
    if (file.size > 20 * 1024 * 1024) {
      alert("Image too large. Maximum 20MB allowed.");
      return;
    }

    setSelectedImage(file);

    // Create preview
    const reader = new FileReader();
    reader.onload = (event) => {
      setImagePreview(event.target.result);
    };
    reader.readAsDataURL(file);
  };

  const clearImage = () => {
    setSelectedImage(null);
    setImagePreview(null);
    if (fileInputRef.current) {
      fileInputRef.current.value = "";
    }
  };

  const uploadAndAnalyzeImage = async () => {
    if (!selectedImage) return;

    setShowSuggestions(false);
    setChatMessages((prev) => [...prev, { 
      role: "user", 
      text: `📸 Analyzing image: ${selectedImage.name}`,
      isImage: true,
      imagePreview 
    }]);
    setChatLoading(true);
    clearImage();

    try {
      const formData = new FormData();
      formData.append("image", selectedImage);

      const res = await fetch("/api/analyze-image", {
        method: "POST",
        body: formData,
      });

      const data = await res.json();

      if (res.ok && data.success) {
        const analysis = data;
        const assistantResponse = `
# 🎯 Image Disaster Assessment

## Disaster Type
**${analysis.disaster_type}**

## Severity Level
**${analysis.severity_label}** (${analysis.severity}/5)
- Confidence: ${analysis.confidence}%

## 📋 Observations
${analysis.observations?.map(obs => `- ${obs}`).join('\n') || 'No observations recorded'}

## ⚠️ Immediate Risks
${analysis.risks?.map(risk => `- ${risk}`).join('\n') || 'No risks identified'}

## 🚨 Recommended Actions
${analysis.recommended_actions?.map(action => `- ${action}`).join('\n') || 'No actions needed'}
`;
        setChatMessages((prev) => [...prev, { role: "assistant", text: assistantResponse }]);
      } else {
        setChatMessages((prev) => [...prev, { 
          role: "assistant", 
          text: `Image analysis failed: ${data.error || 'Unknown error'}` 
        }]);
      }
    } catch (err) {
      console.error("Image upload failed:", err);
      setChatMessages((prev) => [...prev, { 
        role: "assistant", 
        text: "Image analysis service temporarily unavailable. Please try again later." 
      }]);
    } finally {
      setChatLoading(false);
    }
  };

  const formatBotResponse = (text) => {
    if (!text) return null;

    const renderInline = (line) => {
      const fragments = [];
      const tokens = line.split(/(\*\*[^*]+\*\*|\*[^*]+\*)/g);
      tokens.forEach((token, index) => {
        if (!token) return;
        if (token.startsWith('**') && token.endsWith('**')) {
          fragments.push(
            <strong key={index} style={{ color: '#48f1f0' }}>
              {token.slice(2, -2)}
            </strong>
          );
        } else if (token.startsWith('*') && token.endsWith('*')) {
          fragments.push(
            <em key={index} style={{ color: '#cbd5e1' }}>
              {token.slice(1, -1)}
            </em>
          );
        } else {
          fragments.push(<span key={index}>{token}</span>);
        }
      });
      return fragments;
    };

    const lines = text.split(/\r?\n/);
    const blocks = [];
    let currentList = [];

    const flushList = () => {
      if (currentList.length > 0) {
        blocks.push({ type: 'list', items: currentList });
        currentList = [];
      }
    };

    lines.forEach((rawLine) => {
      const line = rawLine.trim();
      if (line === '') {
        flushList();
        return;
      }

      const headingMatch = line.match(/^(#{1,3})\s+(.*)$/);
      if (headingMatch) {
        flushList();
        blocks.push({ type: 'heading', level: headingMatch[1].length, text: headingMatch[2] });
        return;
      }

      const bulletMatch = line.match(/^[-*+]\s+(.*)$/);
      if (bulletMatch) {
        currentList.push(renderInline(bulletMatch[1]));
        return;
      }

      const numberedMatch = line.match(/^(\d+)\.\s+(.*)$/);
      if (numberedMatch) {
        flushList();
        blocks.push({ type: 'numbered', items: [{ text: renderInline(numberedMatch[2]), index: Number(numberedMatch[1]) }] });
        return;
      }

      flushList();
      blocks.push({ type: 'paragraph', text: renderInline(line) });
    });

    flushList();

    return blocks.map((block, index) => {
      if (block.type === 'heading') {
        return (
          <div key={index} style={{ margin: '1rem 0 0.5rem' }}>
            <strong style={{ fontSize: block.level === 1 ? '1rem' : block.level === 2 ? '0.95rem' : '0.9rem', color: '#ffffff' }}>
              {block.text}
            </strong>
          </div>
        );
      }

      if (block.type === 'list') {
        return (
          <ul key={index} style={{ margin: '0 0 0.75rem 1rem', paddingLeft: '1rem', lineHeight: 1.75 }}>
            {block.items.map((item, itemIndex) => (
              <li key={itemIndex} style={{ marginBottom: '0.35rem', color: '#d1d5db' }}>
                {item}
              </li>
            ))}
          </ul>
        );
      }

      if (block.type === 'numbered') {
        return (
          <ol key={index} style={{ margin: '0 0 0.75rem 1rem', paddingLeft: '1.2rem', lineHeight: 1.75, color: '#d1d5db' }}>
            {block.items.map((item, itemIndex) => (
              <li key={itemIndex} style={{ marginBottom: '0.35rem' }}>
                {item.text}
              </li>
            ))}
          </ol>
        );
      }

      return (
        <p key={index} style={{ margin: '0 0 0.75rem', lineHeight: 1.7, color: '#d1d5db' }}>
          {block.text}
        </p>
      );
    });
  };

  return (
    <div className="ai-page-wrapper">
      <ParticlesOverlay />
      
      <main className="ai-content">
        
        {/* Left Sidebar */}
        <aside className="ai-sidebar">
          
          {/* AI Info Card */}
          <div className="ai-glass-card ai-sidebar-card">
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', marginBottom: '1rem' }}>
              <div className="ai-icon-box small">
                <Bot size={20} />
              </div>
              <div>
                <p style={{ fontWeight: 600, fontSize: '0.875rem', margin: 0, color: '#e0e3e5' }}>CrisisLens AI Copilot</p>
                <p style={{ fontSize: '0.75rem', color: '#9ca3af', margin: 0 }}>Advanced Disaster Model</p>
              </div>
            </div>
            <p>Specialized in Pakistan disaster management, flood risks, earthquake safety, and emergency response protocols. Dataset: Live.</p>
          </div>

          {/* Severity Scale */}
          <div className="ai-glass-card ai-sidebar-card">
            <h3>Severity Scale</h3>
            <div className="ai-severity-row">
              <span><span className="ai-dot" style={{ backgroundColor: '#34d399' }}></span>Normal</span>
              <span style={{ color: '#9ca3af' }}>Level 1</span>
            </div>
            <div className="ai-severity-row">
              <span><span className="ai-dot" style={{ backgroundColor: '#fbbf24' }}></span>Elevated</span>
              <span style={{ color: '#9ca3af' }}>Level 2</span>
            </div>
            <div className="ai-severity-row">
              <span><span className="ai-dot" style={{ backgroundColor: '#f97316' }}></span>Warning</span>
              <span style={{ color: '#9ca3af' }}>Level 3</span>
            </div>
            <div className="ai-severity-row">
              <span><span className="ai-dot" style={{ backgroundColor: '#ef4444' }}></span>Critical</span>
              <span style={{ color: '#9ca3af' }}>Level 4</span>
            </div>
            <div className="ai-severity-row">
              <span><span className="ai-dot" style={{ backgroundColor: '#8b5cf6' }}></span>Disaster</span>
              <span style={{ color: '#9ca3af' }}>Level 5</span>
            </div>
          </div>

          {/* Key Metrics */}
          <div className="ai-glass-card ai-sidebar-card">
            <h3>Key Metrics</h3>
            <div className="ai-severity-row">
              <span style={{ color: '#e0e3e5', fontFamily: 'monospace' }}>Rainfall</span>
              <span style={{ color: '#9ca3af' }}>&gt; 50mm/hr</span>
            </div>
            <div className="ai-severity-row">
              <span style={{ color: '#e0e3e5', fontFamily: 'monospace' }}>River</span>
              <span style={{ color: '#9ca3af' }}>Above Warning</span>
            </div>
            <div className="ai-severity-row">
              <span style={{ color: '#e0e3e5', fontFamily: 'monospace' }}>Seismic</span>
              <span style={{ color: '#9ca3af' }}>&gt; 5.0 Mag</span>
            </div>
            <div className="ai-severity-row">
              <span style={{ color: '#e0e3e5', fontFamily: 'monospace' }}>Temp</span>
              <span style={{ color: '#9ca3af' }}>&gt; 45°C</span>
            </div>
          </div>

          {/* Clear Chat */}
          <button className="ai-glass-card btn-clear" onClick={clearChat}>
            <Trash2 size={16} /> Clear Conversation
          </button>
        </aside>

        {/* Chat Area */}
        <div className="ai-main-chat">
          
          {/* Chat Header */}
          <div className="ai-glass-card ai-chat-header">
            <div className="ai-icon-box">
              <Bot size={24} />
            </div>
            <div className="ai-header-text">
              <h1>CrisisLens AI Assistant</h1>
              <p>Specialized guidance on disaster management, flood alerts & protective measures</p>
            </div>
            <div className="ai-online-badge">
              <span className="ai-online-dot"></span>
              <span style={{ fontSize: '0.625rem', fontWeight: 600, color: '#34d399' }}>Online</span>
            </div>
          </div>

          {/* Messages */}
          <div className="ai-messages-container" ref={chatContainerRef}>
            
            {/* Welcome Message */}
            {chatMessages.length === 0 && (
              <div className="ai-msg-wrapper">
                <div className="ai-msg-avatar bot">
                  <Bot size={16} />
                </div>
                <div className="ai-msg-bubble bubble-bot">
                  <p style={{ fontWeight: 600, color: '#48f1f0', marginBottom: '0.5rem' }}>👋 Welcome! I'm CrisisLens AI — your emergency management assistant.</p>
                  <p style={{ fontSize: '0.75rem', color: '#9ca3af', marginBottom: '0.75rem' }}>I can help you with:</p>
                  
                  <div className="ai-grid-features">
                    <div className="ai-feature-item">
                      <AlertTriangle size={14} color="#48f1f0" style={{marginTop: 2}} />
                      <span>Evacuation planning & safety</span>
                    </div>
                    <div className="ai-feature-item">
                      <ShieldAlert size={14} color="#48f1f0" style={{marginTop: 2}} />
                      <span>Emergency supplies & prep</span>
                    </div>
                    <div className="ai-feature-item">
                      <Activity size={14} color="#48f1f0" style={{marginTop: 2}} />
                      <span>Severity interpretation</span>
                    </div>
                    <div className="ai-feature-item">
                      <Map size={14} color="#48f1f0" style={{marginTop: 2}} />
                      <span>Region-specific alerts</span>
                    </div>
                  </div>
                  
                  <p style={{ fontSize: '0.75rem', color: '#9ca3af', marginTop: '0.75rem' }}>Ask me anything about floods, earthquakes, or emergency prep in Pakistan!</p>
                </div>
              </div>
            )}

            {chatMessages.map((msg, idx) => (
              <div key={idx} className={`ai-msg-wrapper ${msg.role}`}>
                {msg.role === 'assistant' && (
                  <div className="ai-msg-avatar bot">
                    <Bot size={16} />
                  </div>
                )}
                
                <div className={`ai-msg-bubble ${msg.role === 'user' ? 'bubble-user' : 'bubble-bot'}`}>
                  {msg.role === 'user' ? msg.text : formatBotResponse(msg.text)}
                </div>

                {msg.role === 'user' && (
                  <div className="ai-msg-avatar user">
                    <User size={16} />
                  </div>
                )}
              </div>
            ))}

            {/* Typing Indicator */}
            {chatLoading && (
              <div className="ai-msg-wrapper">
                <div className="ai-msg-avatar bot">
                  <Bot size={16} />
                </div>
                <div className="ai-msg-bubble bubble-bot" style={{ display: 'flex', alignItems: 'center', padding: '1rem' }}>
                  <span className="ai-typing-dot"></span>
                  <span className="ai-typing-dot"></span>
                  <span className="ai-typing-dot"></span>
                </div>
              </div>
            )}
            <div ref={messagesEndRef} />
          </div>

          {/* Chips */}
          {showSuggestions && (
            <div className="ai-chips-container">
              {SUGGESTIONS.map((chip, idx) => (
                <button key={idx} className="ai-chip" onClick={() => sendChat(chip)}>{chip}</button>
              ))}
            </div>
          )}

          {/* Image Preview */}
          {imagePreview && (
            <div style={{
              marginBottom: '1rem',
              padding: '0.75rem',
              backgroundColor: 'rgba(72, 241, 240, 0.05)',
              borderRadius: '0.75rem',
              border: '1px solid rgba(72, 241, 240, 0.2)',
              display: 'flex',
              gap: '0.75rem',
              alignItems: 'center'
            }}>
              <img 
                src={imagePreview} 
                alt="Selected" 
                style={{
                  width: '60px',
                  height: '60px',
                  objectFit: 'cover',
                  borderRadius: '0.5rem',
                  border: '1px solid rgba(72, 241, 240, 0.3)'
                }}
              />
              <div style={{ flex: 1 }}>
                <p style={{ margin: '0 0 0.25rem', fontSize: '0.875rem', color: '#e0e3e5' }}>
                  📸 {selectedImage.name}
                </p>
                <p style={{ margin: 0, fontSize: '0.75rem', color: '#9ca3af' }}>
                  {(selectedImage.size / 1024).toFixed(1)} KB
                </p>
              </div>
              <button
                onClick={uploadAndAnalyzeImage}
                disabled={chatLoading}
                style={{
                  padding: '0.5rem 1rem',
                  backgroundColor: '#0ea5e9',
                  color: 'white',
                  border: 'none',
                  borderRadius: '0.5rem',
                  cursor: chatLoading ? 'not-allowed' : 'pointer',
                  fontSize: '0.75rem',
                  fontWeight: 600,
                  opacity: chatLoading ? 0.6 : 1
                }}
              >
                Analyze
              </button>
              <button
                onClick={clearImage}
                disabled={chatLoading}
                style={{
                  padding: '0.5rem 0.75rem',
                  backgroundColor: 'rgba(239, 68, 68, 0.1)',
                  color: '#f87171',
                  border: '1px solid rgba(239, 68, 68, 0.3)',
                  borderRadius: '0.5rem',
                  cursor: 'pointer',
                  fontSize: '0.75rem'
                }}
              >
                ✕
              </button>
            </div>
          )}

          {/* Input */}
          <div className="ai-glass-card ai-input-area">
            <input
              ref={fileInputRef}
              type="file"
              accept="image/*"
              onChange={handleImageSelect}
              style={{ display: 'none' }}
            />
            <button
              onClick={() => fileInputRef.current?.click()}
              disabled={chatLoading}
              style={{
                width: '40px',
                height: '40px',
                borderRadius: '0.75rem',
                backgroundColor: 'rgba(72, 241, 240, 0.1)',
                border: '1px solid rgba(72, 241, 240, 0.3)',
                color: '#48f1f0',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                cursor: 'pointer',
                transition: 'all 0.2s',
                flexShrink: 0
              }}
              title="Upload image for analysis"
            >
              <Upload size={18} />
            </button>
            <textarea 
              value={chatInput}
              onChange={(e) => setChatInput(e.target.value)}
              onKeyDown={handleKey}
              placeholder="Ask about emergency alerts, evacuation routes, preparation..."
              rows={2}
            />
            <button 
              className="ai-send-btn" 
              onClick={() => sendChat()} 
              disabled={chatLoading || !chatInput.trim()}
            >
              <Send size={18} />
            </button>
          </div>
          <p className="ai-footer-text">CrisisLens AI · Pakistan Disaster Intelligence</p>

        </div>
      </main>
    </div>
  );
}
