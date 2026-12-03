import { useState } from 'react';
import { useNavigate, useLocation } from 'react-router-dom';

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

export default function Register() {
  const location = useLocation();
  const navigate = useNavigate();

  const [email, setEmail] = useState(location.state?.prefilledEmail || '');
  const [password, setPassword] = useState(location.state?.prefilledPassword || '');
  const [confirmPassword, setConfirmPassword] = useState('');

  const [emailError, setEmailError] = useState('');
  const [passwordError, setPasswordError] = useState('');
  const [confirmPasswordError, setConfirmPasswordError] = useState('');
  const [statusBanner, setStatusBanner] = useState(null);

  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const validateForm = () => {
    let isValid = true;
    setEmailError('');
    setPasswordError('');
    setConfirmPasswordError('');
    setStatusBanner(null);

    const trimmedEmail = email.trim();
    if (!trimmedEmail) {
      setEmailError('請輸入電子信箱');
      isValid = false;
    } else if (!EMAIL_REGEX.test(trimmedEmail)) {
      setEmailError('電子信箱格式不正確');
      isValid = false;
    } else if (/^(guest_|system(@|$))/i.test(trimmedEmail)) {
      setEmailError('此名稱為系統保留字元，請更換信箱');
      isValid = false;
    }

    if (!password) {
      setPasswordError('請輸入密碼');
      isValid = false;
    } else if (password.length < 8 || password.length > 64) {
      setPasswordError('密碼長度需為 8–64 個字元');
      isValid = false;
    }

    if (!confirmPassword) {
      setConfirmPasswordError('請再次輸入密碼以確認');
      isValid = false;
    } else if (password !== confirmPassword) {
      setConfirmPasswordError('兩次輸入的密碼不一致');
      isValid = false;
    }

    return isValid;
  };

  const handleVerifyEmail = async () => {
    setEmailError('');
    const trimmedEmail = email.trim();
    if (!trimmedEmail || !EMAIL_REGEX.test(trimmedEmail)) {
      setStatusBanner({ type: 'error', text: '請先輸入有效的電子信箱格式' });
      return;
    }

    try {
      const response = await fetch(`${apiUrl}/api/auth/check-account`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: trimmedEmail }),
      });

      const data = await response.json();
      if (!response.ok) {
        setStatusBanner({ type: 'error', text: data.message || '檢查信箱時發生錯誤' });
        return;
      }

      if (data.userExists) {
        setStatusBanner({ type: 'error', text: '此電子信箱已被註冊，請直接登入' });
      } else {
        setStatusBanner({ type: 'success', text: '此電子信箱可以使用！' });
      }
    } catch {
      setStatusBanner({ type: 'error', text: '無法連線至伺服器，請稍後再試' });
    }
  };

  const handleRegister = async e => {
    e.preventDefault();
    if (!validateForm()) return;

    setIsSubmitting(true);
    try {
      const res = await fetch(`${apiUrl}/api/auth/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: email.trim(), password }),
      });

      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.message === 'User already exists' ? '此信箱已被註冊，請直接登入' : (data.message || '註冊失敗'));
      }

      alert('🎉 註冊成功！請使用新帳號登入。');
      navigate('/login');
    } catch (err) {
      setStatusBanner({ type: 'error', text: err.message || '註冊失敗，請稍後再試' });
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
            width: '50px',
            height: '50px',
            margin: '0 auto 12px',
            borderRadius: '15px',
            background: 'linear-gradient(135deg, #10b981 0%, #3b82f6 100%)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            fontSize: '1.5rem',
            boxShadow: '0 8px 20px rgba(16, 185, 129, 0.25)',
          }}
        >
          ✨
        </div>

        <h1 className="auth-title">建立專屬帳號</h1>
        <p className="auth-subtitle">註冊成為正式會員，永久保存對話紀錄並解鎖專屬特效！</p>

        {statusBanner && (
          <div className={`auth-status-banner ${statusBanner.type}`} style={{ marginBottom: '14px' }}>
            <span>{statusBanner.type === 'success' ? '✅' : '⚠️'}</span>
            <span>{statusBanner.text}</span>
          </div>
        )}

        <form onSubmit={handleRegister} className="auth-form" noValidate>
          <div className="auth-field">
            <label className="auth-label" htmlFor="reg-email">電子信箱 Email</label>
            <div style={{ display: 'flex', gap: '8px' }}>
              <input
                id="reg-email"
                className="auth-input"
                type="email"
                placeholder="name@example.com"
                value={email}
                onChange={e => {
                  setEmail(e.target.value);
                  if (statusBanner) setStatusBanner(null);
                }}
                style={{ flex: 1 }}
                autoComplete="email"
              />
              <button
                type="button"
                onClick={handleVerifyEmail}
                style={{
                  height: '46px',
                  padding: '0 14px',
                  borderRadius: '12px',
                  border: '1.5px solid #c7d2fe',
                  background: '#eef2ff',
                  color: '#4f46e5',
                  fontSize: '0.84rem',
                  fontWeight: 700,
                  whiteSpace: 'nowrap',
                  transition: 'background-color 0.15s',
                }}
              >
                檢查可用
              </button>
            </div>
            {emailError && <div className="auth-error">{emailError}</div>}
          </div>

          <div className="auth-field">
            <label className="auth-label" htmlFor="reg-password">設定密碼 Password</label>
            <div className="auth-input-wrap">
              <input
                id="reg-password"
                className="auth-input"
                type={showPassword ? 'text' : 'password'}
                placeholder="請輸入 8–64 位密碼"
                value={password}
                onChange={e => setPassword(e.target.value)}
                style={{ paddingRight: '42px' }}
                autoComplete="new-password"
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

          <div className="auth-field">
            <label className="auth-label" htmlFor="reg-confirm">確認密碼 Confirm Password</label>
            <div className="auth-input-wrap">
              <input
                id="reg-confirm"
                className="auth-input"
                type={showConfirmPassword ? 'text' : 'password'}
                placeholder="請再次輸入相同密碼"
                value={confirmPassword}
                onChange={e => setConfirmPassword(e.target.value)}
                style={{ paddingRight: '42px' }}
                autoComplete="new-password"
              />
              <button
                type="button"
                className="auth-eye-btn"
                onClick={() => setShowConfirmPassword(!showConfirmPassword)}
                aria-label={showConfirmPassword ? '隱藏確認密碼' : '顯示確認密碼'}
              >
                {showConfirmPassword ? <EyeOpenIcon /> : <EyeClosedIcon />}
              </button>
            </div>
            {confirmPasswordError && <div className="auth-error">{confirmPasswordError}</div>}
          </div>

          <div className="auth-actions">
            <button type="submit" className="auth-btn-primary" disabled={isSubmitting}>
              {isSubmitting ? '建立帳號中...' : '立即註冊 Register'}
            </button>
            <button type="button" className="auth-btn-secondary" onClick={() => navigate('/login')}>
              ← 返回登入 Back to Login
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
