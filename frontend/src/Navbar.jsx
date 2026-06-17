import React from 'react';
import './Navbar.css';

export default function Navbar({ currentPage, navigateTo }) {
  return (
    <nav className="navbar">
      <div className="navbar-logo" onClick={() => navigateTo('home')}>
        🚨 CrisisLens <span>AI</span>
      </div>
      <div className="navbar-links">
        <button
          className={`nav-link ${currentPage === 'home' ? 'active' : ''}`}
          onClick={() => navigateTo('home')}
        >
          Home
        </button>
        <button
          className={`nav-link ${currentPage === 'live_map' ? 'active' : ''}`}
          onClick={() => navigateTo('live_map')}
        >
          Public Monitor
        </button>
        <button
          className={`nav-link ${currentPage === 'analytics' ? 'active' : ''}`}
          onClick={() => navigateTo('analytics')}
        >
          Analytics
        </button>
        <button
          className={`nav-link ${currentPage === 'prediction' ? 'active' : ''}`}
          onClick={() => navigateTo('prediction')}
        >
          Database Explorer
        </button>
        <button
          className={`nav-link ${currentPage === 'ai_assistant' ? 'active' : ''}`}
          onClick={() => navigateTo('ai_assistant')}
        >
          AI Copilot
        </button>
        <button
          className={`nav-link ${currentPage === 'video_analyzer' ? 'active' : ''}`}
          onClick={() => navigateTo('video_analyzer')}
        >
          Live Video
        </button>
        <button
          className={`nav-link ${currentPage === 'live_voice' ? 'active' : ''}`}
          onClick={() => navigateTo('live_voice')}
        >
          🎙 Live Voice
        </button>

        <button className="nav-cta" onClick={() => navigateTo('dashboard_public')}>
          Citizen Command
        </button>
        <button className="nav-cta" onClick={() => navigateTo('dashboard_ngo')}>
          NGO Center
        </button>
        <button className="nav-cta" onClick={() => navigateTo('dashboard_gov')}>
          Government 1122
        </button>
      </div>
    </nav>
  );
}
