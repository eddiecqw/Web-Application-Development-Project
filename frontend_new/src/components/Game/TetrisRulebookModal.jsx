// frontend_new/src/components/Game/TetrisRulebookModal.jsx
// Cyber Neon Tetris Interactive Rulebook Modal (Modes, Attack & Offset Table, Mobile Touch/Button & PC Controls)

import React, { useState } from 'react';

const RULE_TABS = [
  { key: 'modes', label: '🎮 模式玩法' },
  { key: 'combat', label: '⚡ 攻防抵銷' },
  { key: 'controls', label: '📱 操作指南' },
];

const ATTACK_ROWS = [
  { name: 'Single（單消 1 行）', lines: '0 行', note: '基礎整地，可延續 Combo 連擊' },
  { name: 'Double（雙消 2 行）', lines: '1 行', note: '基礎攻擊' },
  { name: 'Triple（三消 3 行）', lines: '2 行', note: '中階攻擊' },
  { name: '⚡ TETRIS（四消 4 行）', lines: '4 行', note: '困難消除（啟動 B2B）', highlight: '#06b6d4' },
  { name: '🌀 T-Spin Single / Double / Triple', lines: '2 / 4 / 6 行', note: '旋轉卡入 T 字角位（啟動 B2B）', highlight: '#ec4899' },
  { name: '🔥 Back-to-Back (B2B)', lines: '+1 行', note: '連續達成四消或 T-Spin，中間無普通消行', highlight: '#facc15' },
  { name: '🔗 Combo（連擊加成）', lines: '+1 ~ +3 行', note: '連續第 2 / 3 / 4 / 5+ 手皆有消行' },
  { name: '🌟 Perfect Clear（全清）', lines: '+10 行', note: '消行後畫面完全清空，毀滅級火力', highlight: '#fde047' },
];

