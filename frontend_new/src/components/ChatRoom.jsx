import React, { useEffect, useLayoutEffect, useState, useRef, useCallback } from 'react';
import useWebSocket from 'react-use-websocket';
import { useNavigate } from 'react-router-dom';

// 管理員/內測人員名單
const ADMIN_USERS = [
  'eddiecqw@gmail.com',
  'admin@test.com',
  'mhj2058608753@gmail.com',
];

// 特權動畫：會員專屬關鍵字特效字典
const SPECIAL_EFFECTS = {
  生日快樂: { type: 'fall', emoji: '🎂', count: 20, duration: 4000, label: '🎂 生日快樂' },
  新年快樂: { type: 'fall', emoji: '🧨', count: 30, duration: 4000, label: '🧨 新年快樂' },
  恭喜: { type: 'fall', emoji: '🎉', count: 25, duration: 3500, label: '🎉 恭喜' },
  消消樂: { type: 'fall', emoji: '🍉', count: 15, duration: 3500, label: '🍉 消消樂' },
  乾杯: { type: 'fall', emoji: '🍻', count: 15, duration: 3000, label: '🍻 乾杯' },
  天降神龍: {
    type: 'fall',
    emoji: '🐉',
    count: 20,
    duration: 5000,
    label: '🐉 天降神龍',
    allowedUsers: ['eddiecqw@gmail.com', '1155192043@link.cuhk.edu.hk'],
  },
  專屬鈔能力: {
    type: 'fall',
    emoji: '💵',
    count: 30,
    duration: 4000,
    label: '💵 專屬鈔能力',
    allowedUsers: ['mhj2058608753@gmail.com'],
  },
  大小姐駕到: [
    {
      type: 'banner',
      text: '✨ 恭迎 大小姐駕到 ✨',
      subText: '通通閃開！',
      duration: 4000,
      allowedUsers: ['mhj2058608753@gmail.com'],
    },
    {
      type: 'fall',
      emoji: '🌸',
      count: 40,
      duration: 4500,
      allowedUsers: ['mhj2058608753@gmail.com'],
    },
  ],
  皇上駕到: [
    {
      type: 'banner',
      text: '👑 皇上駕到，眾卿平身 👑',
      subText: '萬歲萬歲萬萬歲',
      duration: 4000,
      allowedUsers: ['eddiecqw@gmail.com'],
    },
    {
      type: 'fall',
      emoji: '🐉',
      count: 40,
      duration: 4500,
      allowedUsers: ['eddiecqw@gmail.com'],
    },
  ],
  無敵鐵金剛: [
    {
      type: 'banner',
      text: '⚠️無敵鐵金剛霸氣登場⚠️',
      subText: '👑🦍🦍💨',
      duration: 4000,
      allowedUsers: ['karsonli0324@gmail.com'],
    },
    {
      type: 'fall',
      emoji: '🍌',
      count: 40,
      duration: 4500,
      allowedUsers: ['karsonli0324@gmail.com'],
    },
  ],
};

const QUICK_EMOJIS = ['😂', '🥳', '👍', '❤️', '🔥', '🍻', '🎉', '😭', '🤔', '🙌', '✨', '🍉', '😎', '🥰', '🙏', '💯'];

const GAME_CATALOG = [
  {
    path: '/blackjack',
    icon: '🎰',
    title: '21點 Blackjack',
    desc: '運氣與策略對決，支援系統或輪流坐莊',
    bg: 'linear-gradient(135deg, #1e293b 0%, #0f172a 100%)',
    border: '#334155',
    accent: '#93c5fd',
  },
  {
    path: '/niuniu',
    icon: '🃏',
    title: '撲克鬥牛 NiuNiu',
    desc: '極速湊牛比大小，挑戰心算與牌運',
    bg: 'linear-gradient(135deg, #14532d 0%, #052e16 100%)',
    border: '#166534',
    accent: '#a7f3d0',
  },
  {
    path: '/loveletter',
    icon: '💌',
    title: '宮廷情書 Love Letter',
    desc: '推演與心機博弈，將情書送達公主手中',
    bg: 'linear-gradient(135deg, #7f1d1d 0%, #450a0a 100%)',
    border: '#991b1b',
    accent: '#fcd34d',
  },
  {
    path: '/draw-guess',
    icon: '🎨',
    title: '你畫我猜 Draw & Guess',
    desc: '多元分類題庫，考驗靈魂畫手與默契',
    bg: 'linear-gradient(135deg, #6b21a8 0%, #3b0764 100%)',
    border: '#7e22ce',
    accent: '#e9d5ff',
  },
  {
    path: '/match3',
    icon: '🍉',
    title: '夏日消消樂 Match-3',
    desc: '日夜海灘動態背景，連線消除衝擊高分',
    bg: 'linear-gradient(135deg, #065f46 0%, #022c22 100%)',
    border: '#047857',
    accent: '#6ee7b7',
  },
  {
    path: '/tetris',
    icon: '🧱',
    title: '霓虹方塊 Tetris VS',
    desc: '1v1 擂台對決・4人亂鬥・40行極速月榜',
    bg: 'linear-gradient(135deg, #0f172a 0%, #164e63 100%)',
    border: '#06b6d4',
    accent: '#67e8f9',
  },
];

const AVATAR_GRADIENTS = [
  'linear-gradient(135deg, #4f46e5 0%, #7c3aed 100%)',
  'linear-gradient(135deg, #0ea5e9 0%, #2563eb 100%)',
  'linear-gradient(135deg, #10b981 0%, #059669 100%)',
  'linear-gradient(135deg, #f59e0b 0%, #ea580c 100%)',
  'linear-gradient(135deg, #ec4899 0%, #e11d48 100%)',
  'linear-gradient(135deg, #8b5cf6 0%, #d946ef 100%)',
];

function getAvatarGradient(sender = '') {
  if (ADMIN_USERS.includes(sender)) {
    return 'linear-gradient(135deg, #7e22ce 0%, #db2777 100%)';
  }
  if (/^guest_/i.test(sender)) {
    return 'linear-gradient(135deg, #64748b 0%, #475569 100%)';
  }
  let hash = 0;
  for (let i = 0; i < sender.length; i++) {
    hash = sender.charCodeAt(i) + ((hash << 5) - hash);
  }
  return AVATAR_GRADIENTS[Math.abs(hash) % AVATAR_GRADIENTS.length];
}

function getAvatarLabel(sender = '') {
  if (/^guest_/i.test(sender)) return '👻';
  const clean = sender.split('@')[0] || '?';
  return clean.slice(0, 1).toUpperCase();
}

const formatMessageDate = dateString => {
  if (!dateString) return '';
  const date = new Date(dateString);
  const today = new Date();

  const todayStart = new Date(today.getFullYear(), today.getMonth(), today.getDate());
  const dateStart = new Date(date.getFullYear(), date.getMonth(), date.getDate());

  const diffTime = todayStart - dateStart;
  const diffDays = Math.floor(diffTime / (1000 * 60 * 60 * 24));

  if (diffDays === 0) return '今天';
  if (diffDays === 1) return '昨天';
  if (diffDays >= 2 && diffDays < 7) {
    const days = ['星期日', '星期一', '星期二', '星期三', '星期四', '星期五', '星期六'];
    return days[date.getDay()];
  }
  return `${date.getFullYear()}年${date.getMonth() + 1}月${date.getDate()}日`;
};

const formatMessageTime = dateString => {
  if (!dateString) return '';
  return new Date(dateString).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
};

