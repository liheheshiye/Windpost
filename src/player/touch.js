// Touch: a floating stick under the left thumb, a drag anywhere on the right to look around, and
// thumb buttons on the right edge, in the manner of mobile flying games. It feeds Input the same
// turn / pitch / boost / brake and edge presses the keyboard does, so nothing downstream knows.
const R = 62;               // px: how far the knob travels from where the thumb came down
const DEAD = 0.08;
const LOOK = 0.0062;        // rad per px of look-drag
const RECENTER = 1.8;       // 1/s: the view swings back behind her once the right thumb lifts
const LEFT = 0.45;          // fraction of the width that belongs to the stick

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const capture = (el, id) => { try { el.setPointerCapture(id); } catch { /* the pointer is already gone */ } };

export function isTouch(params = new URLSearchParams(location.search)) {
  if (params.has('touch')) return true;
  if (params.has('notouch')) return false;
  return navigator.maxTouchPoints > 0 && !!window.matchMedia?.('(pointer: coarse)').matches;
}

const ICON = {
  cam: '<svg viewBox="0 0 24 24"><path d="M4 8h3l2-2h6l2 2h3v11H4z" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"/><circle cx="12" cy="13" r="3.4" fill="none" stroke="currentColor" stroke-width="1.7"/></svg>',
  book: '<svg viewBox="0 0 24 24"><path d="M5 4h10a3 3 0 0 1 3 3v13H8a3 3 0 0 1-3-3z" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"/><path d="M5 17a3 3 0 0 1 3-3h10" fill="none" stroke="currentColor" stroke-width="1.7"/></svg>',
  sound: '<svg viewBox="0 0 24 24"><path d="M4 9h4l5-4v14l-5-4H4z" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"/><path d="M16.5 8.5a5 5 0 0 1 0 7" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/></svg>',
};

export class TouchControls {
  constructor(game) {
    this.game = game;
    this.stick = null;          // { id, x0, y0 }
    this.look = null;           // { id, x, y }
    this.action = null;         // 'land' | 'takeoff' | null
    this._build();
  }

  _build() {
    const root = (this.root = document.createElement('div'));
    root.id = 'touch';
    root.hidden = true;
    root.innerHTML = `
      <div class="t-stick"><div class="t-knob"></div></div>
      <div class="t-top">
        <button type="button" class="t-icon" data-k="cam" aria-label="camera">${ICON.cam}</button>
        <button type="button" class="t-icon" data-k="journal" aria-label="journal">${ICON.book}</button>
        <button type="button" class="t-icon" data-k="mute" aria-label="sound">${ICON.sound}</button>
      </div>
      <div class="t-pad">
        <button type="button" class="t-btn t-flip" data-k="flip" hidden>flip</button>
        <button type="button" class="t-btn t-act" data-k="act" hidden></button>
        <button type="button" class="t-btn t-brake" data-k="brake">ease</button>
        <button type="button" class="t-btn t-boost" data-k="boost">gust</button>
      </div>
      <div class="t-turn">turn your phone sideways to fly</div>`;
    document.body.appendChild(root);
    this.base = root.querySelector('.t-stick');
    this.knob = root.querySelector('.t-knob');
    this.btn = Object.fromEntries([...root.querySelectorAll('[data-k]')].map((b) => [b.dataset.k, b]));

    root.addEventListener('pointerdown', (e) => this._down(e));
    root.addEventListener('pointermove', (e) => this._move(e));
    root.addEventListener('pointerup', (e) => this._up(e));
    root.addEventListener('pointercancel', (e) => this._up(e));
    root.addEventListener('contextmenu', (e) => e.preventDefault());

    for (const [k, b] of Object.entries(this.btn)) {
      b.addEventListener('pointerdown', (e) => {
        e.stopPropagation();
        e.preventDefault();
        capture(b, e.pointerId);
        b.classList.add('on');
        this._press(k, true, e.timeStamp);
      });
      const off = (e) => {
        e.stopPropagation();
        b.classList.remove('on');
        this._press(k, false, e.timeStamp);
      };
      b.addEventListener('pointerup', off);
      b.addEventListener('pointercancel', off);
    }
  }

  get input() { return this.game.input; }

