// frontend_new/src/components/Game/TetrisLobby.jsx
// Cyber Neon Tetris Lobby: Online Battle (1v1 Duel / 2~4P FFA + Room Browser) & 40L Sprint Monthly Leaderboard

import React, { useState, useEffect, useCallback } from 'react';
import { getTetrisApiBaseUrl, formatSprintTime } from '../../utils/tetrisEngine';

const SPEED_OPTIONS = [
  { level: 1, label: '🟢 休閒 (Lv.1)', sub: '800ms/格' },
  { level: 5, label: '🟡 標準 (Lv.5)', sub: '350ms/格' },
  { level: 10, label: '🔴 疾速 (Lv.10)', sub: '100ms/格' },
];

const TARGET_STRATEGIES = [
  { key: 'random', label: '🎲 隨機' },
  { key: 'leader', label: '👑 領先者' },
  { key: 'danger', label: '🚨 瀕危' },
  { key: 'attacker', label: '⚡ 反擊' },
];

export default function TetrisLobby({
  username,
  isConnected,
  muted = false,
  onToggleMute,
  onCreateRoom,
  onJoinRoom,
  onStartSprint,
  onOpenSettings,
  onOpenRulebook,
  onBackToChat,
  onRegisterUpgrade,
}) {
  const [activeTab, setActiveTab] = useState('online'); // 'online' | 'sprint'
  const [mode, setMode] = useState('duel'); // 'duel' | 'ffa'
  const [bestOf, setBestOf] = useState(3);
  const [startLevel, setStartLevel] = useState(5);
  const [defaultTargetMode, setDefaultTargetMode] = useState('random');
  const [broadcastInvite, setBroadcastInvite] = useState(true);

  const [sprintLevel, setSprintLevel] = useState(5);
  const [joinRoomInput, setJoinRoomInput] = useState('');

  const [rooms, setRooms] = useState([]);
  const [loadingRooms, setLoadingRooms] = useState(false);

  const [leaderboardData, setLeaderboardData] = useState(null);
  const [loadingBoard, setLoadingBoard] = useState(false);

  const isGuest = /^guest_/i.test(username || '');

  const fetchRooms = useCallback(async () => {
    setLoadingRooms(true);
    try {
      const res = await fetch(`${getTetrisApiBaseUrl()}/api/tetris-rooms`);
      const data = await res.json();
      if (data.success) {
        setRooms(Array.isArray(data.rooms) ? data.rooms : []);
      }
    } catch {
      // Ignore transient network errors
    } finally {
      setLoadingRooms(false);
    }
  }, []);

  const fetchLeaderboard = useCallback(async () => {
    setLoadingBoard(true);
    try {
      const res = await fetch(
        `${getTetrisApiBaseUrl()}/api/tetris/leaderboard?username=${encodeURIComponent(username || '')}`
      );
      const data = await res.json();
      if (data.success) {
        setLeaderboardData(data);
      }
    } catch {
      // Ignore transient network errors
    } finally {
      setLoadingBoard(false);
    }
  }, [username]);

  useEffect(() => {
    fetchRooms();
    fetchLeaderboard();
    const roomTimer = setInterval(fetchRooms, 5000);
    const lbTimer = setInterval(fetchLeaderboard, 15000);
    return () => {
      clearInterval(roomTimer);
      clearInterval(lbTimer);
    };
  }, [fetchRooms, fetchLeaderboard]);

  const handleManualJoin = e => {
    e.preventDefault();
    const clean = joinRoomInput.trim().toUpperCase();
    if (!clean) return;
    onJoinRoom(clean);
  };

  const myStatus = leaderboardData?.myStatus;
  const entries = leaderboardData?.entries || [];
  const hallOfFame = leaderboardData?.hallOfFame || [];

  return (
    <div
      style={{
        width: '100%',
        maxWidth: '760px',
        margin: '0 auto',
        padding: '16px 14px 22px',
        boxSizing: 'border-box',
        display: 'flex',
        flexDirection: 'column',
        gap: '14px',
        color: '#f1f5f9',
      }}
    >
      {/* Top Header */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: '10px',
          flexWrap: 'wrap',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
          <button
            type="button"
            onClick={onBackToChat}
            style={{
              background: 'rgba(30, 41, 59, 0.85)',
              border: '1px solid rgba(148, 163, 184, 0.3)',
              color: '#e2e8f0',
              padding: '7px 13px',
              borderRadius: '12px',
              fontWeight: 700,
              fontSize: '0.84rem',
              cursor: 'pointer',
            }}
          >
            ← 返回大廳
          </button>

          {onOpenRulebook && (
            <button
              type="button"
              onClick={onOpenRulebook}
              style={{
                background: 'rgba(6, 182, 212, 0.14)',
                border: '1px solid rgba(6, 182, 212, 0.5)',
                color: '#67e8f9',
                padding: '7px 12px',
                borderRadius: '12px',
                fontWeight: 800,
                fontSize: '0.84rem',
                cursor: 'pointer',
              }}
            >
              📖 規則書
            </button>
          )}
        </div>

        <div style={{ textAlign: 'center', flex: 1, minWidth: '180px' }}>
          <h1
            style={{
              margin: 0,
              fontSize: 'clamp(1.2rem, 3.8vw, 1.65rem)',
              fontWeight: 900,
              letterSpacing: '1px',
              background: 'linear-gradient(90deg, #06b6d4, #e879f9, #facc15)',
              WebkitBackgroundClip: 'text',
              WebkitTextFillColor: 'transparent',
            }}
          >
            🧱 CYBER NEON TETRIS
          </h1>
          <div style={{ fontSize: '0.73rem', color: '#94a3b8', marginTop: '2px' }}>
            {isConnected ? '🟢 伺服器連線正常 · 同種子公平競技' : '🟡 正在連線至對戰伺服器...'}
          </div>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
          {onToggleMute && (
            <button
              type="button"
              onClick={onToggleMute}
              title={muted ? '解除靜音' : '全部靜音'}
              style={{
                background: 'rgba(30, 41, 59, 0.85)',
                border: '1px solid rgba(148, 163, 184, 0.3)',
                color: '#e2e8f0',
                padding: '7px 11px',
                borderRadius: '12px',
                fontSize: '0.88rem',
                cursor: 'pointer',
              }}
            >
              {muted ? '🔇' : '🔊'}
            </button>
          )}
          <button
            type="button"
            onClick={onOpenSettings}
            style={{
              background: 'rgba(30, 41, 59, 0.85)',
              border: '1px solid rgba(6, 182, 212, 0.45)',
              color: '#67e8f9',
              padding: '7px 13px',
              borderRadius: '12px',
              fontWeight: 700,
              fontSize: '0.84rem',
              cursor: 'pointer',
            }}
          >
            ⚙️ 手感設定
          </button>
        </div>
      </div>

      {/* Main Mode Tabs */}
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: '1fr 1fr',
          gap: '8px',
          background: 'rgba(15, 23, 42, 0.85)',
          padding: '5px',
          borderRadius: '16px',
          border: '1px solid rgba(148, 163, 184, 0.2)',
        }}
      >
        <button
          type="button"
          onClick={() => setActiveTab('online')}
          style={{
            padding: '10px 12px',
            borderRadius: '12px',
            border: activeTab === 'online' ? '1px solid #06b6d4' : '1px solid transparent',
            background:
              activeTab === 'online'
                ? 'linear-gradient(135deg, rgba(6, 182, 212, 0.28), rgba(30, 58, 138, 0.45))'
                : 'transparent',
            color: activeTab === 'online' ? '#67e8f9' : '#94a3b8',
            fontWeight: 800,
            fontSize: '0.92rem',
            cursor: 'pointer',
            boxShadow: activeTab === 'online' ? '0 0 16px rgba(6, 182, 212, 0.22)' : 'none',
          }}
        >
          ⚔️ 線上對戰 ({rooms.length})
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('sprint')}
          style={{
            padding: '10px 12px',
            borderRadius: '12px',
            border: activeTab === 'sprint' ? '1px solid #facc15' : '1px solid transparent',
            background:
              activeTab === 'sprint'
                ? 'linear-gradient(135deg, rgba(250, 204, 21, 0.22), rgba(180, 83, 9, 0.35))'
                : 'transparent',
            color: activeTab === 'sprint' ? '#fde047' : '#94a3b8',
            fontWeight: 800,
            fontSize: '0.92rem',
            cursor: 'pointer',
            boxShadow: activeTab === 'sprint' ? '0 0 16px rgba(250, 204, 21, 0.18)' : 'none',
          }}
        >
          ⏱️ 單人 40L 競速 & 月榜
        </button>
      </div>

      {/* ================================================================= */}
      {/* TAB 1: ONLINE MULTIPLAYER (1v1 DUEL / 2~4P FFA)                   */}
      {/* ================================================================= */}
      {activeTab === 'online' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
          {/* Create Room Card */}
          <div
            style={{
              background: 'rgba(15, 23, 42, 0.92)',
              border: `1px solid ${mode === 'duel' ? 'rgba(6, 182, 212, 0.45)' : 'rgba(236, 72, 153, 0.48)'}`,
              borderRadius: '20px',
              padding: '18px',
              boxShadow:
                mode === 'duel'
                  ? '0 10px 30px rgba(6, 182, 212, 0.12)'
                  : '0 10px 30px rgba(236, 72, 153, 0.12)',
              display: 'flex',
              flexDirection: 'column',
              gap: '14px',
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <span style={{ fontWeight: 800, fontSize: '0.96rem', color: '#e2e8f0' }}>
                🛠️ 開設新對戰艙
              </span>
              <span style={{ fontSize: '0.75rem', color: '#94a3b8' }}>
                SRS 踢牆 · T-Spin · 垃圾行抵銷
              </span>
            </div>

            {/* Mode Capsule Switch */}
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px' }}>
              <button
                type="button"
                onClick={() => setMode('duel')}
                style={{
                  padding: '12px 10px',
                  borderRadius: '14px',
                  border: mode === 'duel' ? '1.5px solid #06b6d4' : '1px solid rgba(148,163,184,0.22)',
                  background:
                    mode === 'duel'
                      ? 'linear-gradient(135deg, rgba(6, 182, 212, 0.24), rgba(15, 23, 42, 0.9))'
                      : 'rgba(30, 41, 59, 0.45)',
                  color: mode === 'duel' ? '#67e8f9' : '#94a3b8',
                  cursor: 'pointer',
                  textAlign: 'left',
                }}
              >
                <div style={{ fontWeight: 900, fontSize: '0.94rem' }}>⚔️ 1v1 宿命對決</div>
                <div style={{ fontSize: '0.72rem', opacity: 0.8, marginTop: '3px' }}>
                  支援 BO1/BO3 與擂台排隊輪替
                </div>
              </button>

              <button
                type="button"
                onClick={() => setMode('ffa')}
                style={{
                  padding: '12px 10px',
                  borderRadius: '14px',
                  border: mode === 'ffa' ? '1.5px solid #ec4899' : '1px solid rgba(148,163,184,0.22)',
                  background:
                    mode === 'ffa'
                      ? 'linear-gradient(135deg, rgba(236, 72, 153, 0.24), rgba(15, 23, 42, 0.9))'
                      : 'rgba(30, 41, 59, 0.45)',
                  color: mode === 'ffa' ? '#f9a8d4' : '#94a3b8',
                  cursor: 'pointer',
                  textAlign: 'left',
                }}
              >
                <div style={{ fontWeight: 900, fontSize: '0.94rem' }}>🔥 2～4 人大亂鬥</div>
                <div style={{ fontSize: '0.72rem', opacity: 0.8, marginTop: '3px' }}>
                  準星鎖定、KO 徽章加成、吃雞生存
                </div>
              </button>
            </div>

            {/* Dynamic Secondary Setting: BO1/BO3 for Duel OR Default Target for FFA */}
            {mode === 'duel' ? (
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                <span style={{ fontSize: '0.8rem', color: '#94a3b8', fontWeight: 700, minWidth: '72px' }}>
                  賽制設定：
                </span>
                {[
                  { val: 1, label: 'BO1 一局定勝負' },
                  { val: 3, label: 'BO3 三戰兩勝' },
                ].map(opt => (
                  <button
                    key={opt.val}
                    type="button"
                    onClick={() => setBestOf(opt.val)}
                    style={{
                      flex: 1,
                      padding: '8px 12px',
                      borderRadius: '10px',
                      border: bestOf === opt.val ? '1px solid #06b6d4' : '1px solid rgba(148,163,184,0.2)',
                      background: bestOf === opt.val ? 'rgba(6, 182, 212, 0.2)' : 'rgba(30, 41, 59, 0.5)',
                      color: bestOf === opt.val ? '#67e8f9' : '#cbd5e1',
                      fontWeight: 800,
                      fontSize: '0.82rem',
                      cursor: 'pointer',
                    }}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            ) : (
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                <span style={{ fontSize: '0.8rem', color: '#94a3b8', fontWeight: 700, minWidth: '72px' }}>
                  預設鎖定：
                </span>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: '6px', flex: 1 }}>
                  {TARGET_STRATEGIES.map(st => (
                    <button
                      key={st.key}
                      type="button"
                      onClick={() => setDefaultTargetMode(st.key)}
                      style={{
                        padding: '7px 6px',
                        borderRadius: '10px',
                        border:
                          defaultTargetMode === st.key
                            ? '1px solid #ec4899'
                            : '1px solid rgba(148,163,184,0.2)',
                        background:
                          defaultTargetMode === st.key
                            ? 'rgba(236, 72, 153, 0.22)'
                            : 'rgba(30, 41, 59, 0.5)',
                        color: defaultTargetMode === st.key ? '#fbcfe8' : '#cbd5e1',
                        fontWeight: 700,
                        fontSize: '0.76rem',
                        cursor: 'pointer',
                      }}
                    >
                      {st.label}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {/* 3-Tier Gravity Speed */}
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
              <span style={{ fontSize: '0.8rem', color: '#94a3b8', fontWeight: 700, minWidth: '72px' }}>
                初始速度：
              </span>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '8px', flex: 1 }}>
                {SPEED_OPTIONS.map(sp => (
                  <button
                    key={sp.level}
                    type="button"
                    onClick={() => setStartLevel(sp.level)}
                    style={{
                      padding: '8px 6px',
                      borderRadius: '10px',
                      border:
                        startLevel === sp.level
                          ? '1px solid #facc15'
                          : '1px solid rgba(148,163,184,0.2)',
                      background:
                        startLevel === sp.level
                          ? 'rgba(250, 204, 21, 0.16)'
                          : 'rgba(30, 41, 59, 0.5)',
                      color: startLevel === sp.level ? '#fde047' : '#cbd5e1',
                      fontWeight: 800,
                      fontSize: '0.78rem',
                      cursor: 'pointer',
                    }}
                  >
                    <div>{sp.label}</div>
                    <div style={{ fontSize: '0.66rem', opacity: 0.72, marginTop: '1px' }}>{sp.sub}</div>
                  </button>
                ))}
              </div>
            </div>

            {/* Broadcast Toggle & Create Button */}
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: '12px',
                flexWrap: 'wrap',
                marginTop: '2px',
              }}
            >
              <label
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: '7px',
                  fontSize: '0.8rem',
                  color: '#cbd5e1',
                  cursor: 'pointer',
                }}
              >
                <input
                  type="checkbox"
                  checked={broadcastInvite}
                  onChange={e => setBroadcastInvite(e.target.checked)}
                  style={{ accentColor: '#06b6d4', width: '15px', height: '15px' }}
                />
                <span>📢 開房時向世界大廳發送一鍵加入邀請</span>
              </label>

              <button
                type="button"
                onClick={() =>
                  onCreateRoom({
                    mode,
                    bestOf,
                    startLevel,
                    defaultTargetMode,
                    broadcastInvite,
                  })
                }
                style={{
                  padding: '11px 24px',
                  borderRadius: '13px',
                  border: 'none',
                  background:
                    mode === 'duel'
                      ? 'linear-gradient(135deg, #06b6d4 0%, #2563eb 100%)'
                      : 'linear-gradient(135deg, #ec4899 0%, #9333ea 100%)',
                  color: '#ffffff',
                  fontWeight: 900,
                  fontSize: '0.94rem',
                  cursor: 'pointer',
                  boxShadow:
                    mode === 'duel'
                      ? '0 6px 20px rgba(6, 182, 212, 0.38)'
                      : '0 6px 20px rgba(236, 72, 153, 0.38)',
                }}
              >
                🚀 立即開房
              </button>
            </div>
          </div>

          {/* Public Rooms List & Manual ID Join */}
          <div
            style={{
              background: 'rgba(15, 23, 42, 0.92)',
              border: '1px solid rgba(148, 163, 184, 0.22)',
              borderRadius: '20px',
              padding: '16px 18px',
              display: 'flex',
              flexDirection: 'column',
              gap: '12px',
            }}
          >
            <div
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                gap: '10px',
                flexWrap: 'wrap',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                <span style={{ fontWeight: 800, fontSize: '0.94rem', color: '#e2e8f0' }}>
                  📡 公開對戰房間
                </span>
                <button
                  type="button"
                  onClick={fetchRooms}
                  style={{
                    background: 'rgba(30, 41, 59, 0.8)',
                    border: '1px solid rgba(148, 163, 184, 0.25)',
                    color: '#94a3b8',
                    borderRadius: '8px',
                    padding: '3px 9px',
                    fontSize: '0.73rem',
                    fontWeight: 700,
                    cursor: 'pointer',
                  }}
                >
                  {loadingRooms ? '刷新中...' : '🔄 刷新'}
                </button>
              </div>

              <form onSubmit={handleManualJoin} style={{ display: 'flex', gap: '6px' }}>
                <input
                  type="text"
                  value={joinRoomInput}
                  onChange={e => setJoinRoomInput(e.target.value.toUpperCase())}
                  placeholder="輸入 6 碼房號"
                  maxLength={8}
                  style={{
                    width: '125px',
                    padding: '6px 10px',
                    borderRadius: '10px',
                    border: '1px solid rgba(148, 163, 184, 0.3)',
                    background: 'rgba(9, 13, 22, 0.8)',
                    color: '#f1f5f9',
                    fontSize: '0.82rem',
                    fontWeight: 700,
                    letterSpacing: '1px',
                  }}
                />
                <button
                  type="submit"
                  style={{
                    padding: '6px 13px',
                    borderRadius: '10px',
                    border: '1px solid #06b6d4',
                    background: 'rgba(6, 182, 212, 0.18)',
                    color: '#67e8f9',
                    fontWeight: 800,
                    fontSize: '0.8rem',
                    cursor: 'pointer',
                  }}
                >
                  加入
                </button>
              </form>
            </div>

            {rooms.length === 0 ? (
              <div
                style={{
                  padding: '26px 14px',
                  textAlign: 'center',
                  color: '#64748b',
                  fontSize: '0.85rem',
                  border: '1px dashed rgba(148, 163, 184, 0.2)',
                  borderRadius: '14px',
                }}
              >
                目前尚無公開房間，點擊上方「🚀 立即開房」號召全服對決吧！
              </div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                {rooms.map(r => {
                  const isDuel = r.mode === 'duel';
                  const isFullOrPlaying = r.playerCount >= r.maxPlayers || r.status !== 'waiting';
                  return (
                    <div
                      key={r.roomId}
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: '10px',
                        padding: '11px 14px',
                        borderRadius: '14px',
                        background: 'rgba(30, 41, 59, 0.55)',
                        border: `1px solid ${isDuel ? 'rgba(6,182,212,0.28)' : 'rgba(236,72,153,0.28)'}`,
                        flexWrap: 'wrap',
                      }}
                    >
                      <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
                        <span
                          style={{
                            padding: '3px 9px',
                            borderRadius: '999px',
                            fontSize: '0.74rem',
                            fontWeight: 800,
                            background: isDuel ? 'rgba(6,182,212,0.2)' : 'rgba(236,72,153,0.2)',
                            color: isDuel ? '#67e8f9' : '#f9a8d4',
                            border: `1px solid ${isDuel ? '#06b6d4' : '#ec4899'}`,
                          }}
                        >
                          {isDuel ? `⚔️ 1v1 BO${r.bestOf || 1}` : '🔥 亂鬥'}
                        </span>

                        <span style={{ fontWeight: 900, color: '#f8fafc', fontSize: '0.9rem' }}>
                          [{r.roomId}]
                        </span>

                        <span style={{ fontSize: '0.8rem', color: '#cbd5e1' }}>
                          房主：{r.ownerNickname}
                        </span>

                        <span
                          style={{
                            fontSize: '0.76rem',
                            color: '#facc15',
                            background: 'rgba(250, 204, 21, 0.12)',
                            padding: '2px 8px',
                            borderRadius: '6px',
                            fontWeight: 700,
                          }}
                        >
                          Lv.{r.startLevel}
                        </span>
                      </div>

                      <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                        <span style={{ fontSize: '0.8rem', color: '#94a3b8', fontWeight: 700 }}>
                          {isDuel ? '⚔️' : '🔥'} {r.playerCount}/{r.maxPlayers}
                          {r.spectatorCount > 0 ? ` (${r.spectatorCount}觀戰)` : ''}
                          {' · '}
                          <span style={{ color: r.status === 'waiting' ? '#4ade80' : '#fb923c' }}>
                            {r.status === 'waiting' ? '等待中' : '激戰中'}
                          </span>
                        </span>

                        <button
                          type="button"
                          onClick={() => onJoinRoom(r.roomId)}
                          style={{
                            padding: '6px 14px',
                            borderRadius: '10px',
                            border: 'none',
                            background: isFullOrPlaying
                              ? 'rgba(148, 163, 184, 0.22)'
                              : 'linear-gradient(135deg, #06b6d4 0%, #3b82f6 100%)',
                            color: isFullOrPlaying ? '#e2e8f0' : '#ffffff',
                            fontWeight: 800,
                            fontSize: '0.8rem',
                            cursor: 'pointer',
                          }}
                        >
                          {isFullOrPlaying ? '👁️ 觀戰/排隊' : '⚡ 加入'}
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}

      {/* ================================================================= */}
      {/* TAB 2: SINGLE-PLAYER 40L SPRINT & MONTHLY LEADERBOARD             */}
      {/* ================================================================= */}
      {activeTab === 'sprint' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '14px', paddingBottom: '58px' }}>
          {/* 40L Launch Card */}
          <div
            style={{
              background: 'linear-gradient(135deg, rgba(15, 23, 42, 0.96), rgba(30, 41, 59, 0.92))',
              border: '1px solid rgba(250, 204, 21, 0.45)',
              borderRadius: '20px',
              padding: '18px',
              display: 'flex',
              flexDirection: 'column',
              gap: '12px',
              boxShadow: '0 10px 28px rgba(250, 204, 21, 0.1)',
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px' }}>
              <div>
                <div style={{ fontWeight: 900, fontSize: '1.05rem', color: '#fde047' }}>
                  ⚡ 40 行極速衝刺賽 (40-Line Sprint)
                </div>
                <div style={{ fontSize: '0.78rem', color: '#94a3b8', marginTop: '2px' }}>
                  以最快速度消除 40 行！刷新當月第 1 名將觸發全服速通王榮耀廣播
                </div>
              </div>

              <button
                type="button"
                onClick={() => onStartSprint(sprintLevel)}
                style={{
                  padding: '11px 22px',
                  borderRadius: '13px',
                  border: 'none',
                  background: 'linear-gradient(135deg, #facc15 0%, #ea580c 100%)',
                  color: '#090d16',
                  fontWeight: 900,
                  fontSize: '0.94rem',
                  cursor: 'pointer',
                  boxShadow: '0 6px 20px rgba(234, 88, 12, 0.4)',
                }}
              >
                ⏱️ 開始 40L 計時挑戰
              </button>
            </div>

            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
              <span style={{ fontSize: '0.78rem', color: '#94a3b8', fontWeight: 700 }}>重力檔位：</span>
              {SPEED_OPTIONS.map(sp => (
                <button
                  key={sp.level}
                  type="button"
                  onClick={() => setSprintLevel(sp.level)}
                  style={{
                    padding: '5px 12px',
                    borderRadius: '999px',
                    border:
                      sprintLevel === sp.level
                        ? '1px solid #facc15'
                        : '1px solid rgba(148,163,184,0.22)',
                    background:
                      sprintLevel === sp.level ? 'rgba(250, 204, 21, 0.18)' : 'rgba(15, 23, 42, 0.6)',
                    color: sprintLevel === sp.level ? '#fde047' : '#cbd5e1',
                    fontSize: '0.76rem',
                    fontWeight: 700,
                    cursor: 'pointer',
                  }}
                >
                  {sp.label}
                </button>
              ))}
            </div>
          </div>

          {/* Last Month Hall of Fame Top 3 */}
          {hallOfFame.length > 0 && (
            <div
              style={{
                background: 'rgba(15, 23, 42, 0.9)',
                border: '1px solid rgba(250, 204, 21, 0.28)',
                borderRadius: '18px',
                padding: '14px 16px',
              }}
            >
              <div style={{ fontSize: '0.82rem', fontWeight: 800, color: '#fde047', marginBottom: '10px' }}>
                🏛️ 上月名人堂 ({leaderboardData?.prevMonth})
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: '8px' }}>
                {hallOfFame.map(h => (
                  <div
                    key={h.username}
                    style={{
                      padding: '8px 12px',
                      borderRadius: '12px',
                      background: 'rgba(30, 41, 59, 0.65)',
                      border: '1px solid rgba(250, 204, 21, 0.2)',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                    }}
                  >
                    <span style={{ fontWeight: 800, fontSize: '0.82rem', color: '#f8fafc' }}>
                      {h.rank === 1 ? '🥇' : h.rank === 2 ? '🥈' : '🥉'} {h.nickname}
                    </span>
                    <span style={{ fontWeight: 900, fontSize: '0.84rem', color: '#fde047' }}>
                      {formatSprintTime(h.timeMs)}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Current Month Top 50 */}
          <div
            style={{
              background: 'rgba(15, 23, 42, 0.92)',
              border: '1px solid rgba(148, 163, 184, 0.22)',
              borderRadius: '20px',
              padding: '16px 18px',
              display: 'flex',
              flexDirection: 'column',
              gap: '10px',
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <span style={{ fontWeight: 800, fontSize: '0.94rem', color: '#e2e8f0' }}>
                🏆 本月 40L 速通排行榜 ({leaderboardData?.currentMonth || '本月'})
              </span>
              <button
                type="button"
                onClick={fetchLeaderboard}
                style={{
                  background: 'rgba(30, 41, 59, 0.8)',
                  border: '1px solid rgba(148, 163, 184, 0.25)',
                  color: '#94a3b8',
                  borderRadius: '8px',
                  padding: '3px 9px',
                  fontSize: '0.73rem',
                  fontWeight: 700,
                  cursor: 'pointer',
                }}
              >
                {loadingBoard ? '載入中...' : '🔄 刷新'}
              </button>
            </div>

            {entries.length === 0 ? (
              <div
                style={{
                  padding: '28px 14px',
                  textAlign: 'center',
                  color: '#64748b',
                  fontSize: '0.85rem',
                  border: '1px dashed rgba(148, 163, 184, 0.2)',
                  borderRadius: '14px',
                }}
              >
                本月榜首虛位以待！立即完成 40 行競速搶下第一名速通王頭銜！
              </div>
            ) : (
              <div
                style={{
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '6px',
                  maxHeight: '340px',
                  overflowY: 'auto',
                  paddingRight: '4px',
                }}
              >
                {entries.map(item => {
                  const isMe = item.username === username;
                  const medal =
                    item.rank === 1 ? '🥇' : item.rank === 2 ? '🥈' : item.rank === 3 ? '🥉' : `#${item.rank}`;
                  return (
                    <div
                      key={item.username}
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        padding: '9px 12px',
                        borderRadius: '12px',
                        background: isMe
                          ? 'linear-gradient(90deg, rgba(6, 182, 212, 0.22), rgba(15, 23, 42, 0.85))'
                          : 'rgba(30, 41, 59, 0.48)',
                        border: isMe
                          ? '1px solid rgba(6, 182, 212, 0.6)'
                          : '1px solid rgba(148, 163, 184, 0.14)',
                      }}
                    >
                      <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                        <span
                          style={{
                            minWidth: '32px',
                            fontWeight: 900,
                            fontSize: item.rank <= 3 ? '1.05rem' : '0.84rem',
                            color: item.rank === 1 ? '#facc15' : '#94a3b8',
                          }}
                        >
                          {medal}
                        </span>
                        <div>
                          <div style={{ fontWeight: 800, fontSize: '0.88rem', color: isMe ? '#67e8f9' : '#f1f5f9' }}>
                            {item.nickname} {isMe && '(你)'}
                          </div>
                          <div style={{ fontSize: '0.7rem', color: '#64748b' }}>
                            {item.lpm} LPM · {item.piecesPlaced} 顆 · Max Combo {item.maxCombo}
                          </div>
                        </div>
                      </div>

                      <div
                        style={{
                          fontFamily: 'monospace',
                          fontWeight: 900,
                          fontSize: '0.98rem',
                          color: item.rank === 1 ? '#fde047' : '#67e8f9',
                        }}
                      >
                        {formatSprintTime(item.timeMs)}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Pinned Bottom Player Rank & Chase Bar */}
          <div
            style={{
              position: 'fixed',
              bottom: '12px',
              left: '50%',
              transform: 'translateX(-50%)',
              width: 'min(732px, calc(100vw - 24px))',
              background: 'rgba(9, 13, 22, 0.94)',
              backdropFilter: 'blur(12px)',
              border: '1px solid rgba(6, 182, 212, 0.5)',
              borderRadius: '16px',
              padding: '10px 16px',
              boxShadow: '0 10px 30px rgba(0, 0, 0, 0.6)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: '10px',
              flexWrap: 'wrap',
              zIndex: 40,
            }}
          >
            {isGuest ? (
              <>
                <span style={{ fontSize: '0.82rem', color: '#fde047', fontWeight: 700 }}>
                  👻 遊客模式成績僅供試算排名 · 註冊正式會員即可上榜爭奪速通王！
                </span>
                {onRegisterUpgrade && (
                  <button
                    type="button"
                    onClick={onRegisterUpgrade}
                    style={{
                      padding: '5px 12px',
                      borderRadius: '999px',
                      border: 'none',
                      background: 'linear-gradient(135deg, #f59e0b 0%, #ea580c 100%)',
                      color: '#fff',
                      fontWeight: 800,
                      fontSize: '0.76rem',
                      cursor: 'pointer',
                    }}
                  >
                    免費註冊上榜
                  </button>
                )}
              </>
            ) : myStatus?.rank ? (
              <div style={{ fontSize: '0.84rem', fontWeight: 800, color: '#e2e8f0' }}>
                ⚡ 你目前第 <span style={{ color: '#fde047' }}>{myStatus.rank}</span> 名 (
                <span style={{ color: '#67e8f9' }}>{formatSprintTime(myStatus.timeMs)}</span>)
                {myStatus.nextTarget ? (
                  <span style={{ color: '#cbd5e1' }}>
                    {' ｜ '}再快{' '}
                    <span style={{ color: '#f472b6' }}>
                      {(myStatus.nextTarget.gapMs / 1000).toFixed(2)} 秒
                    </span>{' '}
                    即可超越第 {myStatus.nextTarget.rank} 名 ({myStatus.nextTarget.nickname})
                  </span>
                ) : (
                  <span style={{ color: '#fde047' }}> ｜ 👑 你是本月第 1 名速通王！</span>
                )}
              </div>
            ) : (
              <span style={{ fontSize: '0.82rem', color: '#94a3b8', fontWeight: 700 }}>
                🎯 你本月尚未留下 40L 競速紀錄，完成一局即可自動上榜！
              </span>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
