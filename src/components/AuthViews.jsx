import React from 'react';
import { ShieldCheck, ChevronRight, CheckCircle2 } from 'lucide-react';

export function PasswordSetupView({
  newPassword,
  setNewPassword,
  confirmPassword,
  setConfirmPassword,
  authBusy,
  authError,
  onSubmit,
  onSignOut
}) {
  return (
    <div className="login-wrap">
      <div className="login-art">
        <div className="brand-mark">GS<span>+</span>VA</div>
        <div className="art-copy">
          <div className="eyebrow">SECURE ACCOUNT ACTIVATION</div>
          <h1>Your account.<br />Your workspace.<br /><em>Your access.</em></h1>
          <p>Complete your account setup to access your assigned institution.</p>
        </div>
        <div className="art-orb orb-one" />
        <div className="art-orb orb-two" />
      </div>
      <div className="login-panel">
        <div className="login-top">
          <div className="brand-mark dark">GS<span>+</span>VA</div>
          <span className="secure"><ShieldCheck size={14} /> ACCOUNT SETUP</span>
        </div>
        <form className="login-form" onSubmit={onSubmit}>
          <div className="eyebrow blue">WELCOME</div>
          <h2>Create your password</h2>
          <p className="muted">Choose a personal password (at least 10 characters) before entering your workspace.</p>
          <label>New password</label>
          <input type="password" autoComplete="new-password" value={newPassword} onChange={e => setNewPassword(e.target.value)} placeholder="At least 10 characters" />
          <label>Confirm password</label>
          <input type="password" autoComplete="new-password" value={confirmPassword} onChange={e => setConfirmPassword(e.target.value)} placeholder="Enter your password again" />
          <button type="submit" className="primary full" disabled={authBusy || newPassword.length < 10 || !confirmPassword}>
            {authBusy ? 'Saving password…' : 'Save personal password'} <ChevronRight size={17} />
          </button>
          <button type="button" className="secondary full" style={{ marginTop: 8 }} onClick={onSignOut} disabled={authBusy}>
            Sign out
          </button>
          {authError && <div className="auth-error">{authError}</div>}
          <div className="demo-note"><ShieldCheck size={15} /> Your account is protected by secure authentication.</div>
        </form>
        <div className="login-bottom">© 2026 Education Management System</div>
      </div>
    </div>
  );
}

export function LoginView({
  forgotMode,
  setForgotMode,
  email,
  setEmail,
  password,
  setPassword,
  authBusy,
  authError,
  authNotice,
  setAuthError,
  setAuthNotice,
  emailInputRef,
  passwordInputRef,
  onSignIn,
  onRequestReset
}) {
  return (
    <div className="login-wrap">
      <div className="login-art">
        <div className="brand-mark">GS<span>+</span>VA</div>
        <div className="art-copy">
          <div className="eyebrow">EDUCATION MANAGEMENT PLATFORM</div>
          <h1>One platform.<br />Two institutions.<br /><em>Complete control.</em></h1>
          <p>A unified workspace for Good Shepherd International School and Victorian Academy.</p>
          <div className="art-foot"><ShieldCheck size={17} /> Secure role-based access <span>•</span> Built for education</div>
        </div>
        <div className="art-orb orb-one" />
        <div className="art-orb orb-two" />
      </div>
      <div className="login-panel">
        <div className="login-top">
          <div className="brand-mark dark">GS<span>+</span>VA</div>
          <span className="secure"><ShieldCheck size={14} /> SECURE LOGIN</span>
        </div>
        {forgotMode ? (
          <form className="login-form" onSubmit={onRequestReset}>
            <div className="eyebrow blue">ACCOUNT RECOVERY</div>
            <h2>Reset your password</h2>
            <p className="muted">Enter your registered email address to receive a password recovery link.</p>
            <label>Email address</label>
            <input type="email" value={email} onChange={e => setEmail(e.target.value)} placeholder="Enter your email" />
            <div className="login-row">
              <span />
              <a href="#login" onClick={e => { e.preventDefault(); setForgotMode(false); setAuthError(''); setAuthNotice(''); }}>Back to sign in</a>
            </div>
            <button type="submit" className="primary full" disabled={authBusy || !email}>
              {authBusy ? 'Sending link…' : 'Send reset link'} <ChevronRight size={17} />
            </button>
            {authNotice && <div className="notice success" style={{ marginTop: 12 }}><CheckCircle2 size={15} /> {authNotice}</div>}
            {authError && <div className="auth-error">{authError}</div>}
            <div className="demo-note"><ShieldCheck size={15} /> Recovery links expire automatically · Supabase Auth</div>
          </form>
        ) : (
          <form className="login-form" onSubmit={onSignIn} noValidate>
            <div className="eyebrow blue">WELCOME BACK</div>
            <h2>Sign in to your workspace</h2>
            <p className="muted">Enter your account details to continue.</p>
            <label htmlFor="login-email">Email address</label>
            <input id="login-email" ref={emailInputRef} type="email" autoComplete="username" inputMode="email" required enterKeyHint="next" value={email} onChange={e => setEmail(e.target.value)} placeholder="Enter your email" />
            <label htmlFor="login-password">Password</label>
            <input id="login-password" ref={passwordInputRef} type="password" required autoComplete="current-password" enterKeyHint="go" value={password} onChange={e => setPassword(e.target.value)} placeholder="Enter your password" />
            <div className="login-row">
              <span className="session-note">Secure session · Sign out on shared devices</span>
              <a href="#forgot" onClick={e => { e.preventDefault(); setForgotMode(true); setAuthError(''); setAuthNotice(''); }}>Forgot password?</a>
            </div>
            <button type="submit" className="primary full" disabled={authBusy || !email.trim() || !password}>
              {authBusy ? 'Signing in…' : 'Sign in'} <ChevronRight size={17} />
            </button>
            {authError && <div className="auth-error">{authError}</div>}
            <div className="demo-note"><ShieldCheck size={15} /> Secure sign-in · Supabase Auth</div>
          </form>
        )}
        <div className="login-bottom">© 2026 Education Management System <span>Privacy · Support</span></div>
      </div>
    </div>
  );
}
