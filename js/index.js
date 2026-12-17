import { verifyStaffCredentials } from './staff-session.js?v=4';

const role = document.body.dataset.role;
const form = document.getElementById('staff-login');
const username = document.getElementById('username');
const password = document.getElementById('password');
const toggle = document.getElementById('show-password');
const submit = document.getElementById('sign-in');
const error = document.getElementById('login-error');
const submitLabel = submit.querySelector('span') || submit;
const toggleLabel = toggle.querySelector('span') || toggle;
const eyeOpen = toggle.querySelector('.eye-open');
const eyeClosed = toggle.querySelector('.eye-closed');
const idleLabel = submitLabel.textContent;

toggle.addEventListener('click', () => {
  const visible = password.type === 'password';
  password.type = visible ? 'text' : 'password';
  toggleLabel.textContent = visible ? 'Hide' : 'Show';
  if (eyeOpen) eyeOpen.hidden = visible;
  if (eyeClosed) eyeClosed.hidden = !visible;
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
  submitLabel.textContent = 'Signing in…';
  error.hidden = true;

  if (verifyStaffCredentials(role, raw, password.value)) {
    window.location.replace(role + '.html');
    return;
  }

  error.textContent = 'Invalid username or password.';
  error.hidden = false;
  submit.disabled = false;
  submitLabel.textContent = idleLabel;
});
