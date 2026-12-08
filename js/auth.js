// Quiet sign-in: each phone gets its own anonymous Firebase account (no screen,
// no password), so firestore.rules can tell phones apart. Talks to Firebase's
// sign-in REST API directly (no SDK, to keep the page light).
//
// The account lives in this phone's storage. If that's ever cleared, the phone
// gets a new account and joins again with the family code, as before.
import { FIREBASE } from './config.js?v=202612082124';

const LOCAL = typeof location !== 'undefined' && ['localhost', '127.0.0.1'].includes(location.hostname);
// Locally (tests), the mock server in tests/ answers instead.
const SIGN_UP = LOCAL ? `${location.origin}/__mock/auth/signUp` : 'https://identitytoolkit.googleapis.com/v1/accounts:signUp';
const REFRESH = LOCAL ? `${location.origin}/__mock/auth/token` : 'https://securetoken.googleapis.com/v1/token';
const KEY = 'ds.auth'; // { uid, refresh }
export const JOINED = 'ds.joined'; // this account has joined with the family code

const read = () => { try { return JSON.parse(localStorage.getItem(KEY)); } catch { return null; } };
const write = (v) => { try { localStorage.setItem(KEY, JSON.stringify(v)); } catch { /* private mode: signs in again next visit */ } };

export class AuthError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

let idToken = null;
let expires = 0;
let pending = null;

async function post(url, body, form = false) {
  let res;
  try {
    res = await fetch(`${url}?key=${FIREBASE.apiKey}`, {
      method: 'POST',
      headers: { 'Content-Type': form ? 'application/x-www-form-urlencoded' : 'application/json' },
      body: form ? new URLSearchParams(body) : JSON.stringify(body),
    });
  } catch {
    throw new AuthError(0, 'Network error');
  }
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new AuthError(res.status, json.error?.message ?? res.statusText);
  return json;
}

async function signUp() {
  const r = await post(SIGN_UP, { returnSecureToken: true });
  write({ uid: r.localId, refresh: r.refreshToken });
  try { localStorage.removeItem(JOINED); } catch { /* ignore */ } // a new account hasn't joined yet
  return { token: r.idToken, ttl: Number(r.expiresIn) };
}

async function refresh(saved) {
  try {
    const r = await post(REFRESH, { grant_type: 'refresh_token', refresh_token: saved.refresh }, true);
    write({ uid: r.user_id, refresh: r.refresh_token });
    return { token: r.id_token, ttl: Number(r.expires_in) };
  } catch (e) {
    if (e.status === 0) throw e; // offline: keep the account, try again later
    return signUp(); // the account is gone or its token was revoked
  }
}

/** A current sign-in token, signing in first if this phone hasn't yet. */
export async function token() {
  if (idToken && Date.now() < expires - 60_000) return idToken;
  pending ??= (async () => {
    try {
      const saved = read();
      const { token: t, ttl } = saved?.refresh ? await refresh(saved) : await signUp();
      idToken = t;
      expires = Date.now() + (ttl || 3600) * 1000;
      return t;
    } finally {
      pending = null;
    }
  })();
  return pending;
}

/** Forget the current token (the database refused it); the next call gets a fresh one. */
export function dropToken() { idToken = null; expires = 0; }

/** This phone's account id, after token() has run once. */
export function uid() { return read()?.uid ?? null; }
