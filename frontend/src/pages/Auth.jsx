import { useState, useEffect } from 'react';
import { Link, Navigate, useLocation, useNavigate } from 'react-router-dom';
import { ArrowLeft, ArrowRight, Eye, EyeOff, LockKeyhole, Check } from 'lucide-react';
import { api } from '../lib/api';
import { AuthResponseSchema } from '../contracts/api';
import { useAuth } from '../features/auth/useAuth';
import { Brand, Button, ErrorNotice, HelixArt } from '../components/ui';

function safeRedirectTarget(from) {
  if (typeof from === 'string' && from.startsWith('/') && !from.startsWith('//')) {
    return from;
  }
  return '/app';
}

export default function Auth({ register = false }) {
  const { user, authenticate } = useAuth();
  const [showPassword, setShowPassword] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const navigate = useNavigate();
  const location = useLocation();

  useEffect(() => {
    document.title = `${register ? 'Create account' : 'Sign in'} · Helix`;
  }, [register]);

  const target = safeRedirectTarget(location.state?.from);
  if (user) return <Navigate to={target} replace />;

  async function submit(event) {
    event.preventDefault();
    setError(null);
    setBusy(true);
    const values = Object.fromEntries(new FormData(event.currentTarget));
    try {
      const result = await api(`/auth/${register ? 'register' : 'login'}`, {
        method: 'POST',
        body: values,
        schema: AuthResponseSchema,
      });
      authenticate(result);
      navigate(target, { replace: true });
    } catch (e) {
      setError(e);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="auth-page">
      <aside className="auth-story">
        <Brand light />
        <div className="auth-story-main">
          <div className="eyebrow">A CONNECTED VIEW OF CANCER</div>
          <h1>
            Behind every
            <br />
            variant, there’s
            <br />
            <em>a bigger story.</em>
          </h1>
          <p>
            Bring the data, follow the evidence,
            <br />
            and make room for better questions.
          </p>
          <HelixArt small />
        </div>
        <div className="auth-story-footer">
          <span>
            <Check size={15} /> Traceable sources
          </span>
          <span>
            <Check size={15} /> Visible uncertainty
          </span>
        </div>
      </aside>
      <main className="auth-main">
        <Link to="/" className="back-link">
          <ArrowLeft size={16} /> Back to Helix
        </Link>
        <div className="auth-form-wrap">
          <span className="auth-label">
            <LockKeyhole size={17} /> YOUR RESEARCH WORKSPACE
          </span>
          <h2>{register ? 'A fresh perspective starts here.' : 'Welcome back.'}</h2>
          <p>
            {register
              ? 'Create your account and start connecting the evidence.'
              : 'Sign in to pick up where your research left off.'}
          </p>
          <ErrorNotice error={error} />
          <form onSubmit={submit}>
            {register && (
              <>
                <label>
                  Full name
                  <input name="name" autoComplete="name" required maxLength={120} placeholder="Your name" />
                </label>
                <label>
                  Account type
                  <select name="role" defaultValue="patient">
                    <option value="patient">Patient / Everyday Guide</option>
                    <option value="doctor">Doctor / Researcher</option>
                  </select>
                </label>
              </>
            )}
            <label>
              Email address
              <input type="email" name="email" autoComplete="email" required placeholder="you@institute.org" />
            </label>
            <label>
              Password
              <div className="password-input">
                <input
                  type={showPassword ? 'text' : 'password'}
                  name="password"
                  autoComplete={register ? 'new-password' : 'current-password'}
                  required
                  minLength={register ? 8 : 1}
                  placeholder={register ? 'At least 8 characters' : 'Enter your password'}
                />
                <button
                  type="button"
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                  onClick={() => setShowPassword(!showPassword)}
                >
                  {showPassword ? <EyeOff size={18} /> : <Eye size={18} />}
                </button>
              </div>
            </label>
            <Button loading={busy} className="auth-submit">
              {register ? 'Create account' : 'Sign in'}
              <ArrowRight size={17} />
            </Button>
          </form>
          <p className="auth-switch">
            {register ? 'Already have an account?' : 'New to Helix?'}{' '}
            <Link to={register ? '/login' : '/register'}>{register ? 'Sign in' : 'Create an account'}</Link>
          </p>
          <div className="auth-disclaimer">
            An authenticated research environment.
            <br />
            Use synthetic or permitted public research data.
          </div>
        </div>
        <span className="auth-bottom">Built for exploration. Grounded in evidence.</span>
      </main>
    </div>
  );
}
