import { verifyStaffCredentials } from './staff-session.js?v=4';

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

form.addEventListener('submit', event => {
  event.preventDefault();
  if (submit.disabled) return;
  const raw = username.value.trim();
  if (!raw) {
    error.textContent = 'Enter your staff username.';
    error.hidden = false;
    return;
  }
  submit.disabled = true;
  submit.textContent = 'Signing in…';
  error.hidden = true;

  if (verifyStaffCredentials(role, raw, password.value)) {
    window.location.replace(role + '.html');
    return;
  }

  error.textContent = 'Invalid username or password.';
  error.hidden = false;
  submit.disabled = false;
  submit.textContent = idleLabel;
});