export function Home({ username, onLogout }) {
  const WS_URL = import.meta.env.VITE_WS_URL || 'ws://localhost:53840/ws';
  const navigate = useNavigate();

  const { sendJsonMessage, lastJsonMessage, getWebSocket, readyState } = useWebSocket(WS_URL, {
    share: true,
    queryParams: { username },
  });

  const [messages, setMessages] = useState([]);
  const [message, setMessage] = useState('');
  const [onlineCount, setOnlineCount] = useState(1);
  const [mapCount, setMapCount] = useState(0);
  const [inGameCount, setInGameCount] = useState(0);
  const isGuestUser = /^guest_/i.test(username);

  const [showGuestModal, setShowGuestPopup] = useState(false);
  const [hasPromptedGuest, setHasPromptedGuest] = useState(false);
  const [showGameCenter, setShowGameCenter] = useState(false);
  const [showEmojiPopover, setShowEmojiPopover] = useState(false);
  const [lightboxImage, setLightboxImage] = useState(null);

  const [fallingEmojis, setFallingEmojis] = useState([]);
  const [activeBanner, setActiveBanner] = useState(null);
  const [match3Champions, setMatch3Champions] = useState({ currentKing: null, hallOfFameTop3: [] });
  const match3ChampionsRef = useRef(match3Champions);

  useEffect(() => {
    match3ChampionsRef.current = match3Champions;
  }, [match3Champions]);

  useEffect(() => {
    const apiUrl = import.meta.env.VITE_API_URL || 'http://localhost:53840';
    fetch(`${apiUrl}/api/match3/champions`)
      .then(res => res.json())
      .then(data => {
        if (data?.success) {
          setMatch3Champions({
            currentKing: data.currentKing || null,
            hallOfFameTop3: Array.isArray(data.hallOfFameTop3) ? data.hallOfFameTop3 : [],
          });
        }
      })
      .catch(() => {
        // Ignore transient network errors on initial badge fetch
      });
  }, []);

  const [activeTab, setActiveTab] = useState('world');
  const activeTabRef = useRef(activeTab);
  useEffect(() => {
    activeTabRef.current = activeTab;
  }, [activeTab]);

  const [hasMore, setHasMore] = useState(true);
  const [isLoadingHistory, setIsLoadingHistory] = useState(false);
  const [replyingTo, setReplyingTo] = useState(null);

  const [unreadCount, setUnreadCount] = useState(0);
  const [unreadSystemCount, setUnreadSystemCount] = useState(0);
  const [toastMsg, setToastMsg] = useState(null);

  const chatBoxRef = useRef(null);
  const inputRef = useRef(null);
  const fileInputRef = useRef(null);
  const popoverRef = useRef(null);
  const isAtBottomRef = useRef(true);
  const isLoadingMoreRef = useRef(false);
  const scrollDistanceToBottomRef = useRef(0);
  const forceScrollRef = useRef(false);
  const seenMessageIdsRef = useRef(new Set());

  const triggerEffect = useCallback(effectData => {
    if (effectData.type === 'fall') {
      const pool = Array.isArray(effectData.emojis) && effectData.emojis.length > 0 ? effectData.emojis : [effectData.emoji];
      const newEmojis = Array.from({ length: effectData.count }).map((_, i) => ({
        id: `${Date.now()}-${i}-${Math.random()}`,
        emoji: pool[Math.floor(Math.random() * pool.length)],
        left: Math.random() * 96 + 2,
        animationDuration: 2.2 + Math.random() * 2,
        delay: Math.random() * 1.4,
        size: 1.5 + Math.random() * 1.4,
      }));
      const idsToRemove = new Set(newEmojis.map(n => n.id));
      setFallingEmojis(prev => [...prev, ...newEmojis]);
      setTimeout(() => {
        setFallingEmojis(prev => prev.filter(e => !idsToRemove.has(e.id)));
      }, effectData.duration + 2000);
    } else if (effectData.type === 'banner') {
      setActiveBanner(effectData);
      setTimeout(() => {
        setActiveBanner(null);
      }, effectData.duration);
    }
  }, []);

  const handleLogout = () => {
    const ws = getWebSocket();
    if (ws) ws.close(1000, 'User logout');
    localStorage.removeItem('user');
    if (typeof onLogout === 'function') onLogout();
    navigate('/login', { replace: true });
  };

  const scrollToBottom = useCallback((behavior = 'smooth') => {
    if (chatBoxRef.current) {
      chatBoxRef.current.scrollTo({ top: chatBoxRef.current.scrollHeight, behavior });
      setUnreadCount(0);
      isAtBottomRef.current = true;
    }
  }, []);

  const loadMoreMessages = useCallback(() => {
    if (isGuestUser) {
      setShowGuestPopup(true);
      return;
    }
    if (isLoadingHistory || !hasMore) return;

    setIsLoadingHistory(true);
    isLoadingMoreRef.current = true;
    if (chatBoxRef.current) {
      scrollDistanceToBottomRef.current = chatBoxRef.current.scrollHeight - chatBoxRef.current.scrollTop;
    }

    const dbMessageCount = messages.filter(
      m => m.type !== 'system' && !/^guest_/i.test(m.sender) && !m.isGuest && m.channel !== 'room'
    ).length;
    sendJsonMessage({ type: 'LOAD_MORE_MESSAGES', data: { skip: dbMessageCount, limit: 50 } });
  }, [isGuestUser, isLoadingHistory, hasMore, messages, sendJsonMessage]);

  const handleScroll = () => {
    if (!chatBoxRef.current) return;
    const { scrollTop, scrollHeight, clientHeight } = chatBoxRef.current;
    const isAtBottom = scrollHeight - scrollTop - clientHeight < 90;
    isAtBottomRef.current = isAtBottom;
    if (isAtBottom && unreadCount > 0) setUnreadCount(0);

    // 捲動至頂端自動載入歷史訊息（僅正式會員）
    if (!isGuestUser && activeTab === 'world' && scrollTop <= 4 && hasMore && !isLoadingHistory && messages.length >= 20) {
      loadMoreMessages();
    }
  };

  // 點擊外部或按 Escape 關閉彈窗
  useEffect(() => {
    const handleClickOutside = e => {
      if (popoverRef.current && !popoverRef.current.contains(e.target)) {
        setShowEmojiPopover(false);
      }
    };
    const handleKeyDownGlobal = e => {
      if (e.key === 'Escape') {
        if (lightboxImage) setLightboxImage(null);
        else if (showEmojiPopover) setShowEmojiPopover(false);
        else if (showGameCenter) setShowGameCenter(false);
        else if (showGuestModal) setShowGuestPopup(false);
        else if (replyingTo) setReplyingTo(null);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    window.addEventListener('keydown', handleKeyDownGlobal);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      window.removeEventListener('keydown', handleKeyDownGlobal);
    };
  }, [lightboxImage, showEmojiPopover, showGameCenter, showGuestModal, replyingTo]);

  useEffect(() => {
    if (toastMsg) {
      const timer = setTimeout(() => setToastMsg(null), 3800);
      return () => clearTimeout(timer);
    }
  }, [toastMsg]);

  useEffect(() => {
    if (!lastJsonMessage) return;

    if (lastJsonMessage.type === 'INITIAL_HISTORY') {
      if (isGuestUser) {
        seenMessageIdsRef.current.clear();
        setMessages([]);
        return;
      }

      const historyMsgs = Array.isArray(lastJsonMessage.data) ? lastJsonMessage.data : [];
      seenMessageIdsRef.current = new Set(
        historyMsgs.map((m, idx) => m.id || m._id || `init-${idx}`)
      );
      if (historyMsgs.length < 20) {
        setHasMore(false);
      } else {
        setHasMore(true);
      }
      setMessages(
        historyMsgs.map((m, idx) => ({
          ...m,
          id: m.id || (m._id ? String(m._id) : `init-${idx}`),
        }))
      );
      forceScrollRef.current = true;
    } else if (lastJsonMessage.type === 'MORE_HISTORY') {
      setIsLoadingHistory(false);
      const historyMsgs = Array.isArray(lastJsonMessage.data) ? lastJsonMessage.data : [];
      if (historyMsgs.length > 0) {
        const normalized = historyMsgs.map((m, idx) => ({
          ...m,
          id: m.id || (m._id ? String(m._id) : `hist-${Date.now()}-${idx}`),
        }));
        const uniqueOlder = normalized.filter(m => !seenMessageIdsRef.current.has(m.id));
        uniqueOlder.forEach(m => seenMessageIdsRef.current.add(m.id));

        if (uniqueOlder.length > 0) {
          setMessages(prev => [...uniqueOlder, ...prev]);
        } else {
          isLoadingMoreRef.current = false;
        }
        if (historyMsgs.length < 50) setHasMore(false);
      } else {
        setHasMore(false);
        isLoadingMoreRef.current = false;
      }
    } else if (Array.isArray(lastJsonMessage)) {
      const statusMsg = lastJsonMessage.find(msg => msg?.type === 'SYSTEM_STATUS');
      if (statusMsg) {
        setOnlineCount(statusMsg.data.online);
        setMapCount(statusMsg.data.map);
        setInGameCount(statusMsg.data.inGame || 0);
      }

      const championsMsg = lastJsonMessage.find(msg => msg?.type === 'MATCH3_CHAMPIONS_UPDATE');
      if (championsMsg?.data) {
        setMatch3Champions({
          currentKing: championsMsg.data.currentKing || null,
          hallOfFameTop3: Array.isArray(championsMsg.data.hallOfFameTop3) ? championsMsg.data.hallOfFameTop3 : [],
        });
      }

      const validMessages = lastJsonMessage.filter(
        msg => msg?.type === 'text' || msg?.type === 'file' || msg?.type === 'system'
      );

      if (validMessages.length > 0) {
        // 在 updater 外進行嚴格 ID 去重，徹底避免 StrictMode 重複觸發計數與動畫
        const newUniqueMsgs = [];
        validMessages.forEach((rawMsg, i) => {
          const msgId = rawMsg.id || (rawMsg._id ? String(rawMsg._id) : `live-${Date.now()}-${i}-${Math.random()}`);
          if (!seenMessageIdsRef.current.has(msgId)) {
            seenMessageIdsRef.current.add(msgId);
            newUniqueMsgs.push({ ...rawMsg, id: msgId });
          }
        });

        if (newUniqueMsgs.length === 0) return;

        const sysMsgs = newUniqueMsgs.filter(m => m.type === 'system');
        if (sysMsgs.length > 0) {
          setToastMsg(sysMsgs[sysMsgs.length - 1].content);
          if (activeTabRef.current !== 'system') {
            setUnreadSystemCount(c => c + sysMsgs.length);
          }
        }

        // 掃描新訊息觸發關鍵字特效（含消消樂月冠／名人堂升級版特效）
        newUniqueMsgs.forEach(msg => {
          if (msg.type === 'text' && typeof msg.content === 'string') {
            const isMsgGuest = /^guest_/i.test(msg.sender) || msg.isGuest;
            if (!isMsgGuest) {
              const champs = match3ChampionsRef.current;
              const isSenderChamp =
                champs.currentKing?.username === msg.sender ||
                champs.hallOfFameTop3?.some(h => h.username === msg.sender);

              if (isSenderChamp && msg.content.includes('消消樂')) {
                const senderTitle =
                  champs.currentKing?.username === msg.sender
                    ? '🍉👑 本月夏日瓜王 駕臨 👑🍉'
                    : '🏆🍉 消消樂名人堂傳奇 駕臨 🍉🏆';
                triggerEffect({
                  type: 'banner',
                  text: senderTitle,
                  subText: `${msg.sender.split('@')[0]} 召喚夏日水果彩虹雨！`,
                  bg: 'linear-gradient(90deg, transparent, rgba(5, 150, 105, 0.9), rgba(245, 158, 11, 0.9), transparent)',
                  duration: 4000,
                });
                triggerEffect({
                  type: 'fall',
                  emojis: ['🍉', '🍍', '🌈', '👑', '✨', '🍹'],
                  count: 45,
                  duration: 4500,
                });
                return;
              }

              for (const [keyword, effectPayload] of Object.entries(SPECIAL_EFFECTS)) {
                if (msg.content.includes(keyword)) {
                  const effectsToRun = Array.isArray(effectPayload) ? effectPayload : [effectPayload];
                  effectsToRun.forEach(effectData => {
                    if (effectData.allowedUsers && !effectData.allowedUsers.includes(msg.sender)) {
                      return;
                    }
                    triggerEffect(effectData);
                  });
                  break;
                }
              }
            }
          }
        });

        // 處理滾動與未讀訊息數
        const hasMyMessage = newUniqueMsgs.some(m => m.sender === username);
        if (isAtBottomRef.current || hasMyMessage) {
          forceScrollRef.current = true;
        } else {
          const visibleMsgs = newUniqueMsgs.filter(
            m =>
              (activeTabRef.current === 'world' && m.type !== 'system') ||
              (activeTabRef.current === 'system' && m.type === 'system')
          );
          if (visibleMsgs.length > 0) {
            setUnreadCount(c => c + visibleMsgs.length);
          }
        }

        setMessages(prev => [...prev, ...newUniqueMsgs]);
      }
    }
  }, [lastJsonMessage, username, isGuestUser, triggerEffect]);

  useEffect(() => {
    if (forceScrollRef.current) {
      requestAnimationFrame(() => scrollToBottom('smooth'));
      forceScrollRef.current = false;
    }
  }, [messages, activeTab, scrollToBottom]);

  useLayoutEffect(() => {
    if (isLoadingMoreRef.current && chatBoxRef.current) {
      chatBoxRef.current.scrollTop = chatBoxRef.current.scrollHeight - scrollDistanceToBottomRef.current;
      isLoadingMoreRef.current = false;
    }
  }, [messages]);

  const sendMessage = () => {
    const trimmed = message.trim();
    if (!trimmed) return;

    if (isGuestUser && !hasPromptedGuest) {
      setShowGuestPopup(true);
      setHasPromptedGuest(true);
    }

    sendJsonMessage({
      type: 'CHAT_MESSAGE',
      data: {
        content: trimmed,
        type: 'text',
        replyTo: replyingTo
          ? {
              sender: replyingTo.sender,
              content: replyingTo.type === 'text' ? replyingTo.content : '[圖片/媒體檔案]',
            }
          : null,
      },
    });
    setMessage('');
    setReplyingTo(null);
    setShowEmojiPopover(false);
    forceScrollRef.current = true;
  };

  const handleInputKeyDown = e => {
    if (e.key === 'Enter' && !e.shiftKey) {
      // 防止中文注音/拼音選字按下 Enter 時誤送出
      if (e.nativeEvent.isComposing || e.keyCode === 229) return;
      e.preventDefault();
      sendMessage();
    }
  };

  const sendFile = event => {
    const file = event.target.files?.[0];
    if (!file) return;
    if (file.size > 5 * 1024 * 1024) {
      alert('檔案過大！請上傳小於 5MB 的圖片或檔案。');
      event.target.value = '';
      return;
    }

    if (isGuestUser && !hasPromptedGuest) {
      setShowGuestPopup(true);
      setHasPromptedGuest(true);
    }

    const reader = new FileReader();
    reader.onload = () => {
      sendJsonMessage({
        type: 'CHAT_MESSAGE',
        data: {
          type: 'file',
          content: reader.result,
          filename: file.name,
          mimeType: file.type,
          replyTo: replyingTo
            ? {
                sender: replyingTo.sender,
                content: replyingTo.type === 'text' ? replyingTo.content : '[圖片/媒體檔案]',
              }
            : null,
        },
      });
      setReplyingTo(null);
      forceScrollRef.current = true;
    };
    reader.readAsDataURL(file);
    // 重置 input value，允許連續傳送同一張圖片
    event.target.value = '';
  };

  const insertAtInput = textToInsert => {
    setMessage(prev => `${prev}${textToInsert}`);
    inputRef.current?.focus();
  };

  const renderMatch3ChampionBadge = senderName => {
    if (!senderName || senderName === 'System' || /^guest_/i.test(senderName)) return null;
    const isCurrentKing = match3Champions.currentKing?.username === senderName;
    const hofEntry = match3Champions.hallOfFameTop3?.find(h => h.username === senderName);

    if (isCurrentKing || hofEntry?.rank === 1) {
      return (
        <span
          title={isCurrentKing ? '本月夏日消消樂排行榜第 1 名' : '上月夏日消消樂名人堂冠軍'}
          style={{
            background: 'linear-gradient(135deg, #10b981 0%, #f59e0b 100%)',
            color: '#ffffff',
            padding: '1px 7px',
            borderRadius: '999px',
            fontSize: '0.67rem',
            fontWeight: 800,
            border: '1px solid rgba(253, 224, 71, 0.75)',
            boxShadow: '0 2px 6px rgba(16, 185, 129, 0.35)',
            whiteSpace: 'nowrap',
          }}
        >
          🍉 夏日瓜王
        </span>
      );
    }
    if (hofEntry?.rank === 2) {
      return (
        <span
          title="上月夏日消消樂名人堂亞軍"
          style={{
            background: 'linear-gradient(135deg, #64748b 0%, #94a3b8 100%)',
            color: '#ffffff',
            padding: '1px 7px',
            borderRadius: '999px',
            fontSize: '0.67rem',
            fontWeight: 800,
            whiteSpace: 'nowrap',
          }}
        >
          🥈 消消樂亞軍
        </span>
      );
    }
    if (hofEntry?.rank === 3) {
      return (
        <span
          title="上月夏日消消樂名人堂季軍"
          style={{
            background: 'linear-gradient(135deg, #b45309 0%, #d97706 100%)',
            color: '#fffbeb',
            padding: '1px 7px',
            borderRadius: '999px',
            fontSize: '0.67rem',
            fontWeight: 800,
            whiteSpace: 'nowrap',
          }}
        >
          🥉 消消樂季軍
        </span>
      );
    }
    return null;
  };

  const renderRoleBadge = senderName => {
    if (senderName === 'System') {
      return (
        <span
          style={{
            background: '#dc2626',
            color: '#fff',
            padding: '1px 7px',
            borderRadius: '999px',
            fontSize: '0.68rem',
            fontWeight: 700,
          }}
        >
          📢 系統
        </span>
      );
    }

    if (ADMIN_USERS.includes(senderName)) {
      return (
        <span
          style={{
            background: 'linear-gradient(135deg, #7e22ce 0%, #db2777 100%)',
            color: '#fff',
            padding: '1px 7px',
            borderRadius: '999px',
            fontSize: '0.68rem',
            fontWeight: 700,
            boxShadow: '0 2px 6px rgba(192, 38, 211, 0.3)',
          }}
        >
          👑 管理員
        </span>
      );
    }

    if (/^guest_/i.test(senderName)) {
      return (
        <span
          style={{
            background: '#e2e8f0',
            color: '#475569',
            padding: '1px 7px',
            borderRadius: '999px',
            fontSize: '0.68rem',
            fontWeight: 700,
          }}
        >
          👻 遊客
        </span>
      );
    }

    return (
      <span
        style={{
          background: 'linear-gradient(135deg, #f59e0b 0%, #d97706 100%)',
          color: '#fffbeb',
          padding: '1px 7px',
          borderRadius: '999px',
          fontSize: '0.68rem',
          fontWeight: 700,
          boxShadow: '0 2px 4px rgba(217, 119, 6, 0.25)',
        }}
      >
        ⭐ 會員
      </span>
    );
  };

  const renderContent = (msg, isOwnMessage) => {
    const { type, content, mimeType, filename } = msg;
    if (type === 'text') return <span>{content}</span>;
    if (type === 'file') {
      if (mimeType?.startsWith('image/')) {
        return (
          <img
            src={content}
            alt={filename || 'shared image'}
            className="media"
            onClick={() => setLightboxImage({ src: content, alt: filename })}
            title="點擊放大檢視圖片"
            style={{
              maxWidth: '100%',
              maxHeight: '260px',
              width: 'auto',
              borderRadius: '12px',
              cursor: 'zoom-in',
              boxShadow: '0 2px 10px rgba(0,0,0,0.08)',
            }}
          />
        );
      }
      if (mimeType?.startsWith('video/')) {
        return (
          <video controls className="media" style={{ maxWidth: '100%', maxHeight: '260px', borderRadius: '12px' }}>
            <source src={content} type={mimeType} />
          </video>
        );
      }
      if (mimeType?.startsWith('audio/')) {
        return (
          <audio controls className="media" style={{ maxWidth: '250px' }}>
            <source src={content} type={mimeType} />
          </audio>
        );
      }
      return (
        <a
          href={content}
          download={filename}
          className="file-link"
          style={{
            color: isOwnMessage ? '#ffffff' : '#4f46e5',
            background: isOwnMessage ? 'rgba(255,255,255,0.18)' : 'rgba(79,70,229,0.08)',
            wordBreak: 'break-all',
          }}
        >
          📄 下載 {filename || '附件檔案'}
        </a>
      );
    }
    return null;
  };

  const isSelfMatch3Champion =
    match3Champions.currentKing?.username === username ||
    match3Champions.hallOfFameTop3?.some(h => h.username === username);

  // 取得目前使用者可用的特效關鍵字清單
  const availableEffectChips = Object.entries(SPECIAL_EFFECTS)
    .filter(([, payload]) => {
      const first = Array.isArray(payload) ? payload[0] : payload;
      return !first.allowedUsers || first.allowedUsers.includes(username);
    })
    .map(([keyword, payload]) => {
      const first = Array.isArray(payload) ? payload[0] : payload;
      const isUpgradedMatch3 = keyword === '消消樂' && isSelfMatch3Champion;
      const isVip = Boolean(first.allowedUsers) || isUpgradedMatch3;
      return {
        keyword,
        label: isUpgradedMatch3 ? '👑🍉 消消樂 (瓜王升級版)' : first.label || `${isVip ? '👑' : '✨'} ${keyword}`,
        isVip,
      };
    });

  const filteredMessages = messages.filter(msg => {
    if (activeTab === 'world') return msg.type !== 'system';
    if (activeTab === 'system') return msg.type === 'system';
    return true;
  });

  const groupedMessages = [];
  filteredMessages.forEach(msg => {
    const dateStr = formatMessageDate(msg.timestamp);
    if (groupedMessages.length === 0 || groupedMessages[groupedMessages.length - 1].date !== dateStr) {
      groupedMessages.push({ date: dateStr, messages: [] });
    }
    groupedMessages[groupedMessages.length - 1].messages.push(msg);
  });

  const displaySelfName = username?.split('@')[0] || 'User';

  return (
    <div className="hc-shell">
      <div className="background-blur" />

      {/* 滿螢幕掉落特效層 */}
      <div
        style={{
          position: 'fixed',
          inset: 0,
          pointerEvents: 'none',
          zIndex: 9999,
          overflow: 'hidden',
        }}
      >
        {fallingEmojis.map(item => (
          <div
            key={item.id}
            style={{
              position: 'absolute',
              top: '-10%',
              left: `${item.left}%`,
              fontSize: `${item.size}rem`,
              animation: `fallAndSway ${item.animationDuration}s linear ${item.delay}s forwards`,
              willChange: 'transform',
            }}
          >
            {item.emoji}
          </div>
        ))}
      </div>

      {/* 尊爵橫幅進場動畫層 */}
      {activeBanner && (
        <div
          style={{
            position: 'fixed',
            top: '34%',
            left: 0,
            width: '100vw',
            minHeight: '130px',
            padding: '16px 20px',
            background:
              activeBanner.bg ||
              'linear-gradient(90deg, transparent, rgba(219, 39, 119, 0.88), rgba(124, 58, 237, 0.88), transparent)',
            display: 'flex',
            flexDirection: 'column',
            justifyContent: 'center',
            alignItems: 'center',
            zIndex: 10000,
            pointerEvents: 'none',
            animation: `bannerSwipe ${activeBanner.duration}ms cubic-bezier(0.175, 0.885, 0.32, 1.275) forwards`,
          }}
        >
          <h1
            style={{
              color: '#fff',
              fontSize: 'clamp(1.5rem, 5vw, 2.5rem)',
              margin: 0,
              animation: 'textGlow 1.5s infinite',
              fontStyle: 'italic',
              letterSpacing: '2px',
              textAlign: 'center',
            }}
          >
            {activeBanner.text}
          </h1>
          {activeBanner.subText && (
            <p
              style={{
                color: '#fcd34d',
                fontSize: 'clamp(0.95rem, 3vw, 1.2rem)',
                margin: '6px 0 0 0',
                fontWeight: 900,
                letterSpacing: '4px',
              }}
            >
              {activeBanner.subText}
            </p>
          )}
        </div>
      )}

      <style>{`
        @keyframes bannerSwipe {
          0% { transform: translateX(100vw) skewX(-12deg); opacity: 0; }
          15% { transform: translateX(0) skewX(-12deg); opacity: 1; }
          85% { transform: translateX(0) skewX(-12deg); opacity: 1; }
          100% { transform: translateX(-100vw) skewX(-12deg); opacity: 0; }
        }
        @keyframes textGlow {
          0%, 100% { text-shadow: 0 0 10px #fcd34d, 0 0 20px #fcd34d; }
          50% { text-shadow: 0 0 20px #fff, 0 0 30px #fcd34d, 0 0 40px #f59e0b; }
        }
        @keyframes fallAndSway {
          0% { transform: translateY(-10vh) rotate(0deg); opacity: 1; }
          80% { opacity: 1; }
          100% { transform: translateY(110vh) rotate(360deg); opacity: 0; }
        }
        @keyframes toast-fade {
          0% { opacity: 0; transform: translate(-50%, -14px) scale(0.96); }
          10% { opacity: 1; transform: translate(-50%, 0) scale(1); }
          88% { opacity: 1; transform: translate(-50%, 0) scale(1); }
          100% { opacity: 0; transform: translate(-50%, -14px) scale(0.96); }
        }
        @keyframes pop-in {
          0% { opacity: 0; transform: scale(0.95) translateY(8px); }
          100% { opacity: 1; transform: scale(1) translateY(0); }
        }
      `}</style>

      {/* 主玻璃擬態聊天室面板 */}
      <div className="hc-panel">
        {/* 即時浮動廣播 Toast */}
        {toastMsg && activeTab === 'world' && (
          <div
            onClick={() => {
              setActiveTab('system');
              setUnreadSystemCount(0);
              setToastMsg(null);
            }}
            style={{
              position: 'absolute',
              top: '74px',
              left: '50%',
              transform: 'translate(-50%, 0)',
              zIndex: 120,
              background: 'rgba(15, 23, 42, 0.9)',
              backdropFilter: 'blur(10px)',
              color: '#fde68a',
              padding: '9px 18px',
              borderRadius: '999px',
              fontSize: '0.84rem',
              fontWeight: 700,
              boxShadow: '0 8px 24px rgba(15, 23, 42, 0.35)',
              border: '1px solid rgba(251, 191, 36, 0.45)',
              maxWidth: '88%',
              wordBreak: 'break-word',
              textAlign: 'center',
              lineHeight: 1.4,
              animation: 'toast-fade 3.8s forwards',
              cursor: 'pointer',
            }}
            title="點擊前往系統廣播查看"
          >
            🔔 {toastMsg}
          </div>
        )}

        {/* 1. 頂部整合導覽列 */}
        <header className="hc-header">
          <div className="hc-brand">
            <div className="hc-brand-logo">💬</div>
            <div className="hc-brand-text">
              <h1 className="hc-brand-title">
                <span className="rainbow-text">Happy Chat</span>
              </h1>
              <div className="hc-online-pill">
                <span className="hc-pulse-dot" />
                <span>{onlineCount} 人在線</span>
                {readyState !== 1 && (
                  <span style={{ color: '#f59e0b', marginLeft: '4px' }}>· 連線同步中...</span>
                )}
              </div>
            </div>
          </div>

          <div className="hc-nav-actions">
            <button
              type="button"
              className="hc-nav-chip map"
              onClick={() => navigate('/map')}
              title="進入即時探索地圖"
            >
              <span>🌎 探索地圖</span>
              <span className="hc-count-tag">{mapCount}</span>
            </button>

            <button
              type="button"
              className="hc-nav-chip game"
              onClick={() => setShowGameCenter(true)}
              title="開啟多人派對遊戲中心"
            >
              <span>🎮 遊戲中心</span>
              <span className="hc-count-tag">{inGameCount}</span>
            </button>

            <div className="hc-user-bar">
              <div className="hc-user-chip" title={username}>
                <div
                  className="hc-avatar"
                  style={{
                    width: '26px',
                    height: '26px',
                    fontSize: '0.75rem',
                    background: getAvatarGradient(username),
                    boxShadow: 'none',
                  }}
                >
                  {getAvatarLabel(username)}
                </div>
                <span className="hc-user-name">{displaySelfName}</span>
                {renderMatch3ChampionBadge(username)}
                {renderRoleBadge(username)}
              </div>

              <button
                type="button"
                className="hc-logout-btn"
                onClick={handleLogout}
                title="登出目前帳號"
              >
                <span>登出</span>
              </button>
            </div>
          </div>
        </header>

        {/* 2. 頻道分段切換列 */}
        <div className="hc-subbar">
          <div className="hc-tabs" role="tablist">
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'world'}
              className={`hc-tab ${activeTab === 'world' ? 'active' : ''}`}
              onClick={() => {
                setActiveTab('world');
                forceScrollRef.current = true;
              }}
            >
              <span>🌍</span>
              <span>綜合大廳</span>
            </button>

            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'system'}
              className={`hc-tab ${activeTab === 'system' ? 'active' : ''}`}
              onClick={() => {
                setActiveTab('system');
                setUnreadSystemCount(0);
                forceScrollRef.current = true;
              }}
            >
              <span>📢</span>
              <span>系統廣播</span>
              {unreadSystemCount > 0 && activeTab !== 'system' && (
                <span className="hc-tab-badge">{unreadSystemCount}</span>
              )}
            </button>
          </div>

          <div className="hc-subbar-hint">
            {isGuestUser ? (
              <span>👻 遊客即時對話模式 · 註冊即可永久保存並查看歷史紀錄</span>
            ) : (
              <span>☁️ 訊息已雲端加密同步 · 向上捲動可載入歷史對話</span>
            )}
          </div>
        </div>

        {/* 3. 聊天訊息串主體 */}
        <div className="hc-stream-wrap">
          <div className="hc-stream" ref={chatBoxRef} onScroll={handleScroll}>
            {/* 系統廣播空狀態 */}
            {activeTab === 'system' && filteredMessages.length === 0 && (
              <div
                style={{
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'center',
                  justifyContent: 'center',
                  flex: 1,
                  color: '#94a3b8',
                  gap: '8px',
                  padding: '32px 16px',
                  textAlign: 'center',
                }}
              >
                <div style={{ fontSize: '3.2rem', opacity: 0.8 }}>📭</div>
                <div style={{ fontSize: '1.02rem', fontWeight: 700, color: '#64748b' }}>目前尚無新的系統廣播</div>
                <div style={{ fontSize: '0.82rem', maxWidth: '300px', lineHeight: 1.5 }}>
                  當有玩家在遊戲中心建立新房間時，這裡會即時顯示「一鍵加入」邀請通知。
                </div>
              </div>
            )}

            {/* 遊客模式空狀態 */}
            {isGuestUser && activeTab === 'world' && filteredMessages.length === 0 && (
              <div
                style={{
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'center',
                  justifyContent: 'center',
                  flex: 1,
                  color: '#64748b',
                  gap: '12px',
                  textAlign: 'center',
                  padding: '28px 20px',
                  animation: 'pop-in 0.35s ease-out',
                }}
              >
                <div
                  style={{
                    width: '72px',
                    height: '72px',
                    borderRadius: '24px',
                    background: 'linear-gradient(135deg, #f1f5f9 0%, #e2e8f0 100%)',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    fontSize: '2.5rem',
                    boxShadow: 'inset 0 1px 0 #fff, 0 6px 16px rgba(15, 23, 42, 0.06)',
                  }}
                >
                  👻
                </div>
                <h3 style={{ margin: 0, color: '#1e293b', fontSize: '1.18rem', fontWeight: 800 }}>
                  歡迎來到 Happy Chat 綜合大廳
                </h3>
                <p style={{ margin: 0, fontSize: '0.9rem', lineHeight: 1.65, maxWidth: '380px', color: '#64748b' }}>
                  您目前正在使用<strong style={{ color: '#334155' }}>遊客快速體驗模式</strong>，歷史對話紀錄已隱藏。
                  您可以直接開始即時聊天，或前往右上角體驗多人遊戲！
                </p>
                <button
                  type="button"
                  onClick={() => setShowGuestPopup(true)}
                  style={{
                    marginTop: '6px',
                    padding: '9px 22px',
                    background: 'linear-gradient(135deg, #4f46e5 0%, #3b82f6 100%)',
                    color: '#ffffff',
                    border: 'none',
                    borderRadius: '999px',
                    fontWeight: 700,
                    fontSize: '0.85rem',
                    boxShadow: '0 6px 16px rgba(79, 70, 229, 0.25)',
                  }}
                >
                  🚀 解鎖完整歷史紀錄與專屬特效
                </button>
              </div>
            )}

            {/* 正式會員但尚無訊息時的友善空狀態 */}
            {!isGuestUser && activeTab === 'world' && filteredMessages.length === 0 && (
              <div
                style={{
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'center',
                  justifyContent: 'center',
                  flex: 1,
                  color: '#94a3b8',
                  gap: '8px',
                  padding: '32px 16px',
                  textAlign: 'center',
                }}
              >
                <div style={{ fontSize: '3rem' }}>👋</div>
                <div style={{ fontSize: '1rem', fontWeight: 700, color: '#64748b' }}>大廳準備就緒，來發送第一句問候吧！</div>
              </div>
            )}

            {/* 載入更多歷史訊息按鈕 */}
            {hasMore && filteredMessages.length >= 20 && activeTab === 'world' && (
              <div style={{ display: 'flex', justifyContent: 'center', padding: '4px 0 12px' }}>
                <button
                  type="button"
                  onClick={loadMoreMessages}
                  disabled={isLoadingHistory}
                  style={{
                    background: 'rgba(241, 245, 249, 0.9)',
                    border: '1px solid #e2e8f0',
                    color: '#64748b',
                    fontSize: '0.78rem',
                    fontWeight: 600,
                    padding: '6px 16px',
                    borderRadius: '999px',
                    cursor: isLoadingHistory ? 'default' : 'pointer',
                    transition: 'all 0.15s',
                  }}
                >
                  {isLoadingHistory ? '⏳ 正在載入歷史訊息...' : '⟳ 載入更早的對話紀錄'}
                </button>
              </div>
            )}

            {/* 分日期訊息列表 */}
            {groupedMessages.map((group, groupIndex) => (
              <div key={`date-group-${group.date}-${groupIndex}`} style={{ display: 'flex', flexDirection: 'column', width: '100%' }}>
                {group.date && (
                  <div className="hc-date-sticky">
                    <div className="hc-date-pill">{group.date}</div>
                  </div>
                )}

                {group.messages.map((msg, index) => {
                  const isOwnMessage = msg.sender === username;
                  const isGuest = /^guest_/i.test(msg.sender) || msg.isGuest;
                  const prevMsg = index > 0 ? group.messages[index - 1] : null;
                  const msgTimeStr = formatMessageTime(msg.timestamp);
                  const prevTimeStr = prevMsg ? formatMessageTime(prevMsg.timestamp) : null;

                  // 同一人、同一分鐘內的連續發言採緊湊排版
                  const isCompact =
                    prevMsg &&
                    prevMsg.type !== 'system' &&
                    msg.type !== 'system' &&
                    prevMsg.sender === msg.sender &&
                    msgTimeStr === prevTimeStr;

                  // 系統廣播訊息卡片
                  if (msg.type === 'system') {
                    return (
                      <div
                        key={msg.id || index}
                        style={{
                          display: 'flex',
                          justifyContent: 'center',
                          width: '100%',
                          margin: '6px 0',
                        }}
                      >
                        <div className="hc-sys-card">
                          <span>🔔 {msg.content}</span>
                          {msgTimeStr && (
                            <span style={{ fontSize: '0.72rem', color: '#94a3b8', fontWeight: 500 }}>{msgTimeStr}</span>
                          )}
                          {msg.gameRoomId && msg.gameType && (
                            <button
                              type="button"
                              className="hc-sys-join-btn"
                              onClick={() => navigate(`/${msg.gameType}`, { state: { autoJoinRoomId: msg.gameRoomId } })}
                            >
                              🚀 一鍵加入
                            </button>
                          )}
                          {!msg.gameRoomId && msg.gameType === 'match3' && (
                            <button
                              type="button"
                              className="hc-sys-join-btn"
                              style={{ background: 'linear-gradient(135deg, #10b981 0%, #f59e0b 100%)' }}
                              onClick={() => navigate('/match3')}
                            >
                              🏆 挑戰月榜
                            </button>
                          )}
                          {!msg.gameRoomId && msg.gameType === 'tetris' && (
                            <button
                              type="button"
                              className="hc-sys-join-btn"
                              style={{ background: 'linear-gradient(135deg, #06b6d4 0%, #2563eb 100%)' }}
                              onClick={() => navigate('/tetris')}
                            >
                              ⚡ 挑戰速通榜
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  }

                  const senderShort = msg.sender?.split('@')[0] || 'User';

                  return (
                    <div
                      key={msg.id || index}
                      className={`hc-msg-row ${isOwnMessage ? 'own' : 'other'}`}
                      style={{
                        marginTop: isCompact ? '4px' : '14px',
                        opacity: isGuest ? 0.92 : 1,
                      }}
                    >
                      {/* 左/右側頭像（連續訊息時留空對齊） */}
                      {!isCompact ? (
                        <div
                          className="hc-avatar"
                          style={{ background: getAvatarGradient(msg.sender) }}
                          title={msg.sender}
                        >
                          {getAvatarLabel(msg.sender)}
                        </div>
                      ) : (
                        <div className="hc-avatar-spacer" />
                      )}

                      <div className="hc-msg-col">
                        {!isCompact && (
                          <div className="hc-msg-meta">
                            {!isOwnMessage && (
                              <>
                                {renderRoleBadge(msg.sender)}
                                {renderMatch3ChampionBadge(msg.sender)}
                                <span className="hc-sender-name">{senderShort}</span>
                              </>
                            )}
                            {isOwnMessage && (
                              <>
                                <span className="hc-sender-name">{senderShort}</span>
                                {renderMatch3ChampionBadge(msg.sender)}
                                {renderRoleBadge(msg.sender)}
                              </>
                            )}
                          </div>
                        )}

                        <div className="hc-bubble-line">
                          <div className={`hc-bubble ${isCompact ? 'compact' : ''}`}>
                            {msg.replyTo && (
                              <div className="hc-quote">
                                <div style={{ fontWeight: 700, marginBottom: '2px', opacity: 0.9 }}>
                                  ↩ {msg.replyTo.sender?.split('@')[0]}
                                </div>
                                <div>{msg.replyTo.content}</div>
                              </div>
                            )}
                            <div>{renderContent(msg, isOwnMessage)}</div>
                          </div>

                          <div className="hc-side-meta">
                            <button
                              type="button"
                              className="hc-reply-trigger"
                              onClick={() => {
                                setReplyingTo(msg);
                                inputRef.current?.focus();
                              }}
                              title="回覆這則訊息"
                            >
                              ↩ 回覆
                            </button>
                            {!isCompact && <span className="hc-time">{msgTimeStr}</span>}
                          </div>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            ))}
          </div>

          {/* 新訊息浮動跳轉按鈕 */}
          {unreadCount > 0 && (
            <button
              type="button"
              onClick={() => scrollToBottom('smooth')}
              style={{
                position: 'absolute',
                bottom: '16px',
                right: '22px',
                background: 'linear-gradient(135deg, #4f46e5 0%, #2563eb 100%)',
                color: '#ffffff',
                border: 'none',
                borderRadius: '999px',
                padding: '8px 16px',
                boxShadow: '0 8px 20px rgba(37, 99, 235, 0.35)',
                fontWeight: 700,
                fontSize: '0.82rem',
                display: 'flex',
                alignItems: 'center',
                gap: '6px',
                zIndex: 25,
              }}
            >
              <span>↓</span>
              <span>{unreadCount} 則新訊息</span>
            </button>
          )}
        </div>

        {/* 4. 底部整合式訊息輸入塢 (Composer) */}
        <div className="hc-composer-area" ref={popoverRef}>
          {/* 表情與特效快捷面板 */}
          {showEmojiPopover && (
            <div
              style={{
                position: 'absolute',
                bottom: 'calc(100% + 8px)',
                left: '20px',
                width: 'min(360px, calc(100vw - 32px))',
                background: 'rgba(255, 255, 255, 0.97)',
                backdropFilter: 'blur(16px)',
                borderRadius: '18px',
                border: '1px solid #e2e8f0',
                boxShadow: '0 16px 40px rgba(15, 23, 42, 0.18)',
                padding: '14px',
                zIndex: 80,
                animation: 'pop-in 0.2s ease-out',
                textAlign: 'left',
              }}
            >
              <div style={{ fontSize: '0.76rem', fontWeight: 700, color: '#64748b', marginBottom: '8px' }}>
                😊 常用表情符號
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(8, 1fr)', gap: '4px', marginBottom: '12px' }}>
                {QUICK_EMOJIS.map(emoji => (
                  <button
                    key={emoji}
                    type="button"
                    onClick={() => insertAtInput(emoji)}
                    style={{
                      background: 'transparent',
                      border: 'none',
                      borderRadius: '8px',
                      padding: '6px 0',
                      fontSize: '1.25rem',
                      transition: 'background-color 0.12s, transform 0.1s',
                    }}
                    onMouseOver={e => {
                      e.currentTarget.style.background = '#f1f5f9';
                    }}
                    onMouseOut={e => {
                      e.currentTarget.style.background = 'transparent';
                    }}
                  >
                    {emoji}
                  </button>
                ))}
              </div>

              <div
                style={{
                  borderTop: '1px solid #f1f5f9',
                  paddingTop: '10px',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '8px',
                }}
              >
                <div style={{ fontSize: '0.76rem', fontWeight: 700, color: '#64748b', display: 'flex', justifyContent: 'space-between' }}>
                  <span>✨ 全螢幕特效關鍵字</span>
                  {isGuestUser && <span style={{ color: '#d97706' }}>🔒 會員專屬</span>}
                </div>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
                  {availableEffectChips.map(chip => (
                    <button
                      key={chip.keyword}
                      type="button"
                      onClick={() => {
                        if (isGuestUser) {
                          setShowEmojiPopover(false);
                          setShowGuestPopup(true);
                          return;
                        }
                        insertAtInput(chip.keyword);
                        setShowEmojiPopover(false);
                      }}
                      style={{
                        padding: '4px 10px',
                        borderRadius: '999px',
                        fontSize: '0.76rem',
                        fontWeight: 700,
                        border: chip.isVip ? '1px solid #f0abfc' : '1px solid #e2e8f0',
                        background: chip.isVip
                          ? 'linear-gradient(135deg, #fdf4ff 0%, #fae8ff 100%)'
                          : '#f8fafc',
                        color: chip.isVip ? '#86198f' : '#334155',
                        opacity: isGuestUser ? 0.65 : 1,
                      }}
                    >
                      {chip.label}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          )}

          {/* 正在回覆預覽列 */}
          {replyingTo && (
            <div className="hc-reply-banner">
              <div style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', flex: 1 }}>
                正在回覆 <strong style={{ color: '#4f46e5' }}>@{replyingTo.sender?.split('@')[0]}</strong>：
                {replyingTo.type === 'text' ? replyingTo.content : '[圖片/媒體檔案]'}
              </div>
              <button
                type="button"
                onClick={() => setReplyingTo(null)}
                aria-label="取消回覆"
                style={{
                  background: 'transparent',
                  border: 'none',
                  color: '#94a3b8',
                  fontWeight: 700,
                  padding: '2px 6px',
                  fontSize: '0.9rem',
                }}
              >
                ✕
              </button>
            </div>
          )}

          {/* 輸入列 */}
          <div className="hc-composer-bar">
            <button
              type="button"
              className={`hc-icon-btn ${showEmojiPopover ? 'active' : ''}`}
              onClick={() => setShowEmojiPopover(prev => !prev)}
              title="插入表情符號與特效關鍵字"
            >
              😊
            </button>

            <input type="file" ref={fileInputRef} onChange={sendFile} style={{ display: 'none' }} />
            <button
              type="button"
              className="hc-icon-btn"
              onClick={() => fileInputRef.current?.click()}
              title="上傳圖片、影音或檔案 (上限 5MB)"
            >
              📎
            </button>

            <input
              ref={inputRef}
              className="hc-text-input"
              type="text"
              value={message}
              placeholder={activeTab === 'system' ? '在系統廣播頁發送訊息將自動傳至綜合大廳...' : '輸入訊息... (Enter 發送)'}
              onChange={e => setMessage(e.target.value)}
              onKeyDown={handleInputKeyDown}
            />

            <button
              type="button"
              className="hc-send-btn"
              onClick={sendMessage}
              disabled={!message.trim()}
            >
              <span>發送</span>
              <span style={{ fontSize: '0.82rem' }}>➤</span>
            </button>
          </div>
        </div>
      </div>

      {/* 圖片點擊放大燈箱 (Lightbox) */}
      {lightboxImage && (
        <div
          onClick={() => setLightboxImage(null)}
          style={{
            position: 'fixed',
            inset: 0,
            background: 'rgba(15, 23, 42, 0.85)',
            backdropFilter: 'blur(6px)',
            zIndex: 10050,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: '24px',
            cursor: 'zoom-out',
          }}
        >
          <img
            src={lightboxImage.src}
            alt={lightboxImage.alt || 'preview'}
            onClick={e => e.stopPropagation()}
            style={{
              maxWidth: '92vw',
              maxHeight: '88vh',
              borderRadius: '14px',
              boxShadow: '0 24px 60px rgba(0,0,0,0.5)',
              cursor: 'default',
            }}
          />
          <button
            type="button"
            onClick={() => setLightboxImage(null)}
            aria-label="關閉圖片預覽"
            style={{
              position: 'fixed',
              top: '20px',
              right: '20px',
              width: '40px',
              height: '40px',
              borderRadius: '50%',
              border: 'none',
              background: 'rgba(255,255,255,0.18)',
              color: '#fff',
              fontSize: '1.1rem',
              fontWeight: 700,
            }}
          >
            ✕
          </button>
        </div>
      )}

      {/* 遊戲中心彈窗 (Game Center Modal) */}
      {showGameCenter && (
        <div
          style={{
            position: 'fixed',
            inset: 0,
            backgroundColor: 'rgba(15, 23, 42, 0.65)',
            display: 'flex',
            justifyContent: 'center',
            alignItems: 'center',
            zIndex: 9999,
            backdropFilter: 'blur(6px)',
            padding: '16px',
          }}
          onClick={() => setShowGameCenter(false)}
        >
          <div
            style={{
              background: 'linear-gradient(145deg, #ffffff 0%, #f8fafc 100%)',
              padding: '24px',
              borderRadius: '24px',
              width: '100%',
              maxWidth: '400px',
              boxShadow: '0 24px 50px rgba(15, 23, 42, 0.35)',
              animation: 'pop-in 0.25s cubic-bezier(0.175, 0.885, 0.32, 1.275)',
              display: 'flex',
              flexDirection: 'column',
              gap: '14px',
            }}
            onClick={e => e.stopPropagation()}
          >
            <div
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                borderBottom: '1px solid #e2e8f0',
                paddingBottom: '12px',
              }}
            >
              <div style={{ textAlign: 'left' }}>
                <h2 style={{ margin: 0, fontSize: '1.25rem', color: '#0f172a', display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <span>🎮</span>
                  <span>多人派對遊戲中心</span>
                </h2>
                <div style={{ fontSize: '0.78rem', color: '#64748b', marginTop: '2px' }}>
                  目前共有 {inGameCount} 位玩家正在遊戲房間中
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowGameCenter(false)}
                style={{
                  background: '#f1f5f9',
                  border: 'none',
                  width: '32px',
                  height: '32px',
                  borderRadius: '50%',
                  color: '#64748b',
                  fontSize: '0.95rem',
                  display: 'flex',
                  justifyContent: 'center',
                  alignItems: 'center',
                }}
              >
                ✕
              </button>
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: '10px', maxHeight: '68vh', overflowY: 'auto', paddingRight: '2px' }}>
              {GAME_CATALOG.map(game => (
                <button
                  key={game.path}
                  type="button"
                  onClick={() => navigate(game.path)}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: '12px',
                    padding: '13px 16px',
                    borderRadius: '16px',
                    border: `1px solid ${game.border}`,
                    background: game.bg,
                    color: '#fff',
                    textAlign: 'left',
                    boxShadow: '0 4px 12px rgba(15, 23, 42, 0.16)',
                    width: '100%',
                    transition: 'transform 0.15s, box-shadow 0.15s',
                  }}
                  onMouseOver={e => {
                    e.currentTarget.style.transform = 'translateY(-2px)';
                  }}
                  onMouseOut={e => {
                    e.currentTarget.style.transform = 'translateY(0)';
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: '12px', minWidth: 0 }}>
                    <span style={{ fontSize: '1.75rem', flexShrink: 0 }}>{game.icon}</span>
                    <div style={{ minWidth: 0 }}>
                      <div style={{ fontWeight: 800, fontSize: '1rem', color: game.accent }}>{game.title}</div>
                      <div style={{ fontSize: '0.75rem', color: 'rgba(255,255,255,0.75)', marginTop: '2px' }}>
                        {game.desc}
                      </div>
                    </div>
                  </div>
                  <span style={{ color: 'rgba(255,255,255,0.6)', fontSize: '1rem', fontWeight: 700 }}>→</span>
                </button>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* 遊客專屬升級提示彈窗 */}
      {showGuestModal && (
        <div
          style={{
            position: 'fixed',
            inset: 0,
            backgroundColor: 'rgba(15, 23, 42, 0.72)',
            display: 'flex',
            justifyContent: 'center',
            alignItems: 'center',
            zIndex: 9999,
            backdropFilter: 'blur(5px)',
            padding: '16px',
          }}
          onClick={() => setShowGuestPopup(false)}
        >
          <div
            style={{
              background: '#ffffff',
              padding: '30px 26px',
              borderRadius: '22px',
              textAlign: 'center',
              maxWidth: '340px',
              width: '100%',
              boxShadow: '0 20px 45px rgba(15, 23, 42, 0.35)',
              border: '1px solid #e2e8f0',
              animation: 'pop-in 0.25s cubic-bezier(0.175, 0.885, 0.32, 1.275)',
            }}
            onClick={e => e.stopPropagation()}
          >
            <div style={{ fontSize: '3.2rem', marginBottom: '10px' }}>🔒</div>
            <h2 style={{ margin: '0 0 10px 0', color: '#0f172a', fontSize: '1.35rem', fontWeight: 800 }}>
              正式會員專屬特權
            </h2>
            <p style={{ color: '#475569', fontSize: '0.92rem', lineHeight: 1.6, marginBottom: '22px' }}>
              遊客模式僅支援當下即時對話。<br />
              <span style={{ color: '#4f46e5', fontWeight: 700 }}>
                免費註冊正式帳號，立即解鎖雲端歷史對話與全螢幕關鍵字特效！
              </span>
            </p>
            <div style={{ display: 'flex', gap: '10px' }}>
              <button
                type="button"
                onClick={() => setShowGuestPopup(false)}
                style={{
                  flex: 1,
                  padding: '10px',
                  borderRadius: '12px',
                  border: '1px solid #cbd5e1',
                  background: '#f8fafc',
                  color: '#475569',
                  fontWeight: 700,
                  fontSize: '0.9rem',
                }}
              >
                先逛逛
              </button>
              <button
                type="button"
                onClick={() => {
                  setShowGuestPopup(false);
                  handleLogout();
                }}
                style={{
                  flex: 1.5,
                  padding: '10px',
                  borderRadius: '12px',
                  border: 'none',
                  background: 'linear-gradient(135deg, #4f46e5 0%, #2563eb 100%)',
                  color: '#ffffff',
                  fontWeight: 700,
                  fontSize: '0.9rem',
                  boxShadow: '0 6px 16px rgba(79, 70, 229, 0.3)',
                }}
              >
                🚀 前往註冊 / 登入
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
