import React, { useState } from 'react';
import Navbar from './Navbar';
import HomePage from './HomePage';
import Dashboard from './Dashboard';
import LiveMapPage from './LiveMapPage';
import AnalyticsPage from './AnalyticsPage';
import PredictionPage from './PredictionPage';
import AIAssistantPage from './AIAssistantPage';
import VideoAnalyzerPage from './VideoAnalyzerPage';
import LiveVoicePage from './LiveVoicePage';

export default function App() {
  const [currentPage, setCurrentPage] = useState('home');

  const renderPage = () => {
    switch (currentPage) {
      case 'dashboard_public':
        return <Dashboard defaultRole="Citizen" />;
      case 'dashboard_ngo':
        return <Dashboard defaultRole="NGO Officer" />;
      case 'dashboard_gov':
        return <Dashboard defaultRole="Government / 1122 Officer" />;
      case 'live_map':
        return <LiveMapPage onLaunch={() => setCurrentPage('dashboard_public')} />;
      case 'analytics':
        return <AnalyticsPage onLaunch={() => setCurrentPage('dashboard_public')} />;
      case 'prediction':
        return <PredictionPage onLaunch={() => setCurrentPage('dashboard_public')} />;
      case 'ai_assistant':
        return <AIAssistantPage />;
      case 'video_analyzer':
        return <VideoAnalyzerPage />;
      case 'live_voice':
        return <LiveVoicePage />;

      case 'home':
      default:
        return <HomePage onLaunch={() => setCurrentPage('dashboard_public')} />;
    }
  };

  return (
    <>
      <Navbar currentPage={currentPage} navigateTo={setCurrentPage} />
      {renderPage()}
    </>
  );
}
