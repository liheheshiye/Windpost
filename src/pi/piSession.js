// Pi Browser login: authenticate, verify on the server, then sync Wake to the Pioneer account.
const API = '/api';

export function piAvailable() {
  return typeof window !== 'undefined' && !!window.Pi;
}

export class PiSession {
  constructor(game, params = new URLSearchParams(location.search)) {
    this.game = game;
    this.params = params;
    this.sandbox = params.has('pisandbox') || params.get('pi') === 'sandbox'
      || /^(localhost|127\.0\.0\.1|\[::1\])$/.test(location.hostname);
    this.user = null;
    this.token = null;
    this._inited = false;
    this._el = null;
    this._btn = null;
    this._label = null;
  }

  get bound() {
    return !!(this.token && this.user?.uid);
  }

  authHeaders() {
    return this.token ? { Authorization: `Bearer ${this.token}`, 'Content-Type': 'application/json' } : { 'Content-Type': 'application/json' };
  }

  mount() {
    const slot = document.getElementById('piAuthSlot');
    if (!slot || this._el) return;
    this._el = slot;
    slot.hidden = false;
    slot.innerHTML = '<button type="button" id="piSignIn" hidden>Continue as Pioneer</button><p class="pi-user" id="piUser" hidden></p>';
    this._btn = document.getElementById('piSignIn');
    this._label = document.getElementById('piUser');
    this._btn?.addEventListener('click', () => this.signIn().catch((e) => this.game.toast?.(e.message || 'Pi sign-in failed')));
    this._refreshUi();
  }

  _refreshUi() {
    if (!this._el) return;
    if (!piAvailable()) { this._el.hidden = true; return; }
    this._el.hidden = false;
    if (!this._btn || !this._label) return;
    if (this.user?.username) {
      this._btn.hidden = true;
      this._label.hidden = false;
      this._label.textContent = `@${this.user.username}`;
    } else {
      this._btn.hidden = false;
      this._label.hidden = true;
    }
  }

  async init() {
    if (!piAvailable() || this._inited) return false;
    await window.Pi.init({ version: '2.0', sandbox: this.sandbox });
    this._inited = true;
    this.mount();
    this._refreshUi();
    return true;
  }

  async signIn() {
    if (!piAvailable()) throw new Error('Open in Pi Browser to sign in');
    if (!this._inited) await this.init();
    if (this._btn) this._btn.disabled = true;
    try {
      const { user, accessToken } = await window.Pi.authenticate(['username'], () => {});
      const local = this.game.gameplay?.wakePoints?.snapshot?.() ?? null;
      const res = await fetch(`${API}/auth/verify`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ accessToken, local, sandbox: this.sandbox }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || `Sign-in failed (${res.status})`);
      this.user = { uid: data.uid, username: data.username || user.username };
      this.token = data.token;
      this._save();
      this.game.gameplay?.wakePoints?.applyRemote?.(data.wake);
      this._refreshUi();
      this.game.toast?.(this.user.username ? `Signed in as @${this.user.username}` : 'Signed in with Pi');
      return this.user;
    } finally {
      if (this._btn) this._btn.disabled = false;
    }
  }

  /** Pull the server ledger (after sign-in or on demand). */
  async pullWake() {
    if (!this.bound) return null;
    const res = await fetch(`${API}/wake`, { headers: this.authHeaders() });
    if (!res.ok) return null;
    const data = await res.json();
    if (data.wake) this.game.gameplay?.wakePoints?.applyRemote?.(data.wake);
    return data.wake;
  }

  async pushWake(snapshot) {
    if (!this.bound || !snapshot) return;
    await fetch(`${API}/wake`, { method: 'PUT', headers: this.authHeaders(), body: JSON.stringify(snapshot) });
  }

  _save() {
    if (!this.token || !this.user?.uid) return;
    try {
      sessionStorage.setItem('petalwake.piSession.v1', JSON.stringify({ token: this.token, uid: this.user.uid, username: this.user.username }));
    } catch { /* private window */ }
  }

  /** Reuse a prior sign-in this visit without opening Pi again. */
  async restore() {
    let raw;
    try { raw = sessionStorage.getItem('petalwake.piSession.v1'); } catch { return false; }
    if (!raw) return false;
    let saved;
    try { saved = JSON.parse(raw); } catch { return false; }
    if (!saved?.token || !saved?.uid) return false;
    this.token = saved.token;
    this.user = { uid: saved.uid, username: saved.username || null };
    this.mount();
    const wake = await this.pullWake();
    if (!wake && !(await fetch(`${API}/wake`, { headers: this.authHeaders() }).then((r) => r.ok))) {
      this.token = null;
      this.user = null;
      try { sessionStorage.removeItem('petalwake.piSession.v1'); } catch { /* */ }
      this._refreshUi();
      return false;
    }
    this._refreshUi();
    return true;
  }
}