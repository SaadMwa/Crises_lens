import { useState } from 'react';
import Navbar from './Navbar';
import HomePage from './HomePage';
import Dashboard from './Dashboard';
import AIAssistantPage from './AIAssistantPage';
import VideoAnalyzerPage from './VideoAnalyzerPage';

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
      case 'ai_assistant':
        return <AIAssistantPage />;
      case 'video_analyzer':
        return <VideoAnalyzerPage />;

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



