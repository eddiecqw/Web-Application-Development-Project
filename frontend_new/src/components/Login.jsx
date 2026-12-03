import { useState } from 'react';
import { useNavigate } from 'react-router-dom';

const apiUrl = import.meta.env.VITE_API_URL || 'http://localhost:53840';
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

const EyeOpenIcon = () => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" style={{ width: '20px', height: '20px' }}>
    <path d="M2 12c0 0 5-7 10-7s10 7 10 7-5 7-10 7-10-7-10-7Z" />
    <circle cx="12" cy="12" r="3" />
  </svg>
);

const EyeClosedIcon = () => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" style={{ width: '20px', height: '20px' }}>
    <path d="M3 10C8 16 16 16 21 10" />
    <path d="M12 15V19" />
    <path d="M8 14L6 17" />
    <path d="M16 14L18 17" />
    <path d="M4.5 11.5L2 13" />
    <path d="M19.5 11.5L22 13" />
  </svg>
);

export function Login({ onLogin }) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [emailError, setEmailError] = useState('');
  const [passwordError, setPasswordError] = useState('');
  const [serverError, setServerError] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const navigate = useNavigate();

  const validateForm = () => {
    let isValid = true;
    const trimmedEmail = email.trim();

    if (!trimmedEmail) {
      setEmailError('請輸入電子信箱 (Email)');
      isValid = false;
    } else if (!EMAIL_REGEX.test(trimmedEmail)) {
      setEmailError('電子信箱格式不正確');
      isValid = false;
    }

    if (!password) {
      setPasswordError('請輸入密碼');
      isValid = false;
    } else if (password.length < 8 || password.length > 64) {
      setPasswordError('密碼長度需為 8–64 個字元');
      isValid = false;
    }

    return isValid;
  };

  const handleLogin = async () => {
    const trimmedEmail = email.trim();
    const response = await fetch(`${apiUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: trimmedEmail, password }),
    });

    const data = await response.json();
    if (!response.ok || !data.success) {
      throw new Error(data.message === 'Invalid credentials' ? '帳號或密碼錯誤，請重新確認' : (data.message || '登入失敗'));
    }

    const resolvedEmail = data.username || trimmedEmail;
    localStorage.setItem('user', JSON.stringify({ email: resolvedEmail }));
    onLogin({ email: resolvedEmail });
    navigate('/');
  };

  const handleRegisterRedirect = () => {
    navigate('/register', {
      state: { prefilledEmail: email.trim(), prefilledPassword: password },
    });
  };

  const handleGuestLogin = () => {
    const guestId = `Guest_${Math.floor(1000 + Math.random() * 9000)}`;
    const guestUser = { email: guestId, isGuest: true };
    localStorage.setItem('user', JSON.stringify(guestUser));
    onLogin(guestUser);
    navigate('/');
  };

  const handleSubmit = async e => {
    e.preventDefault();
    setEmailError('');
    setPasswordError('');
    setServerError('');

    if (!validateForm()) return;

    setIsSubmitting(true);
    try {
      const checkResponse = await fetch(`${apiUrl}/api/auth/check-account`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: email.trim() }),
      });

      const checkData = await checkResponse.json();
      if (!checkResponse.ok) {
        throw new Error(checkData.message || '無法連線至伺服器');
      }

      if (checkData.userExists) {
        await handleLogin();
      } else {
        const confirmCreate = window.confirm('尚未找到此帳號，是否前往註冊新帳號？');
        if (confirmCreate) {
          handleRegisterRedirect();
        }
      }
    } catch (error) {
      setServerError(error.message || '連線發生錯誤，請稍後再試');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="auth-page">
      <div className="background-blur" />
      <div className="auth-card">
        <div
          style={{
            width: '54px',
            height: '54px',
            margin: '0 auto 14px',
            borderRadius: '16px',
            background: 'linear-gradient(135deg, #4f46e5 0%, #ec4899 100%)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            fontSize: '1.65rem',
            boxShadow: '0 8px 20px rgba(79, 70, 229, 0.3)',
          }}
        >
          💬
        </div>

        <h1 className="auth-title">
          Welcome to <span className="rainbow-text">Happy Chat</span>
        </h1>
        <p className="auth-subtitle">
          A peaceful place where you can enjoy chatting &amp; party games without any worries.
          <br />
          <span style={{ fontSize: '0.78rem', color: '#94a3b8' }}>Designer: CHEN QUANWEI (Eddie)</span>
        </p>

        {serverError && (
          <div className="auth-status-banner error" style={{ marginBottom: '14px' }}>
            <span>⚠️</span>
            <span>{serverError}</span>
          </div>
        )}

        <form onSubmit={handleSubmit} className="auth-form" noValidate>
          <div className="auth-field">
            <label className="auth-label" htmlFor="login-email">電子信箱 Email</label>
            <input
              id="login-email"
              className="auth-input"
              type="email"
              placeholder="name@example.com"
              value={email}
              onChange={e => setEmail(e.target.value)}
              autoComplete="email"
            />
            {emailError && <div className="auth-error">{emailError}</div>}
          </div>

          <div className="auth-field">
            <label className="auth-label" htmlFor="login-password">密碼 Password</label>
            <div className="auth-input-wrap">
              <input
                id="login-password"
                className="auth-input"
                type={showPassword ? 'text' : 'password'}
                placeholder="請輸入 8 位以上密碼"
                value={password}
                onChange={e => setPassword(e.target.value)}
                style={{ paddingRight: '42px' }}
                autoComplete="current-password"
              />
              <button
                type="button"
                className="auth-eye-btn"
                onClick={() => setShowPassword(!showPassword)}
                aria-label={showPassword ? '隱藏密碼' : '顯示密碼'}
              >
                {showPassword ? <EyeOpenIcon /> : <EyeClosedIcon />}
              </button>
            </div>
            {passwordError && <div className="auth-error">{passwordError}</div>}
          </div>

          <div className="auth-actions">
            <button type="submit" className="auth-btn-primary" disabled={isSubmitting}>
              {isSubmitting ? '登入驗證中...' : '登入 Login'}
            </button>
            <button type="button" className="auth-btn-secondary" onClick={handleRegisterRedirect}>
              註冊新帳號 Register
            </button>
            <button type="button" className="auth-btn-ghost" onClick={handleGuestLogin}>
              👻 遊客快速體驗 Guest Mode
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