export default function TetrisRulebookModal({ open, onClose, onOpenSettings }) {
  const [tab, setTab] = useState('modes');

  if (!open) return null;

  return (
    <div
      onClick={onClose}
      onContextMenu={e => e.preventDefault()}
      style={{
        position: 'fixed',
        inset: 0,
        background: 'rgba(9, 13, 22, 0.82)',
        backdropFilter: 'blur(10px)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        zIndex: 1250,
        padding: '14px',
        boxSizing: 'border-box',
      }}
    >
      <div
        onClick={e => e.stopPropagation()}
        style={{
          width: '100%',
          maxWidth: '500px',
          maxHeight: '86dvh',
          background: 'linear-gradient(155deg, #0f172a 0%, #090d16 100%)',
          border: '1.5px solid rgba(6, 182, 212, 0.55)',
          borderRadius: '22px',
          padding: '18px 18px 16px',
          color: '#f1f5f9',
          boxShadow: '0 22px 55px rgba(0, 0, 0, 0.78)',
          display: 'flex',
          flexDirection: 'column',
          gap: '12px',
          boxSizing: 'border-box',
        }}
      >
        {/* Header */}
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexShrink: 0 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <span style={{ fontSize: '1.25rem' }}>📖</span>
            <div>
              <h3 style={{ margin: 0, fontSize: '1.05rem', fontWeight: 900, color: '#67e8f9' }}>
                賽博霓虹方塊 · 玩法規則書
              </h3>
              <div style={{ fontSize: '0.7rem', color: '#94a3b8' }}>
                現代 Guideline 標準 · 同種子公平發牌 · 垃圾行攻防
              </div>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            style={{
              background: 'rgba(30, 41, 59, 0.85)',
              border: '1px solid rgba(148, 163, 184, 0.3)',
              color: '#cbd5e1',
              width: '30px',
              height: '30px',
              borderRadius: '9px',
              fontSize: '0.95rem',
              cursor: 'pointer',
            }}
          >
            ✕
          </button>
        </div>

        {/* Sub-Tabs */}
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(3, 1fr)',
            gap: '6px',
            background: 'rgba(15, 23, 42, 0.9)',
            padding: '4px',
            borderRadius: '13px',
            border: '1px solid rgba(148, 163, 184, 0.2)',
            flexShrink: 0,
          }}
        >
          {RULE_TABS.map(t => {
            const active = tab === t.key;
            return (
              <button
                key={t.key}
                type="button"
                onClick={() => setTab(t.key)}
                style={{
                  padding: '8px 6px',
                  borderRadius: '9px',
                  border: active ? '1px solid #06b6d4' : '1px solid transparent',
                  background: active
                    ? 'linear-gradient(135deg, rgba(6, 182, 212, 0.28), rgba(37, 99, 235, 0.35))'
                    : 'transparent',
                  color: active ? '#67e8f9' : '#94a3b8',
                  fontWeight: 800,
                  fontSize: '0.78rem',
                  cursor: 'pointer',
                }}
              >
                {t.label}
              </button>
            );
          })}
        </div>

        {/* Scrollable Content */}
        <div
          style={{
            overflowY: 'auto',
            paddingRight: '4px',
            display: 'flex',
            flexDirection: 'column',
            gap: '10px',
            fontSize: '0.8rem',
            lineHeight: 1.55,
          }}
        >
          {tab === 'modes' && (
            <>
              <div
                style={{
                  background: 'rgba(15, 23, 42, 0.78)',
                  border: '1px solid rgba(6, 182, 212, 0.35)',
                  borderRadius: '14px',
                  padding: '12px',
                }}
              >
                <div style={{ fontWeight: 900, color: '#67e8f9', marginBottom: '4px', fontSize: '0.88rem' }}>
                  ⚔️ 1v1 宿命對決（BO1 / BO3 擂台制）
                </div>
                <div style={{ color: '#cbd5e1' }}>
                  雙方開局獲得 <strong style={{ color: '#fde047' }}>100% 相同的 7-Bag 方塊序列</strong>，杜絕運氣差距。透過消行向對手發送垃圾行，先迫使對手方塊堆疊超出頂部（Top Out）即可拿下該小局。
                </div>
                <div style={{ color: '#94a3b8', fontSize: '0.75rem', marginTop: '6px' }}>
                  🥊 <strong>勝者留台輪替</strong>：第 3 人起進房自動入座觀戰席，可點擊「🙋 排隊上台」，整場結束後勝者留台，排隊首位自動遞補挑戰！
                </div>
              </div>

              <div
                style={{
                  background: 'rgba(15, 23, 42, 0.78)',
                  border: '1px solid rgba(236, 72, 153, 0.35)',
                  borderRadius: '14px',
                  padding: '12px',
                }}
              >
                <div style={{ fontWeight: 900, color: '#f472b6', marginBottom: '4px', fontSize: '0.88rem' }}>
                  🔥 2～4 人派對大亂鬥（FFA 生存吃雞）
                </div>
                <div style={{ color: '#cbd5e1' }}>
                  最多 4 人同場混戰，存活到最後 1 人即獲勝！可隨時切換 4 種自動鎖定策略（<strong>隨機 / 領先者 / 瀕危 / 反擊</strong>），或<strong>直接點擊任一對手的迷你盤面</strong>手動鎖定準星（🎯）。
                </div>
                <div style={{ color: '#94a3b8', fontSize: '0.75rem', marginTop: '6px' }}>
                  💀 <strong>KO 擊殺徽章</strong>：親手送出垃圾行擊敗對手可獲得 KO 徽章，每枚徽章讓後續每次攻擊額外 <strong style={{ color: '#fde047' }}>+1 行</strong>（最高 +2 行）。
                </div>
              </div>

              <div
                style={{
                  background: 'rgba(15, 23, 42, 0.78)',
                  border: '1px solid rgba(250, 204, 21, 0.35)',
                  borderRadius: '14px',
                  padding: '12px',
                }}
              >
                <div style={{ fontWeight: 900, color: '#fde047', marginBottom: '4px', fontSize: '0.88rem' }}>
                  ⏱️ 單人 40L 極速衝刺 & 每月排行榜
                </div>
                <div style={{ color: '#cbd5e1' }}>
                  以最短時間消除滿 <strong>40 行</strong>方塊！正式會員最佳紀錄自動寫入當月排行榜（每月 1 日換季並封存上月前三名名人堂），刷新本月第 1 名將觸發世界大廳榮譽廣播。
                </div>
              </div>
            </>
          )}

          {tab === 'combat' && (
            <>
              <div
                style={{
                  background: 'rgba(15, 23, 42, 0.82)',
                  border: '1px solid rgba(6, 182, 212, 0.32)',
                  borderRadius: '14px',
                  padding: '11px 12px',
                }}
              >
                <div style={{ fontWeight: 900, color: '#67e8f9', marginBottom: '4px', fontSize: '0.86rem' }}>
                  🛡️ 1.5 秒垃圾行警戒槽 & 消行抵銷（Offset）
                </div>
                <div style={{ color: '#cbd5e1', fontSize: '0.77rem' }}>
                  對手送來的垃圾行<strong>不會瞬間頂起</strong>，會先進入盤面左側警戒條倒數 <strong>1.5 秒</strong>（黃色預警 → 最後 0.5 秒紅光閃爍）：
                  <ul style={{ margin: '5px 0 0', paddingLeft: '18px', color: '#e2e8f0' }}>
                    <li>期間內只要消行產生攻擊，會<strong>優先抵銷警戒槽內的垃圾行</strong>，剩餘火力才會反擊對手！</li>
                    <li>只有當方塊落地<strong>且未消行</strong>時，已滿 1.5 秒的垃圾行才會從底部頂起（單手最多頂起 8 行防暴斃）。</li>
                    <li>頂起的垃圾行帶有 75% 整齊孔洞，留好長條（`I`）即可一發四消反打！</li>
                  </ul>
                </div>
              </div>

              {/* Attack Table */}
              <div
                style={{
                  background: 'rgba(15, 23, 42, 0.82)',
                  border: '1px solid rgba(148, 163, 184, 0.22)',
                  borderRadius: '14px',
                  padding: '10px 12px',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '6px',
                }}
              >
                <div style={{ fontWeight: 900, color: '#f8fafc', fontSize: '0.84rem' }}>
                  💥 消除火力對照表
                </div>
                {ATTACK_ROWS.map(row => (
                  <div
                    key={row.name}
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      gap: '8px',
                      padding: '5px 8px',
                      borderRadius: '8px',
                      background: 'rgba(30, 41, 59, 0.55)',
                      fontSize: '0.75rem',
                    }}
                  >
                    <div>
                      <div style={{ fontWeight: 800, color: row.highlight || '#e2e8f0' }}>{row.name}</div>
                      <div style={{ fontSize: '0.68rem', color: '#94a3b8' }}>{row.note}</div>
                    </div>
                    <span
                      style={{
                        fontWeight: 900,
                        color: row.highlight || '#67e8f9',
                        whiteSpace: 'nowrap',
                        fontSize: '0.8rem',
                      }}
                    >
                      {row.lines}
                    </span>
                  </div>
                ))}
              </div>

              <div
                style={{
                  background: 'rgba(127, 29, 29, 0.32)',
                  border: '1px solid rgba(239, 68, 68, 0.45)',
                  borderRadius: '12px',
                  padding: '9px 12px',
                  fontSize: '0.75rem',
                  color: '#fecaca',
                }}
              >
                <strong>🚨 絕殺加壓（Margin Time）：</strong>
                1v1 對戰滿 <strong>120 秒</strong>後所有攻擊強制 <strong>+2 行</strong>；大亂鬥滿 <strong>150 秒</strong>後每 20 秒底部升起 1 行不可消除的實心基岩！
              </div>
            </>
          )}

          {tab === 'controls' && (
            <>
              <div
                style={{
                  background: 'rgba(15, 23, 42, 0.82)',
                  border: '1px solid rgba(236, 72, 153, 0.4)',
                  borderRadius: '14px',
                  padding: '12px',
                }}
              >
                <div style={{ fontWeight: 900, color: '#f472b6', marginBottom: '6px', fontSize: '0.86rem' }}>
                  👆 手機「觸控手勢模式」（單指不擋螢幕）
                </div>
                <div style={{ color: '#cbd5e1', fontSize: '0.76rem', display: 'flex', flexDirection: 'column', gap: '4px' }}>
                  <div>• <strong>↔️ 左右滑動</strong>：水平移動方塊（可在棋盤下方單指觸控區滑動，完全不擋視線）</div>
                  <div>• <strong>👆 輕點一下</strong>：順時針旋轉方塊（`↻`）</div>
                  <div>• <strong>⬇️ 向下慢滑</strong>：逐格加速軟降（可精準停在底部滑入縫隙）</div>
                  <div>• <strong>⏬ 快速下甩</strong>：瞬間硬降鎖定（內建垂直防歪格鎖定，下甩不怕偏一格）</div>
                  <div>• <strong>🔄 暫存 / ↺ 逆轉</strong>：點擊左上角 `HOLD` 方塊框或下方邊角獨立迷你「`🔄 暫存` / `↺ 逆轉`」輔助鍵</div>
                </div>
              </div>

              <div
                style={{
                  background: 'rgba(15, 23, 42, 0.82)',
                  border: '1px solid rgba(6, 182, 212, 0.4)',
                  borderRadius: '14px',
                  padding: '12px',
                }}
              >
                <div style={{ fontWeight: 900, color: '#67e8f9', marginBottom: '6px', fontSize: '0.86rem' }}>
                  🕹️ 手機「虛擬按鍵模式」（精簡單手鍵位）
                </div>
                <div style={{ color: '#cbd5e1', fontSize: '0.76rem' }}>
                  採用緊湊雙排單手佈局，按鍵與觸控手勢<strong>互斥不並存</strong>以杜絕誤觸。長按 `⬅️ / ➡️` 支援 DAS/ARR 自動連發，並可在「⚙️ 設定」切換<strong>左手 / 置中 / 右手</strong>單指停靠位置與調整<strong>觸控靈敏度</strong>。
                </div>
              </div>

              <div
                style={{
                  background: 'rgba(15, 23, 42, 0.82)',
                  border: '1px solid rgba(148, 163, 184, 0.25)',
                  borderRadius: '14px',
                  padding: '12px',
                }}
              >
                <div style={{ fontWeight: 900, color: '#fde047', marginBottom: '6px', fontSize: '0.86rem' }}>
                  ⌨️ 電腦鍵盤操作 & 核心技巧
                </div>
                <div style={{ color: '#cbd5e1', fontSize: '0.76rem' }}>
                  `← / →` 移動 · `↓` 軟降 · `Space` 硬降 · `↑ / X` 順轉 · `Z / Ctrl` 逆轉 · `C / Shift` 暫存 (Hold) · `1 ~ 4` 切換亂鬥鎖定策略 · `R` 單人重開。
                </div>
                <div style={{ color: '#94a3b8', fontSize: '0.73rem', marginTop: '6px' }}>
                  💡 <strong>HOLD 暫存規則</strong>：每顆方塊落地前可將當前手牌與 HOLD 槽交換 1 次，善用暫存保留長條 `I` 或 `T` 方塊是反打與解危的關鍵！
                </div>
              </div>
            </>
          )}
        </div>

        {/* Footer Buttons */}
        <div style={{ display: 'flex', gap: '8px', flexShrink: 0, paddingTop: '2px' }}>
          {onOpenSettings && (
            <button
              type="button"
              onClick={() => {
                onClose();
                onOpenSettings();
              }}
              style={{
                flex: 1,
                padding: '10px',
                borderRadius: '12px',
                border: '1px solid rgba(6, 182, 212, 0.45)',
                background: 'rgba(15, 23, 42, 0.9)',
                color: '#67e8f9',
                fontWeight: 800,
                fontSize: '0.82rem',
                cursor: 'pointer',
              }}
            >
              ⚙️ 前往操作與靈敏度設定
            </button>
          )}
          <button
            type="button"
            onClick={onClose}
            style={{
              flex: 1,
              padding: '10px',
              borderRadius: '12px',
              border: 'none',
              background: 'linear-gradient(135deg, #06b6d4 0%, #2563eb 100%)',
              color: '#fff',
              fontWeight: 900,
              fontSize: '0.84rem',
              cursor: 'pointer',
            }}
          >
            了解，開始方塊對決！
          </button>
        </div>
      </div>
    </div>
  );
}
