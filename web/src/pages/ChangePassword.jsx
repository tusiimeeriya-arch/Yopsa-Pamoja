import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../auth.jsx';
import { post } from '../api.js';

export default function ChangePassword() {
  const { user, loadMe, logout } = useAuth();
  const navigate = useNavigate();
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [confirm, setConfirm] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const submit = async (e) => {
    e.preventDefault();
    setError('');
    if (next !== confirm) { setError('The two new passwords do not match.'); return; }
    setBusy(true);
    try {
      await post('/auth/password', { currentPassword: current, newPassword: next });
      await loadMe();
      navigate('/', { replace: true });
    } catch (err) { setError(err.message || 'Could not change the password.'); }
    finally { setBusy(false); }
  };

  return (
    <div className="login-wrap">
      <div style={{ width: 'min(430px, 100%)' }}>
        <div className="login-card">
          <img className="login-logo" src="/brand/logo.png" alt="Yopsa Microfinance" />
          <h1 className="login-title">Set a new password</h1>
          <p className="login-sub">Your account was created with a temporary password. Choose your own to continue.</p>
          <form onSubmit={submit} noValidate>
            <div className="field">
              <label className="label" htmlFor="current-password">Current password</label>
              <input id="current-password" className="input" type="password" autoComplete="current-password" value={current} onChange={(e) => setCurrent(e.target.value)} required />
            </div>
            <div className="field">
              <label className="label" htmlFor="new-password">New password</label>
              <input id="new-password" className="input" type="password" autoComplete="new-password" value={next} onChange={(e) => setNext(e.target.value)} required />
              <span className="hint">At least 12 characters with upper case, lower case, a digit and a symbol.</span>
            </div>
            <div className="field">
              <label className="label" htmlFor="confirm-password">Confirm new password</label>
              <input id="confirm-password" className="input" type="password" autoComplete="new-password" value={confirm} onChange={(e) => setConfirm(e.target.value)} required />
            </div>
            {error && <div className="alert danger" role="alert">{error}</div>}
            <button className="btn btn-block" disabled={busy}>{busy ? 'Saving…' : 'Set new password'}</button>
          </form>
          <div className="row between mt-2">
            <span className="small muted">Signed in as {user?.email}</span>
            <button className="link-btn" type="button" onClick={async () => { await logout(); navigate('/login'); }}>Sign out</button>
          </div>
        </div>
      </div>
    </div>
  );
}
