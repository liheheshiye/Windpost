// Wake — task rewards (sign-in, deliveries, treasures). Local guest ledger; syncs when Pi is signed in.
import { COURIER } from './courier.js';

export const WAKE = {
  SIGN_IN: 10,
  STREAK_DAYS: 7,
  STREAK_BONUS: 0.05,     // +5% per streak day on sign-in, capped at STREAK_DAYS
  DELIVERY: 15,
  DELIVERY_LONG: 10,      // added when the leg from the previous pad is a good flight
  TREASURE: 50,
  DAILY_DELIVERIES: 20,
};

const BALANCE_KEY = 'wakePoints.v1';
const STATE_KEY = 'wakeState.v1';

function todayKey(d = new Date()) {
  const y = d.getFullYear(), m = d.getMonth() + 1, day = d.getDate();
  return `${y}-${String(m).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

function yesterdayKey() {
  const d = new Date();
  d.setDate(d.getDate() - 1);
  return todayKey(d);
}

function defaultState() {
  return {
    day: todayKey(),
    streak: 0,
    signedIn: false,
    deliveriesToday: 0,
    treasureWake: [],
  };
}

export class WakeLedger {
  constructor(store, hud) {
    this.store = store;
    this.hud = hud;
    this.pi = null;
    this._syncT = 0;
    this.balance = Math.max(0, Number(store.get(BALANCE_KEY, 0)) || 0);
    this.state = { ...defaultState(), ...store.get(STATE_KEY, null) };
    this._mount();
    this._rollDay();
    this._show();
  }

  bindPi(piSession) {
    this.pi = piSession;
  }

  snapshot() {
    return { balance: this.balance, state: { ...this.state, treasureWake: [...(this.state.treasureWake || [])] } };
  }

  /** Replace balance/state from the server after Pi sign-in or pull. */
  applyRemote(wake) {
    if (!wake) return;
    this._rollDay();
    if (typeof wake.balance === 'number') this.balance = Math.max(0, wake.balance);
    if (wake.state && typeof wake.state === 'object') {
      this.state = { ...defaultState(), ...wake.state, treasureWake: [...(wake.state.treasureWake || [])] };
    }
    this._persistLocal();
    this._show(true);
  }

  _mount() {
    const tl = document.querySelector('#hud .hud-tl');
    if (!tl) return;
    this.el = document.createElement('div');
    this.el.className = 'wake-balance';
    this.el.title = 'Wake · task rewards (syncs when signed in with Pi)';
    this.el.innerHTML = '<span class="wake-mark"></span><span class="wake-n">0</span><span class="wake-label">Wake</span>';
    const treasures = tl.querySelector('.treasures');
    if (treasures) tl.insertBefore(this.el, treasures);
    else tl.appendChild(this.el);
    this.el.hidden = false;
  }

  _persistLocal() {
    this.store.set(BALANCE_KEY, this.balance);
    this.store.set(STATE_KEY, this.state);
  }

  _persist() {
    this._persistLocal();
    if (!this.pi?.bound) return;
    clearTimeout(this._syncT);
    this._syncT = setTimeout(() => {
      this.pi.pushWake(this.snapshot()).catch(() => {});
    }, 2000);
  }

  _rollDay() {
    const t = todayKey();
    if (this.state.day === t) return;
    const kept = this.state.day === yesterdayKey() && this.state.signedIn;
    if (!kept) this.state.streak = 0;
    this.state.day = t;
    this.state.signedIn = false;
    this.state.deliveriesToday = 0;
    this._persist();
  }

  _add(amount, { card, toast } = {}) {
    if (!amount || amount <= 0) return 0;
    this.balance += amount;
    this._persist();
    this._show(true);
    const line = `+${amount} Wake`;
    if (card && this.hud) this.hud.card(card.kicker, card.name, card.sub ? `${card.sub} · ${line}` : line, card.seconds ?? 4.2);
    else if (toast && this.gameToast) this.gameToast(toast);
    return amount;
  }

  /** Wire from main once game.toast exists. */
  bindToast(fn) {
    this.gameToast = fn;
  }

  _show(bump = false) {
    if (!this.el) return;
    const n = this.el.querySelector('.wake-n');
    if (n) n.textContent = this.balance;
    if (bump) {
      this.el.classList.remove('bump');
      void this.el.offsetWidth;
      this.el.classList.add('bump');
    }
  }

  /** First take-off of the local day. */
  trySignIn() {
    this._rollDay();
    if (this.state.signedIn) return 0;
    this.state.signedIn = true;
    this.state.streak = (this.state.streak || 0) + 1;
    const bonus = 1 + Math.min(this.state.streak, WAKE.STREAK_DAYS) * WAKE.STREAK_BONUS;
    const amount = Math.round(WAKE.SIGN_IN * bonus);
    this._persist();
    const sub = this.state.streak > 1 ? `day ${this.state.streak} on the wind` : 'the island remembers you';
    return this._add(amount, {
      card: { kicker: 'morning wake', name: 'Signed in', sub, seconds: 3.8 },
    });
  }

  /**
   * @param {object|null} fromPad previous delivery pad (for leg length)
   * @param {object} toPad pad just delivered to
   */
  rewardDelivery(fromPad, toPad) {
    this._rollDay();
    if (this.state.deliveriesToday >= WAKE.DAILY_DELIVERIES) return 0;
    let amount = WAKE.DELIVERY;
    if (fromPad && toPad) {
      const dx = toPad.pos.x - fromPad.pos.x, dz = toPad.pos.z - fromPad.pos.z;
      if (Math.hypot(dx, dz) >= COURIER.GOOD) amount += WAKE.DELIVERY_LONG;
    }
    this.state.deliveriesToday++;
    this.balance += amount;
    this._persist();
    this._show(true);
    return amount;
  }

  /** Human line for the delivery card footer. */
  deliveryNote(amount) {
    if (!amount) {
      if (this.state.deliveriesToday >= WAKE.DAILY_DELIVERIES) return 'daily Wake cap reached · still fly';
      return '';
    }
    const left = WAKE.DAILY_DELIVERIES - this.state.deliveriesToday;
    const cap = left <= 3 && left >= 0 ? ` · ${left} scored left today` : '';
    return `+${amount} Wake${cap}`;
  }

  /** Once per treasure id. */
  rewardTreasure(id) {
    if (!id) return 0;
    const got = this.state.treasureWake;
    if (got.includes(id)) return 0;
    got.push(id);
    this._persist();
    return this._add(WAKE.TREASURE, {
      card: { kicker: 'wake earned', name: `${WAKE.TREASURE} Wake`, sub: 'treasure found', seconds: 3.2 },
    });
  }
}