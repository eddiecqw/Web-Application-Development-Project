import React, { useState } from 'react';
import { BrowserRouter, Routes, Route, Navigate, useNavigate } from 'react-router-dom';
import { Cursor } from './components/Cursor';
import { Login } from './components/Login';
import Register from './components/Register';
import DrawGuessPage from './pages/DrawGuessPage';
import NiuNiuPage from './pages/NiuNiuPage';
import BlackjackPage from './pages/BlackjackPage';
import LoveLetterPage from './pages/LoveLetterPage';
import Match3Page from './pages/Match3Page';
import TetrisPage from './pages/TetrisPage';
import { Home } from './components/ChatRoom';
import MapComponent from './components/MapComponent';
import './App.css';

function AppRoutes() {
  const navigate = useNavigate();
  const [user, setUser] = useState(() => {
    try {
      const savedUser = localStorage.getItem('user');
      return savedUser ? JSON.parse(savedUser) : null;
    } catch {
      localStorage.removeItem('user');
      return null;
    }
  });

  const [showGuestBanner, setShowGuestBanner] = useState(true);

  const handleLogin = nextUser => {
    setUser(nextUser);
    if (nextUser?.isGuest) {
      setShowGuestBanner(true);
    }
  };

  const handleGuestUpgrade = () => {
    localStorage.removeItem('user');
    setUser(null);
    navigate('/register');
  };

  const isBannerVisible = Boolean(user?.isGuest && showGuestBanner);

  return (
    <>
      {isBannerVisible && (
        <div
          style={{
            background: 'rgba(15, 23, 42, 0.88)',
            backdropFilter: 'blur(8px)',
            WebkitBackdropFilter: 'blur(8px)',
            color: '#f1f5f9',
            textAlign: 'center',
            height: '38px',
            padding: '0 40px 0 14px',
            position: 'fixed',
            top: 0,
            left: 0,
            width: '100%',
            zIndex: 9999,
            fontSize: '0.82rem',
            display: 'flex',
            justifyContent: 'center',
            alignItems: 'center',
            gap: '10px',
            borderBottom: '1px solid rgba(255, 255, 255, 0.12)',
          }}
        >
          <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
            👻 遊客模式 ({user.email}) · 離開後對話紀錄將不保留
          </span>
          <button
            onClick={handleGuestUpgrade}
            style={{
              padding: '3px 10px',
              background: 'linear-gradient(135deg, #f59e0b 0%, #ea580c 100%)',
              color: 'white',
              border: 'none',
              borderRadius: '999px',
              fontWeight: 700,
              cursor: 'pointer',
              fontSize: '0.76rem',
              whiteSpace: 'nowrap',
              boxShadow: '0 2px 6px rgba(234, 88, 12, 0.35)',
            }}
          >
            免費註冊帳號
          </button>

          <button
            onClick={() => setShowGuestBanner(false)}
            aria-label="關閉遊客提示"
            style={{
              position: 'absolute',
              right: '10px',
              top: '50%',
              transform: 'translateY(-50%)',
              background: 'transparent',
              border: 'none',
              color: '#94a3b8',
              fontSize: '1rem',
              cursor: 'pointer',
              padding: '2px 6px',
            }}
          >
            ✕
          </button>
        </div>
      )}

      <div
        style={{
          '--guest-banner-height': isBannerVisible ? '38px' : '0px',
          paddingTop: isBannerVisible ? '38px' : '0',
          minHeight: '100dvh',
          transition: 'padding-top 0.25s ease',
        }}
      >
        <Routes>
          <Route
            path="/login"
            element={!user ? <Login onLogin={handleLogin} /> : <Navigate to="/" replace />}
          />
          <Route
            path="/register"
            element={!user ? <Register /> : <Navigate to="/" replace />}
          />
          <Route
            path="/"
            element={user ? <Home username={user.email} onLogout={() => setUser(null)} /> : <Navigate to="/login" replace />}
          />
          <Route
            path="/niuniu"
            element={user ? <NiuNiuPage user={user} /> : <Navigate to="/login" replace />}
          />
          <Route
            path="/blackjack"
            element={user ? <BlackjackPage user={user} /> : <Navigate to="/login" replace />}
          />
          <Route
            path="/loveletter"
            element={user ? <LoveLetterPage user={user} /> : <Navigate to="/login" replace />}
          />
          <Route
            path="/map"
            element={user ? <MapComponent user={user} /> : <Navigate to="/login" replace />}
          />
          <Route
            path="/draw-guess"
            element={user ? <DrawGuessPage user={user} /> : <Navigate to="/login" replace />}
          />
          <Route
            path="/match3"
            element={user ? <Match3Page user={user} /> : <Navigate to="/login" replace />}
          />
          <Route
            path="/tetris"
            element={user ? <TetrisPage user={user} /> : <Navigate to="/login" replace />}
          />
          <Route
            path="/cursor"
            element={user ? <Cursor /> : <Navigate to="/login" replace />}
          />
          <Route path="*" element={<Navigate to={user ? '/' : '/login'} replace />} />
        </Routes>
      </div>
    </>
  );
}

const App = () => (
  <BrowserRouter>
    <AppRoutes />
  </BrowserRouter>
);

export default App;
