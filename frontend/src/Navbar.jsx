import { useState } from 'react';
import './Navbar.css';

export default function Navbar({ currentPage, navigateTo }) {
  const [menuOpen, setMenuOpen] = useState(false);

  const goTo = (page) => {
    navigateTo(page);
    setMenuOpen(false);
  };

  return (
    <nav className="navbar">
      <div className="navbar-logo" onClick={() => goTo('home')}>
        ?? CrisisLens <span>AI</span>
      </div>

      <button
        className="navbar-toggle"
        type="button"
        aria-label="Toggle navigation"
        aria-expanded={menuOpen}
        onClick={() => setMenuOpen((open) => !open)}
      >
        <span></span>
        <span></span>
        <span></span>
      </button>

      <div className={`navbar-links ${menuOpen ? 'open' : ''}`}>
        <button
          className={`nav-link ${currentPage === 'home' ? 'active' : ''}`}
          onClick={() => goTo('home')}
        >
          Home
        </button>
        <button
          className={`nav-link ${currentPage === 'ai_assistant' ? 'active' : ''}`}
          onClick={() => goTo('ai_assistant')}
        >
          AI Copilot
        </button>
        <button
          className={`nav-link ${currentPage === 'video_analyzer' ? 'active' : ''}`}
          onClick={() => goTo('video_analyzer')}
        >
          Live Video
        </button>

        <button className="nav-cta" onClick={() => goTo('dashboard_public')}>
          Citizen Command
        </button>
        <button className="nav-cta" onClick={() => goTo('dashboard_ngo')}>
          NGO Center
        </button>
        <button className="nav-cta" onClick={() => goTo('dashboard_gov')}>
          Government 1122
        </button>
      </div>
    </nav>
  );
}