  _press(k, on, t) {
    const inp = this.input, g = this.game;
    if (!inp) return;
    const T = inp.touch;
    switch (k) {
      case 'boost': T.boost = on; break;
      case 'brake':
        T.brake = on;
        if (on) { inp.pressed.add('Space'); inp.tapBrake(t); }
        break;
      case 'act':
        if (!on) break;
        if (this.action === 'land') inp.pressed.add('Space2');
        else if (this.action === 'takeoff') inp.pressed.add('Space');
        break;
      case 'flip': if (on) inp.pressed.add('KeyQ'); break;
      case 'cam': if (on) inp.pressed.add('KeyC'); break;
      case 'mute': if (on) inp.pressed.add('KeyM'); break;
      case 'journal': {
        const j = g.places?.journal;
        if (on && j && (j.open || j.canOpen())) j.toggle();
        break;
      }
    }
  }

  _down(e) {
    if (!this._live()) return;
    e.preventDefault();
    if (e.clientX < window.innerWidth * LEFT) {
      if (this.stick) return;
      this.stick = { id: e.pointerId, x0: e.clientX, y0: e.clientY };
      this.base.style.transform = `translate(${e.clientX}px, ${e.clientY}px)`;
      this.knob.style.transform = 'translate(0px, 0px)';
      this.base.classList.add('on');
    } else {
      if (this.look) return;
      this.look = { id: e.pointerId, x: e.clientX, y: e.clientY };
    }
    capture(this.root, e.pointerId);
  }

  _move(e) {
    const s = this.stick, l = this.look, T = this.input?.touch;
    if (!T) return;
    if (s && e.pointerId === s.id) {
      let dx = e.clientX - s.x0, dy = e.clientY - s.y0;
      const d = Math.hypot(dx, dy);
      if (d > R) { dx *= R / d; dy *= R / d; }
      this.knob.style.transform = `translate(${dx}px, ${dy}px)`;
      const shape = (v) => { const a = Math.abs(v); return a < DEAD ? 0 : Math.sign(v) * ((a - DEAD) / (1 - DEAD)) ** 1.3; };
      T.x = shape(dx / R);
      T.y = shape(-dy / R);          // thumb up: climb
    } else if (l && e.pointerId === l.id) {
      const c = this.game.chase;
      if (c) {
        c.orbit = clamp(c.orbit + (e.clientX - l.x) * LOOK, -Math.PI, Math.PI);
        c.orbitPitch = clamp(c.orbitPitch - (e.clientY - l.y) * LOOK * 0.6, -0.45, 0.4);
      }
      l.x = e.clientX; l.y = e.clientY;
    }
  }

  _up(e) {
    const T = this.input?.touch;
    if (this.stick && e.pointerId === this.stick.id) {
      this.stick = null;
      this.base.classList.remove('on');
      if (T) { T.x = 0; T.y = 0; }
    }
    if (this.look && e.pointerId === this.look.id) this.look = null;
  }

  _live() {
    const g = this.game;
    return g.state === 'play' && !g.places?.journal?.open;
  }

  /** The contextual thumb button: 'land' by a pad, 'takeoff' once down, null otherwise. */
  setAction(kind) {
    if (kind === this.action) return;
    this.action = kind;
    const b = this.btn.act;
    b.hidden = !kind;
    b.textContent = kind === 'land' ? 'land' : kind === 'takeoff' ? 'take off' : '';
  }

  update(dt) {
    const g = this.game, live = this._live();
    this.root.hidden = g.state !== 'play';
    this.root.classList.toggle('away', !live);
    if (!live && (this.stick || this.look)) this._release();
    this.btn.flip.hidden = !g.gameplay?.trick?.unlocked;
    // the view drifts back behind her when the right thumb is off the glass
    const c = g.chase;
    if (c && g.state === 'play' && !this.look) {
      const k = Math.exp(-dt * RECENTER);
      c.orbit *= k;
      c.orbitPitch *= k;
    }
  }

  _release() {
    const T = this.input?.touch;
    this.stick = null;
    this.look = null;
    this.base.classList.remove('on');
    if (T) { T.x = 0; T.y = 0; T.boost = false; T.brake = false; }
    for (const b of Object.values(this.btn)) b.classList.remove('on');
  }
}
