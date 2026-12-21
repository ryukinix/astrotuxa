import React, { useCallback, useEffect, useState } from 'react';
import ReactDOM from 'react-dom/client';
import { Capacitor } from '@capacitor/core';
import { App } from './App';
import { StatsPage } from './components/StatsPage';
import { registerAndroidBackHandler } from './game/native';
import './styles.css';

function isStatsPathname(pathname: string): boolean {
  return pathname === '/stats' || pathname === '/stats/';
}

const Root: React.FC = () => {
  const [view, setView] = useState<'game' | 'stats'>(() =>
    isStatsPathname(window.location.pathname) ? 'stats' : 'game',
  );

  const openStats = useCallback(() => {
    if (!isStatsPathname(window.location.pathname)) {
      window.history.pushState({ view: 'stats' }, '', '/stats');
    }
    setView('stats');
    window.scrollTo({ top: 0, behavior: 'auto' });
  }, []);

  const openGame = useCallback(() => {
    if (isStatsPathname(window.location.pathname)) {
      window.history.pushState({ view: 'game' }, '', '/');
    }
    setView('game');
    window.scrollTo({ top: 0, behavior: 'auto' });
  }, []);

  useEffect(() => {
    const onPopState = () => {
      setView(isStatsPathname(window.location.pathname) ? 'stats' : 'game');
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  useEffect(() => {
    if (view !== 'stats') return;
    return registerAndroidBackHandler(() => {
      openGame();
      return true;
    });
  }, [view, openGame]);

  if (view === 'stats') {
    return <StatsPage onBack={openGame} />;
  }

  return <App onOpenStats={openStats} />;
};

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <Root />
  </React.StrictMode>,
);

if ('serviceWorker' in navigator && import.meta.env.PROD && !Capacitor.isNativePlatform()) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js').catch(() => {
      // Ignore registration failures on unsupported contexts
    });
  });
}
