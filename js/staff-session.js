const STAFF_STORAGE_KEY = 'staffRole';

const STAFF_CREDENTIALS = {
  admin:  { username: 'poojan', password: 'poojan830' },
  worker: { username: 'worker', password: 'worker321' },
};

export function verifyStaffCredentials(role, rawUsername, password) {
  const account = STAFF_CREDENTIALS[role];
  if (!account) return false;
  const normalized = String(rawUsername ?? '').trim().toLowerCase().split('@')[0];
  if (normalized === account.username && password === account.password) {
    sessionStorage.setItem(STAFF_STORAGE_KEY, role);
    return true;
  }
  return false;
}

export async function getStaffRole() {
  const role = sessionStorage.getItem(STAFF_STORAGE_KEY);
  return role === 'admin' || role === 'worker' ? role : null;
}

export async function requireStaff(role) {
  if (await getStaffRole() === role) return true;
  window.location.replace(role + '-login.html');
  return false;
}

export async function logout() {
  sessionStorage.removeItem(STAFF_STORAGE_KEY);
  window.location.replace('customer.html');
}
