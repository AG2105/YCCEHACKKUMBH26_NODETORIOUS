import { useState, useEffect, useRef, useCallback } from 'react';
import { Link, Navigate, useLocation, useNavigate } from 'react-router-dom';
import { ArrowLeft, ArrowRight, Eye, EyeOff, LockKeyhole, Check, LoaderCircle } from 'lucide-react';
import { api } from '../lib/api';
import { AuthResponseSchema } from '../contracts/api';
import { useAuth } from '../features/auth/useAuth';
import { ErrorNotice } from '../components/ui';
import './Auth.css';

const GOOGLE_CLIENT_ID = import.meta.env.VITE_GOOGLE_CLIENT_ID || '';

function safeRedirectTarget(from) {
  if (typeof from === 'string' && from.startsWith('/') && !from.startsWith('//')) {
    return from;
  }
  return '/app';
}

function HelixaMark() {
  return (
    <svg viewBox="0 0 48 48" aria-hidden="true">
      <path d="M0 0h24v24C10.75 24 0 13.25 0 0Z" fill="#a6dcee" />
      <path d="M24 0h24C48 13.25 37.25 24 24 24Z" fill="#298ef0" />
      <path d="M24 24v24H0C0 34.75 10.75 24 24 24Z" fill="#298ef0" />
      <path d="M24 24c13.25 0 24 10.75 24 24H24Z" fill="#a6dcee" />
    </svg>
  );
}

