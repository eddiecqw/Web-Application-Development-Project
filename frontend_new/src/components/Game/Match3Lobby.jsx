import React, { useState, useEffect, useCallback } from 'react';

function getBaseApiUrl() {
  if (import.meta.env.VITE_API_URL) return import.meta.env.VITE_API_URL;
  return (import.meta.env.VITE_WS_URL || 'ws://localhost:53840/ws')
    .replace('ws://', 'http://')
    .replace('wss://', 'https://')
    .replace('/ws', '');
}

function formatSeasonCountdown(seasonEndMs) {
  if (!seasonEndMs) return '';
  const diff = Math.max(0, seasonEndMs - Date.now());
  const days = Math.floor(diff / (1000 * 60 * 60 * 24));
  const hours = Math.floor((diff % (1000 * 60 * 60 * 24)) / (1000 * 60 * 60));
  return `${days} 天 ${hours} 小時後換季`;
}

export default function Match3Lobby({
  onStartClassic,
  onCreateRoom,
  onJoinRoom,
  onBack,
  username,
  nickname,
  onNicknameChange,
  connectionState = 'open',
  onReconnect,
}) {
  const [activeModeTab, setActiveModeTab] = useState('classic'); // 'classic' | 'battle' | 'casual'
  const [boardTab, setBoardTab] = useState('current'); // 'current' | 'hallOfFame'
  const [joinId, setJoinId] = useState('');
  const [autoBroadcastInvite, setAutoBroadcastInvite] = useState(true);

  const [availableRooms, setAvailableRooms] = useState([]);
  const [leaderboard, setLeaderboard] = useState(null);
  const [isLoadingBoard, setIsLoadingBoard] = useState(true);
  const [backendOutdated, setBackendOutdated] = useState(false);

  const isGuest = /^guest_/i.test(username || '');
  const cleanNickname = nickname.trim() || username?.split('@')[0] || '玩家';

  const fetchRooms = useCallback(async () => {
    try {
      const baseUrl = getBaseApiUrl();
      const response = await fetch(`${baseUrl}/api/match3-rooms`);
      const data = await response.json();
      if (data.success) setAvailableRooms(data.rooms || []);
    } catch {
      // Ignore transient polling error
    }
  }, []);

  const fetchLeaderboard = useCallback(async () => {
    try {
      const baseUrl = getBaseApiUrl();
      const response = await fetch(
        `${baseUrl}/api/match3/leaderboard?username=${encodeURIComponent(username || '')}`
      );
      if (response.status === 404) {
        setBackendOutdated(true);
        return;
      }
      const data = await response.json();
      if (data.success) {
        setBackendOutdated(false);
        setLeaderboard(data);
      }
    } catch {
      // Ignore transient leaderboard error
    } finally {
      setIsLoadingBoard(false);
    }
  }, [username]);

  useEffect(() => {
    fetchRooms();
    fetchLeaderboard();
    const roomInterval = setInterval(fetchRooms, 3500);
    const lbInterval = setInterval(fetchLeaderboard, 15000);
    return () => {
      clearInterval(roomInterval);
      clearInterval(lbInterval);
    };
  }, [fetchRooms, fetchLeaderboard]);

  const battleRooms = availableRooms.filter(r => r.mode === 'battle');
  const casualRooms = availableRooms.filter(r => r.mode !== 'battle');

  const renderMedal = rank => {
    if (rank === 1) return '🥇';
    if (rank === 2) return '🥈';
    if (rank === 3) return '🥉';
    return `#${rank}`;
  };

  const myStatus = leaderboard?.myStatus;

  return (
    <div
      style={{
        background: 'rgba(255, 255, 255, 0.86)',
        backdropFilter: 'blur(20px) saturate(1.3)',
        WebkitBackdropFilter: 'blur(20px) saturate(1.3)',
        padding: '22px 20px',
        borderRadius: '26px',
        boxShadow: '0 24px 55px rgba(15, 23, 42, 0.28)',
        width: '100%',
        maxWidth: '520px',
        textAlign: 'center',
        color: '#1e293b',
        border: '1.5px solid rgba(255, 255, 255, 0.78)',
        position: 'relative',
        maxHeight: 'calc(100dvh - 36px)',
        display: 'flex',
        flexDirection: 'column',
        overflow: 'hidden',
      }}
    >
      {/* 頂部返回與標題 */}
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '12px' }}>
        {onBack ? (
          <button
            type="button"
            onClick={onBack}
            style={{
              background: '#f1f5f9',
              color: '#0f766e',
              border: '1px solid #cbd5e1',
              padding: '6px 12px',
              borderRadius: '10px',
              fontWeight: 700,
              fontSize: '0.84rem',
              cursor: 'pointer',
            }}
          >
            ← 返回大廳
          </button>
        ) : (
          <div style={{ width: '80px' }} />
        )}

        <div style={{ textAlign: 'center' }}>
          <h1
            style={{
              margin: 0,
              fontSize: '1.55rem',
              fontWeight: 900,
              background: 'linear-gradient(135deg, #059669 0%, #ea580c 100%)',
              WebkitBackgroundClip: 'text',
              color: 'transparent',
            }}
          >
            🍉 夏日消消樂
          </h1>
        </div>

        <button
          type="button"
          onClick={() => {
            fetchLeaderboard();
            fetchRooms();
          }}
          title="重新整理榜單與房間"
          style={{
            background: '#f8fafc',
            border: '1px solid #cbd5e1',
            borderRadius: '10px',
            padding: '6px 10px',
            fontSize: '0.82rem',
            fontWeight: 700,
            color: '#475569',
            cursor: 'pointer',
          }}
        >
          🔄 刷新
        </button>
      </div>

      {/* 連線狀態與後端版本提示 */}
      {(connectionState !== 'open' || backendOutdated) && (
        <div
          style={{
            marginBottom: '10px',
            padding: '7px 11px',
            borderRadius: '11px',
            fontSize: '0.75rem',
            fontWeight: 700,
            textAlign: 'left',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '8px',
            background: connectionState === 'closed' ? '#fef2f2' : '#fffbeb',
            color: connectionState === 'closed' ? '#b91c1c' : '#92400e',
            border: `1px solid ${connectionState === 'closed' ? '#fecaca' : '#fde68a'}`,
          }}
        >
          <span>
            {connectionState === 'connecting'
              ? '🟡 正在連線至遊戲伺服器（雲端喚醒約需數秒）...'
              : connectionState === 'closed'
                ? '🔴 與遊戲伺服器連線中斷，正在嘗試重連...'
                : '⚠️ 偵測到遠端後端尚未部署新版 Match-3 服務，請推送更新 auth-server 以啟用月榜與 1v1 攻防！'}
          </span>
          {connectionState === 'closed' && onReconnect && (
            <button
              type="button"
              onClick={onReconnect}
              style={{
                padding: '3px 9px',
                borderRadius: '8px',
                border: 'none',
                background: '#dc2626',
                color: '#fff',
                fontWeight: 800,
                fontSize: '0.72rem',
                whiteSpace: 'nowrap',
                cursor: 'pointer',
              }}
            >
              立即重連
            </button>
          )}
        </div>
      )}

      {/* 暱稱設定列 */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: '8px',
          background: '#f8fafc',
          border: '1px solid #e2e8f0',
          borderRadius: '12px',
          padding: '6px 12px',
          marginBottom: '12px',
        }}
      >
        <span style={{ fontSize: '0.82rem', fontWeight: 700, color: '#64748b', whiteSpace: 'nowrap' }}>
          👤 稱號
        </span>
        <input
          type="text"
          value={nickname}
          maxLength={20}
          onChange={e => onNicknameChange(e.target.value)}
          placeholder="輸入你在榜單與對戰顯示的暱稱..."
          style={{
            flex: 1,
            border: 'none',
            background: 'transparent',
            fontSize: '0.9rem',
            fontWeight: 700,
            color: '#0f172a',
            outline: 'none',
          }}
        />
        {isGuest && (
          <span
            style={{
              fontSize: '0.7rem',
              background: '#fef3c7',
              color: '#b45309',
              padding: '2px 8px',
              borderRadius: '999px',
              fontWeight: 700,
              whiteSpace: 'nowrap',
            }}
          >
            👻 遊客
          </span>
        )}
      </div>

      {/* 三模式分段切換列 */}
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: '1.15fr 1.15fr 0.85fr',
          gap: '6px',
          background: '#e2e8f0',
          padding: '4px',
          borderRadius: '14px',
          marginBottom: '14px',
          flexShrink: 0,
        }}
      >
        {[
          { id: 'classic', label: '🏆 經典刷榜', sub: '90s 月榜' },
          { id: 'battle', label: '⚔️ 1v1 對決', sub: '即時攻防' },
          { id: 'casual', label: '🌴 休閒', sub: '無盡同樂' },
        ].map(tab => {
          const active = activeModeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveModeTab(tab.id)}
              style={{
                border: 'none',
                borderRadius: '11px',
                padding: '7px 6px',
                background: active ? '#ffffff' : 'transparent',
                color: active ? '#0f172a' : '#475569',
                boxShadow: active ? '0 3px 10px rgba(15, 23, 42, 0.1)' : 'none',
                transition: 'all 0.18s ease',
                cursor: 'pointer',
              }}
            >
              <div style={{ fontWeight: 800, fontSize: '0.86rem' }}>{tab.label}</div>
              <div style={{ fontSize: '0.68rem', color: active ? '#ea580c' : '#64748b', fontWeight: 600 }}>
                {tab.sub}
              </div>
            </button>
          );
        })}
      </div>

      {/* ================= TAB 1: 經典 90 秒刷榜 + 每月榜單 ================= */}
      {activeModeTab === 'classic' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '12px', flex: 1, minHeight: 0, overflow: 'hidden' }}>
          {/* 立即開局卡片 */}
          <div
            style={{
              background: 'linear-gradient(135deg, #ecfdf5 0%, #fff7ed 100%)',
              border: '1.5px solid #fed7aa',
              borderRadius: '16px',
              padding: '13px 15px',
              textAlign: 'left',
              flexShrink: 0,
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
              <div>
                <div style={{ fontWeight: 900, fontSize: '0.98rem', color: '#9a3412' }}>
                  ⏱️ 經典 90 秒標準刷榜賽
                </div>
                <div style={{ fontSize: '0.75rem', color: '#64748b', marginTop: '3px' }}>
                  固定規則 · 每人保留本月最高分 · 登頂即享大廳廣播與 🍉 夏日瓜王稱號
                </div>
              </div>
              <button
                type="button"
                onClick={() => onStartClassic(cleanNickname)}
                style={{
                  width: '100%',
                  marginTop: '8px',
                  padding: '11px 16px',
                  border: 'none',
                  borderRadius: '12px',
                  background: 'linear-gradient(135deg, #f59e0b 0%, #ea580c 100%)',
                  color: '#ffffff',
                  fontWeight: 900,
                  fontSize: '0.98rem',
                  boxShadow: '0 6px 16px rgba(234, 88, 12, 0.3)',
                  cursor: 'pointer',
                }}
              >
                ⚡ 立即開始 90 秒刷榜挑戰
              </button>
            </div>
          </div>

          {/* 排行榜與上月名人堂容器 */}
          <div
            style={{
              flex: 1,
              minHeight: 0,
              display: 'flex',
              flexDirection: 'column',
              background: '#ffffff',
              border: '1px solid #e2e8f0',
              borderRadius: '16px',
              overflow: 'hidden',
            }}
          >
            {/* 榜單頁籤與換季倒數 */}
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                padding: '8px 12px',
                background: '#f8fafc',
                borderBottom: '1px solid #e2e8f0',
                gap: '8px',
              }}
            >
              <div style={{ display: 'flex', gap: '6px' }}>
                <button
                  type="button"
                  onClick={() => setBoardTab('current')}
                  style={{
                    padding: '5px 10px',
                    borderRadius: '999px',
                    border: 'none',
                    fontSize: '0.78rem',
                    fontWeight: 800,
                    background: boardTab === 'current' ? '#0f766e' : '#e2e8f0',
                    color: boardTab === 'current' ? '#ffffff' : '#475569',
                    cursor: 'pointer',
                  }}
                >
                  🔥 本月榜單 ({leaderboard?.monthKey || '...'})
                </button>
                <button
                  type="button"
                  onClick={() => setBoardTab('hallOfFame')}
                  style={{
                    padding: '5px 10px',
                    borderRadius: '999px',
                    border: 'none',
                    fontSize: '0.78rem',
                    fontWeight: 800,
                    background: boardTab === 'hallOfFame' ? '#b45309' : '#e2e8f0',
                    color: boardTab === 'hallOfFame' ? '#ffffff' : '#475569',
                    cursor: 'pointer',
                  }}
                >
                  🏆 上月名人堂
                </button>
              </div>
              {leaderboard?.seasonEndMs && (
                <span style={{ fontSize: '0.7rem', color: '#64748b', fontWeight: 600, whiteSpace: 'nowrap' }}>
                  ⏳ {formatSeasonCountdown(leaderboard.seasonEndMs)}
                </span>
              )}
            </div>

            {/* 榜單捲動列表 */}
            <div style={{ flex: 1, minHeight: '140px', overflowY: 'auto', padding: '10px 12px' }}>
              {isLoadingBoard ? (
                <div style={{ padding: '24px', color: '#94a3b8', fontSize: '0.85rem' }}>載入月榜數據中...</div>
              ) : boardTab === 'current' ? (
                leaderboard?.currentTop?.length > 0 ? (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                    {leaderboard.currentTop.map(row => {
                      const isMe = row.username === username;
                      return (
                        <div
                          key={`${row.username}-${row.rank}`}
                          style={{
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'space-between',
                            padding: '8px 12px',
                            borderRadius: '11px',
                            background: isMe
                              ? 'linear-gradient(135deg, #eef2ff 0%, #e0f2fe 100%)'
                              : row.rank === 1
                                ? 'linear-gradient(135deg, #fffbeb 0%, #fef3c7 100%)'
                                : '#f8fafc',
                            border: isMe
                              ? '1.5px solid #6366f1'
                              : row.rank === 1
                                ? '1px solid #fcd34d'
                                : '1px solid #f1f5f9',
                          }}
                        >
                          <div style={{ display: 'flex', alignItems: 'center', gap: '10px', minWidth: 0 }}>
                            <span
                              style={{
                                width: '28px',
                                textAlign: 'center',
                                fontWeight: 900,
                                fontSize: row.rank <= 3 ? '1.15rem' : '0.84rem',
                                color: row.rank <= 3 ? '#b45309' : '#64748b',
                                flexShrink: 0,
                              }}
                            >
                              {renderMedal(row.rank)}
                            </span>
                            <div style={{ textAlign: 'left', minWidth: 0 }}>
                              <div
                                style={{
                                  fontWeight: 800,
                                  fontSize: '0.88rem',
                                  color: '#0f172a',
                                  overflow: 'hidden',
                                  textOverflow: 'ellipsis',
                                  whiteSpace: 'nowrap',
                                }}
                              >
                                {row.nickname}
                                {row.rank === 1 && (
                                  <span style={{ marginLeft: '5px', fontSize: '0.7rem', color: '#059669' }}>
                                    🍉 瓜王
                                  </span>
                                )}
                                {isMe && (
                                  <span style={{ marginLeft: '5px', fontSize: '0.7rem', color: '#4f46e5' }}>
                                    (你)
                                  </span>
                                )}
                              </div>
                              {row.maxCombo > 0 && (
                                <div style={{ fontSize: '0.7rem', color: '#64748b' }}>
                                  最高連擊 {row.maxCombo} Combo
                                </div>
                              )}
                            </div>
                          </div>
                          <div style={{ fontWeight: 900, fontSize: '0.96rem', color: '#ea580c', flexShrink: 0 }}>
                            {row.score.toLocaleString()}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                ) : (
                  <div style={{ padding: '24px 12px', color: '#64748b', fontSize: '0.86rem', lineHeight: 1.6 }}>
                    <div style={{ fontSize: '2rem', marginBottom: '4px' }}>🍉</div>
                    本月瓜王寶座目前空缺中！
                    <br />
                    快成為本月第一位登頂傳奇吧！
                  </div>
                )
              ) : leaderboard?.hallOfFame?.length > 0 ? (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                  <div style={{ fontSize: '0.75rem', color: '#92400e', fontWeight: 700, marginBottom: '2px' }}>
                    ✨ {leaderboard.prevMonthKey} 月榜封存前三名（全站聊天室享有專屬稱號與升級特效）
                  </div>
                  {leaderboard.hallOfFame.map(row => (
                    <div
                      key={row.username}
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        padding: '10px 14px',
                        borderRadius: '12px',
                        background:
                          row.rank === 1
                            ? 'linear-gradient(135deg, #fef3c7 0%, #fde68a 100%)'
                            : row.rank === 2
                              ? 'linear-gradient(135deg, #f1f5f9 0%, #e2e8f0 100%)'
                              : 'linear-gradient(135deg, #ffedd5 0%, #fed7aa 100%)',
                        border: '1px solid rgba(180, 83, 9, 0.2)',
                      }}
                    >
                      <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                        <span style={{ fontSize: '1.35rem' }}>{renderMedal(row.rank)}</span>
                        <div style={{ textAlign: 'left' }}>
                          <div style={{ fontWeight: 900, color: '#0f172a', fontSize: '0.92rem' }}>{row.nickname}</div>
                          <div style={{ fontSize: '0.72rem', color: '#78350f' }}>
                            {row.rank === 1 ? '🍉 上月夏日瓜王' : row.rank === 2 ? '🥈 消消樂亞軍' : '🥉 消消樂季軍'}
                          </div>
                        </div>
                      </div>
                      <div style={{ fontWeight: 900, fontSize: '1rem', color: '#9a3412' }}>
                        {row.score.toLocaleString()} 分
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <div style={{ padding: '26px 12px', color: '#94a3b8', fontSize: '0.84rem' }}>
                  🏛️ 上月（{leaderboard?.prevMonthKey}）尚無名人堂封存紀錄
                </div>
              )}
            </div>

            {/* 底部釘選「我的排名」與追趕提示列 */}
            <div
              style={{
                padding: '10px 14px',
                background: 'linear-gradient(135deg, #0f172a 0%, #1e293b 100%)',
                color: '#f8fafc',
                fontSize: '0.8rem',
                fontWeight: 700,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: '8px',
                textAlign: 'left',
              }}
            >
              {isGuest ? (
                <span>👻 遊客可試玩 90 秒並預覽模擬排名 · 註冊正式會員即可登錄月榜！</span>
              ) : myStatus?.rank === 1 ? (
                <span>
                  👑 你目前穩坐本月第 1 名（{myStatus.score.toLocaleString()} 分）！持續捍衛瓜王寶座！
                </span>
              ) : myStatus?.rank ? (
                <span>
                  🎯 你目前第 <strong style={{ color: '#fcd34d' }}>{myStatus.rank}</strong> 名（
                  {myStatus.score.toLocaleString()} 分）｜再拿{' '}
                  <strong style={{ color: '#34d399' }}>{myStatus.nextTarget?.gap?.toLocaleString()}</strong> 分就能超越第{' '}
                  {myStatus.nextTarget?.rank} 名！
                </span>
              ) : (
                <span>
                  🔥 你本月尚未上榜｜完成一局經典 90 秒即可獲得排名
                  {myStatus?.totalPlayers > 0 ? `（目前共 ${myStatus.totalPlayers} 人參戰）` : '！'}
                </span>
              )}
            </div>
          </div>
        </div>
      )}

      {/* ================= TAB 2: 1v1 即時攻防對決 ================= */}
      {activeModeTab === 'battle' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '12px', flex: 1, minHeight: 0, overflowY: 'auto' }}>
          {/* 攻防機制小卡 */}
          <div
            style={{
              background: 'linear-gradient(135deg, #fff1f2 0%, #eff6ff 100%)',
              border: '1.5px solid #fecdd3',
              borderRadius: '16px',
              padding: '12px 14px',
              textAlign: 'left',
            }}
          >
            <div style={{ fontWeight: 900, fontSize: '0.94rem', color: '#be123c', marginBottom: '6px' }}>
              ⚔️ 90 秒同種子公平開局 · 即時攻防博弈
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: '6px', fontSize: '0.73rem' }}>
              <div style={{ background: 'rgba(255,255,255,0.85)', padding: '7px', borderRadius: '10px' }}>
                <div style={{ fontWeight: 800, color: '#0369a1' }}>🐚 冰封貝殼</div>
                <div style={{ color: '#64748b', marginTop: '2px' }}>4消 / 3連擊<br />冰凍對手 1-2 格</div>
              </div>
              <div style={{ background: 'rgba(255,255,255,0.85)', padding: '7px', borderRadius: '10px' }}>
                <div style={{ fontWeight: 800, color: '#0f766e' }}>🌊 大浪來襲</div>
                <div style={{ color: '#64748b', marginTop: '2px' }}>5消 / 彩虹冰沙<br />頂部生成 2 礁石</div>
              </div>
              <div style={{ background: 'rgba(255,255,255,0.85)', padding: '7px', borderRadius: '10px' }}>
                <div style={{ fontWeight: 800, color: '#c2410c' }}>🦀 螃蟹搗亂</div>
                <div style={{ color: '#64748b', marginTop: '2px' }}>5 連擊爆發<br />遮擋中央 2.5 秒</div>
              </div>
            </div>
            <div style={{ fontSize: '0.72rem', color: '#475569', marginTop: '7px', fontWeight: 600 }}>
              🛡️ 1.5 秒預警期內打出 4 消或 3 連擊可完美「抵銷」來襲攻擊！將對手塞死則直接 KO！
            </div>

            <label
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '7px',
                fontSize: '0.78rem',
                fontWeight: 700,
                color: '#334155',
                marginTop: '10px',
                cursor: 'pointer',
              }}
            >
              <input
                type="checkbox"
                checked={autoBroadcastInvite}
                onChange={e => setAutoBroadcastInvite(e.target.checked)}
                style={{ width: '16px', height: '16px', accentColor: '#e11d48' }}
              />
              📢 建房時自動發送世界大廳約戰（附「一鍵加入」按鈕）
            </label>

            <button
              type="button"
              onClick={() => onCreateRoom(cleanNickname, 'battle', autoBroadcastInvite)}
              style={{
                width: '100%',
                marginTop: '10px',
                padding: '11px 16px',
                border: 'none',
                borderRadius: '12px',
                background: 'linear-gradient(135deg, #e11d48 0%, #f97316 100%)',
                color: '#ffffff',
                fontWeight: 900,
                fontSize: '0.96rem',
                boxShadow: '0 6px 16px rgba(225, 29, 72, 0.3)',
                cursor: 'pointer',
              }}
            >
              ⚔️ 建立 1v1 對決房間
            </button>
          </div>

          {/* 房號直連 */}
          <div style={{ display: 'flex', gap: '8px' }}>
            <input
              type="text"
              placeholder="輸入 6 碼房間 ID 加入踢館..."
              value={joinId}
              maxLength={6}
              onChange={e => setJoinId(e.target.value.toUpperCase())}
              style={{
                flex: 1,
                padding: '10px 12px',
                borderRadius: '11px',
                border: '1.5px solid #cbd5e1',
                fontWeight: 800,
                textAlign: 'center',
                outline: 'none',
                letterSpacing: '1px',
              }}
            />
            <button
              type="button"
              onClick={() => joinId.trim() && onJoinRoom(joinId.trim(), cleanNickname)}
              style={{
                padding: '10px 18px',
                borderRadius: '11px',
                border: 'none',
                background: '#0284c7',
                color: '#ffffff',
                fontWeight: 800,
                cursor: 'pointer',
              }}
            >
              加入
            </button>
          </div>

          {/* 活躍 1v1 房間列表 */}
          <div
            style={{
              textAlign: 'left',
              background: '#f8fafc',
              border: '1px solid #e2e8f0',
              borderRadius: '14px',
              padding: '12px',
            }}
          >
            <div style={{ fontWeight: 800, fontSize: '0.86rem', color: '#0f172a', marginBottom: '8px' }}>
              🏟️ 公開 1v1 對決房間 ({battleRooms.length})
            </div>
            {battleRooms.length === 0 ? (
              <div style={{ fontSize: '0.82rem', color: '#94a3b8', textAlign: 'center', padding: '14px 0' }}>
                目前沒有等待中的 1v1 對決房，自己開房向世界大廳下戰帖吧！
              </div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', maxHeight: '160px', overflowY: 'auto' }}>
                {battleRooms.map(room => {
                  const canJoin = room.status === 'waiting' && room.playerCount < 2;
                  return (
                    <div
                      key={room.roomId}
                      style={{
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                        background: '#ffffff',
                        padding: '9px 12px',
                        borderRadius: '11px',
                        border: '1px solid #e2e8f0',
                      }}
                    >
                      <div>
                        <div style={{ fontWeight: 800, color: '#be123c', fontSize: '0.9rem' }}>
                          ⚔️ {room.hostNickname || room.owner?.split('@')[0] || '房主'} 的對決房 [{room.roomId}]
                        </div>
                        <div style={{ fontSize: '0.74rem', color: '#64748b', marginTop: '2px' }}>
                          人數 {room.playerCount}/2 · {canJoin ? '等待挑戰者' : '激戰進行中'}
                        </div>
                      </div>
                      <button
                        type="button"
                        disabled={!canJoin}
                        onClick={() => onJoinRoom(room.roomId, cleanNickname)}
                        style={{
                          padding: '6px 14px',
                          borderRadius: '9px',
                          border: 'none',
                          background: canJoin ? 'linear-gradient(135deg, #e11d48, #f97316)' : '#cbd5e1',
                          color: '#ffffff',
                          fontWeight: 800,
                          fontSize: '0.82rem',
                          cursor: canJoin ? 'pointer' : 'not-allowed',
                        }}
                      >
                        {canJoin ? '踢館' : '已滿'}
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}

      {/* ================= TAB 3: 休閒無盡模式 ================= */}
      {activeModeTab === 'casual' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '12px', flex: 1, minHeight: 0, overflowY: 'auto' }}>
          <div
            style={{
              background: '#f0fdfa',
              border: '1.5px solid #99f6e4',
              borderRadius: '16px',
              padding: '14px',
              textAlign: 'left',
            }}
          >
            <div style={{ fontWeight: 900, fontSize: '0.94rem', color: '#0f766e' }}>🌴 休閒無盡同樂模式</div>
            <div style={{ fontSize: '0.76rem', color: '#475569', marginTop: '4px', lineHeight: 1.5 }}>
              無時間壓力，可與多名好友即時比拼分數，斷線自動保留進度。
              <br />
              （註：為確保榜單公平性，休閒模式分數不計入每月最高分榜單）
            </div>
            <button
              type="button"
              onClick={() => onCreateRoom(cleanNickname, 'casual', false)}
              style={{
                width: '100%',
                marginTop: '10px',
                padding: '11px',
                border: 'none',
                borderRadius: '12px',
                background: 'linear-gradient(135deg, #0ea5e9 0%, #0284c7 100%)',
                color: '#ffffff',
                fontWeight: 800,
                fontSize: '0.95rem',
                cursor: 'pointer',
              }}
            >
              ➕ 建立休閒無盡房間
            </button>
          </div>

          <div
            style={{
              textAlign: 'left',
              background: '#f8fafc',
              border: '1px solid #e2e8f0',
              borderRadius: '14px',
              padding: '12px',
            }}
          >
            <div style={{ fontWeight: 800, fontSize: '0.86rem', color: '#0f172a', marginBottom: '8px' }}>
              🏠 活躍休閒房間 ({casualRooms.length})
            </div>
            {casualRooms.length === 0 ? (
              <div style={{ fontSize: '0.82rem', color: '#94a3b8', textAlign: 'center', padding: '14px 0' }}>
                目前沒有活躍的休閒房間
              </div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', maxHeight: '180px', overflowY: 'auto' }}>
                {casualRooms.map(room => (
                  <div
                    key={room.roomId}
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      background: '#ffffff',
                      padding: '9px 12px',
                      borderRadius: '11px',
                      border: '1px solid #e2e8f0',
                    }}
                  >
                    <div>
                      <div style={{ fontWeight: 800, color: '#0284c7', fontSize: '0.88rem' }}>
                        房號 {room.roomId} · {room.hostNickname || room.owner?.split('@')[0] || '房主'}
                      </div>
                      <div style={{ fontSize: '0.74rem', color: '#64748b' }}>👥 {room.playerCount} 人在線</div>
                    </div>
                    <button
                      type="button"
                      onClick={() => onJoinRoom(room.roomId, cleanNickname)}
                      style={{
                        padding: '6px 14px',
                        borderRadius: '9px',
                        border: 'none',
                        background: '#10b981',
                        color: '#ffffff',
                        fontWeight: 800,
                        fontSize: '0.82rem',
                        cursor: 'pointer',
                      }}
                    >
                      加入
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
