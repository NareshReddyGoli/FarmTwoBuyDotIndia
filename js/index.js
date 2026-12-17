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
  const name = username.value.trim().toLowerCase().split('@')[0];
  if (!name) {
    error.textContent = 'Enter your staff username.';
    error.hidden = false;
    return;
  }
  submit.disabled = true;
  submit.textContent = 'Signing in…';
  error.hidden = true;
  try {
    const { user } = await signInWithEmailAndPassword(auth, name + '@farm2buy.in', password.value);
    if (await getStaffRole(user) !== role) {
      error.textContent = 'This account does not have access to this portal.';
      await signOut(auth);
      error.hidden = false;
      return;
    }
    window.location.replace(role + '.html');
  } catch (failure) {
    if (auth.currentUser) await signOut(auth).catch(() => {});
    error.textContent = failure.code === 'auth/too-many-requests'
      ? 'Too many attempts. Please try again later.'
      : 'Unable to sign in. Check your details and connection, then try again.';
    error.hidden = false;
  } finally {
    submit.disabled = false;
    submit.textContent = idleLabel;
  }
});
