import { auth, db } from './firebase-config.js?v=3';
import { onAuthStateChanged, signOut } from 'https://www.gstatic.com/firebasejs/10.8.0/firebase-auth.js';
import { doc, getDoc } from 'https://www.gstatic.com/firebasejs/10.8.0/firebase-firestore.js';

export async function getStaffRole(user) {
  if (!user) return null;
  const profile = await getDoc(doc(db, 'users', user.uid));
  return profile.data()?.role ?? null;
}

export async function requireStaff(role) {
  const user = await new Promise((resolve, reject) => {
    const unsubscribe = onAuthStateChanged(auth, current => {
      unsubscribe();
      resolve(current);
    }, reject);
  });
  if (await getStaffRole(user).catch(() => null) === role) return true;
  window.location.replace(role + '-login.html');
  return false;
}

export async function logout() {
  try {
    await signOut(auth);
    window.location.replace('customer.html');
  } catch {
    window.alert('Sign out failed. Please try again.');
  }
}
