import { auth } from './firebase-config.js?v=3';
import { getStaffRole } from './staff-session.js?v=3';
import { signInWithEmailAndPassword, signOut } from 'https://www.gstatic.com/firebasejs/10.8.0/firebase-auth.js';

const role = document.body.dataset.role;
const form = document.getElementById('staff-login');
const username = document.getElementById('username');
const password = document.getElementById('password');
const toggle = document.getElementById('show-password');
const submit = document.getElementById('sign-in');
const error = document.getElementById('login-error');
const idleLabel = submit.textContent;

toggle.addEventListener('click', () => {
  const visible = password.type === 'password';
  password.type = visible ? 'text' : 'password';
  toggle.textContent = visible ? 'Hide' : 'Show';
  toggle.setAttribute('aria-pressed', String(visible));
});

form.addEventListener('submit', async event => {
  event.preventDefault();
  if (submit.disabled) return;
  const raw = username.value.trim().toLowerCase();
  if (!raw) {
    error.textContent = 'Enter your staff username or email.';
    error.hidden = false;
    return;
  }
  const email = raw.includes('@') ? raw : `${raw}@farm2buy.in`;
  submit.disabled = true;
  submit.textContent = 'Signing in…';
  error.hidden = true;
  try {
    const { user } = await signInWithEmailAndPassword(auth, email, password.value);
    if (await getStaffRole(user) !== role) {
      error.textContent = 'This account does not have access to this portal.';
      await signOut(auth);
      error.hidden = false;
      return;
    }
    window.location.replace(role + '.html');
  } catch (failure) {
    console.error('Staff login error:', failure.code, failure.message);
    if (auth.currentUser) await signOut(auth).catch(() => {});
    if (failure.code === 'auth/too-many-requests') {
      error.textContent = 'Too many attempts. Please try again later.';
    } else if (failure.code === 'auth/operation-not-allowed') {
      error.textContent = 'Email/Password sign-in is disabled in Firebase Authentication (auth/operation-not-allowed).';
    } else if (['auth/invalid-credential', 'auth/user-not-found', 'auth/wrong-password'].includes(failure.code)) {
      error.textContent = `Invalid username/email or password for ${email} (${failure.code}).`;
    } else {
      error.textContent = `Unable to sign in (${failure.code || 'unknown-error'}).`;
    }
    error.hidden = false;
  } finally {
    submit.disabled = false;
    submit.textContent = idleLabel;
  }
});