export default function Auth({ register = false }) {
  const { user, authenticate } = useAuth();
  const [showPassword, setShowPassword] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const [googleStatus, setGoogleStatus] = useState(GOOGLE_CLIENT_ID ? 'loading' : 'unavailable');
  const [googleAttempt, setGoogleAttempt] = useState(0);
  const googleButtonRef = useRef(null);
  const navigate = useNavigate();
  const location = useLocation();

  useEffect(() => {
    document.title = `${register ? 'Create account' : 'Sign in'} · HELIXA`;
  }, [register]);

  const target = safeRedirectTarget(location.state?.from);

  const handleGoogleCredential = useCallback(
    async (response) => {
      if (!response?.credential) {
        setError('Google did not return an ID token. Please try again.');
        return;
      }
      setError(null);
      setBusy(true);
      try {
        const result = await api('/auth/google', {
          method: 'POST',
          body: { idToken: response.credential },
          schema: AuthResponseSchema,
        });
        authenticate(result);
        navigate(target, { replace: true });
      } catch (e) {
        setError(e);
      } finally {
        setBusy(false);
      }
    },
    [authenticate, navigate, target]
  );

  useEffect(() => {
    if (!GOOGLE_CLIENT_ID || user) return undefined;
    let cancelled = false;
    let resizeObserver;
    let lastWidth = 0;
    const container = googleButtonRef.current;
    const fail = () => { if (!cancelled) setGoogleStatus('unavailable'); };
    const timeout = window.setTimeout(fail, 12000);
    const render = () => {
      if (cancelled || !container || !window.google?.accounts?.id) return;
      const width = Math.min(400, Math.floor(container.getBoundingClientRect().width));
      if (!width || width === lastWidth) return;
      lastWidth = width;
      container.replaceChildren();
      window.google.accounts.id.renderButton(container, {
        type: 'standard', theme: 'outline', size: 'large', shape: 'pill',
        text: register ? 'signup_with' : 'continue_with', width,
      });
    };
    const initGoogle = () => {
      if (cancelled || !window.google?.accounts?.id || !container) return;
      try {
        window.google.accounts.id.initialize({ client_id: GOOGLE_CLIENT_ID, callback: handleGoogleCredential });
        render();
        resizeObserver = new ResizeObserver(render);
        resizeObserver.observe(container);
        window.clearTimeout(timeout);
        setGoogleStatus('ready');
      } catch { fail(); }
    };
    let script = document.querySelector('script[src="https://accounts.google.com/gsi/client"]');
    if (script?.dataset.failed === 'true') { script.remove(); script = null; }
    const onError = () => { if (script) script.dataset.failed = 'true'; fail(); };
    if (window.google?.accounts?.id) initGoogle();
    else {
      if (!script) {
        script = document.createElement('script');
        script.src = 'https://accounts.google.com/gsi/client';
        script.async = true;
        script.defer = true;
        document.head.appendChild(script);
      }
      script.addEventListener('load', initGoogle);
      script.addEventListener('error', onError);
    }
    return () => {
      cancelled = true;
      window.clearTimeout(timeout);
      resizeObserver?.disconnect();
      script?.removeEventListener('load', initGoogle);
      script?.removeEventListener('error', onError);
    };
  }, [handleGoogleCredential, register, user, googleAttempt]);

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
    <div className="helixa-auth-page">
      <aside className="helixa-auth-visual">
        <img className="helixa-auth-bg" src="/images/helixa/auth-protein.png" alt="" />

        <Link to="/" className="helixa-auth-brand" aria-label="Helixa home">
          <HelixaMark />
          <span>HELIXA</span>
        </Link>

        <div className="helixa-auth-story">
          <span className="helixa-auth-eyebrow">
            {register ? 'Precision Genomics Platform' : 'Genomic Research Workspace'}
          </span>
          <h1>
            {register ? (
              <>
                Transform DNA
                <br />
                Into Discoveries
              </>
            ) : (
              <>
                Behind every variant,
                <br />
                a clearer discovery
              </>
            )}
          </h1>
          <p>
            {register
              ? 'Connect genomic profiles, biological context and published evidence in one traceable research workflow.'
              : 'Return to your cases, explore genomic alterations and follow the evidence behind each finding.'}
          </p>
        </div>

        <div className="helixa-auth-highlights">
          <div className="helixa-auth-highlight">
            <strong>MAF · VCF</strong>
            <span>
              <Check size={14} aria-hidden="true" /> Supported genomic files
            </span>
          </div>
          <div className="helixa-auth-highlight">
            <strong>Source-linked</strong>
            <span>
              <Check size={14} aria-hidden="true" /> Evidence and annotations
            </span>
          </div>
        </div>
      </aside>

      <main className="helixa-auth-main">
        <div className="helixa-auth-topbar">
          <Link to="/" className="helixa-back-link">
            <ArrowLeft size={16} aria-hidden="true" /> Back to Helixa
          </Link>
          <div className="helixa-mode-pill" role="navigation" aria-label="Authentication mode">
            <Link to="/login" className={!register ? 'is-active' : undefined}>
              Log in
            </Link>
            <Link to="/register" className={register ? 'is-active' : undefined}>
              Sign up
            </Link>
          </div>
        </div>

        <div className="helixa-auth-form-wrap">
          <span className="helixa-auth-tag">
            <LockKeyhole size={14} aria-hidden="true" /> Your research workspace
          </span>
          <h2>{register ? 'Create your account.' : 'Welcome back.'}</h2>
          <p className="helixa-auth-subtitle">
            {register
              ? 'Create your account to start analyzing genomic data and clinical evidence.'
              : 'Sign in to pick up where your research left off.'}
          </p>

          <ErrorNotice error={error} />

          <form className="helixa-auth-form" onSubmit={submit}>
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
              <div className="helixa-password-input">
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
                  {showPassword ? <EyeOff size={18} aria-hidden="true" /> : <Eye size={18} aria-hidden="true" />}
                </button>
              </div>
            </label>
            <button type="submit" disabled={busy} className="helixa-auth-submit">
              {busy && <LoaderCircle className="spin" size={16} aria-hidden="true" />}
              {register ? 'Create account' : 'Sign in'}
              <span className="helixa-auth-submit-icon" aria-hidden="true">
                <ArrowRight size={16} strokeWidth={1.5} />
              </span>
            </button>
          </form>

          {GOOGLE_CLIENT_ID && <>
            <div className="helixa-auth-divider" aria-hidden="true"><span>or</span></div>
            <div className="helixa-google-wrap" aria-busy={busy}>
              <div ref={googleButtonRef} className="helixa-google-gsi" data-ready={googleStatus === 'ready'} inert={busy} />
              {googleStatus === 'loading' && <div className="helixa-google-loading" role="status"><LoaderCircle className="spin" size={16}/>Loading Google sign-in…</div>}
              {googleStatus === 'unavailable' && <div className="helixa-google-unavailable" role="status">
                <p>Google sign-in is temporarily unavailable. You can continue with your email.</p>
                <button type="button" onClick={() => { setGoogleStatus('loading'); setGoogleAttempt(value => value + 1); }}>Try Google again</button>
              </div>}
            </div>
          </>}

          <p className="helixa-auth-switch">
            {register ? 'Already have an account?' : 'New to Helixa?'}{' '}
            <Link to={register ? '/login' : '/register'}>{register ? 'Sign in' : 'Create an account'}</Link>
          </p>

          <div className="helixa-auth-disclaimer">
            An authenticated research environment.
            <br />
            Use synthetic or permitted public research data.
          </div>
        </div>

        <div className="helixa-auth-bottom">
          <span>Built for exploration. Grounded in evidence.</span>
          <span>© 2026 Helixa</span>
        </div>
      </main>
    </div>
  );
}
