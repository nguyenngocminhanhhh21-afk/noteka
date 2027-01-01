// NOTEKA — Cổng Invite-only: Firebase Auth (Google) + Whitelist Firestore `whitelist/{email}`
export const DEV_BYPASS_AUTH =false; // BẮT BUỘC đổi thành false khi deploy production (Vercel)

// Điền config từ Firebase Console → Project settings → Your apps → Web app.
const FIREBASE_CONFIG = {
 apiKey: 'AIzaSyDIbCrDZDGgpIUYGe2JsXtETZm2n0CWYj4',
  authDomain: 'noteka-world.firebaseapp.com',
  projectId: 'noteka-world',
  appId: '1:618918903411:web:893e8d3457a707f3df3406'
};

// Firestore Rules đi kèm (dán vào Console, document ID là email viết thường):
//   match /whitelist/{email} {
//     allow get: if request.auth != null && request.auth.token.email_verified
//                && request.auth.token.email.lower() == email;
//     allow list, write: if false;
//   }

const CDN = 'https://www.gstatic.com/firebasejs/10.14.1';
const DEV_USER = Object.freeze({ uid: 'local_dev', email: 'dev@local', allowed: true });
const GUEST = Object.freeze({ uid: '', email: '', allowed: false });
const CACHE_KEY = 'noteka_auth_cache';
const CACHE_TTL_MS = 7 * 86400000;
const SIGNOUT_KEY = 'noteka_auth_signout_pending';

let currentUser = null;
let firebasePromise = null;

function announce(user) {
  window.dispatchEvent(new CustomEvent('auth:ready', { detail: { ...user } }));
  return { ...user };
}

// localStorage có thể bị chặn → mọi thao tác đều bỏ qua lỗi.
function storage(method, key, value) {
  try {
    return localStorage[method](key, value);
  } catch {
    return null;
  }
}

const clearTicket = () => storage('removeItem', CACHE_KEY);

function saveTicket(uid, email) {
  storage('setItem', CACHE_KEY, JSON.stringify({ uid, email, expiresAt: Date.now() + CACHE_TTL_MS }));
}

// Vé offline còn hạn; nếu biết uid đang đăng nhập thì vé phải đúng uid đó.
function readTicket(uid) {
  try {
    const ticket = JSON.parse(storage('getItem', CACHE_KEY));
    const left = ticket.expiresAt - Date.now();
    if (!ticket.uid || !(left > 0 && left <= CACHE_TTL_MS) || (uid && ticket.uid !== uid)) return null;
    return { uid: ticket.uid, email: ticket.email, allowed: true };
  } catch {
    return null;
  }
}

function isNetworkError(error) {
  if (navigator.onLine === false) return true;
  return ['unavailable', 'auth/network-request-failed'].includes(error?.code)
    || /dynamically imported module|module script failed|failed to fetch/i.test(error?.message || '');
}

const errorCode = (error) => error?.code || (isNetworkError(error) ? 'network-error' : 'unknown');

// Import động: chế độ DEV hoặc mất mạng không làm hỏng việc nạp module.
function loadFirebase() {
  if (!FIREBASE_CONFIG.apiKey) {
    const error = new Error('Chưa điền FIREBASE_CONFIG trong js/auth.js.');
    error.code = 'config-missing';
    return Promise.reject(error);
  }
  firebasePromise ||= Promise.all([
    import(`${CDN}/firebase-app.js`),
    import(`${CDN}/firebase-auth.js`),
    import(`${CDN}/firebase-firestore.js`)
  ]).then(([appMod, authMod, dbMod]) => {
    const app = appMod.initializeApp(FIREBASE_CONFIG);
    return { auth: authMod.getAuth(app), db: dbMod.getFirestore(app), authMod, dbMod };
  }).catch((error) => {
    firebasePromise = null; // cho phép thử lại
    throw error;
  });
  return firebasePromise;
}

// Server từ chối → xóa vé. Mất mạng → dùng vé còn hạn. Lỗi khác → KHÔNG cho vào.
async function toAppUser(fbUser, { db, dbMod }) {
  if (!fbUser) return { ...GUEST };
  const email = (fbUser.email || '').toLowerCase();
  const denied = { uid: fbUser.uid, email, allowed: false };
  if (!email || !fbUser.emailVerified) {
    clearTicket();
    return { ...denied, error: 'email-not-verified' };
  }
  try {
    const snap = await dbMod.getDoc(dbMod.doc(db, 'whitelist', email));
    if (snap.exists() && snap.data().allowed !== false) {
      saveTicket(fbUser.uid, email);
      return { uid: fbUser.uid, email, allowed: true };
    }
    clearTicket();
    return { ...denied, error: 'not-whitelisted' };
  } catch (error) {
    console.warn('[auth] Không kiểm tra được whitelist:', error);
    if (error?.code === 'permission-denied') clearTicket();
    else if (isNetworkError(error)) {
      const cached = readTicket(fbUser.uid);
      if (cached) return cached;
    }
    return { ...denied, error: errorCode(error) };
  }
}

export async function initAuth() {
  if (DEV_BYPASS_AUTH) {
    currentUser = { ...DEV_USER };
    return announce(currentUser);
  }
  let user;
  try {
    const fb = await loadFirebase();
    if (storage('getItem', SIGNOUT_KEY)) {
      await fb.authMod.signOut(fb.auth); // lần đăng xuất trước chưa tới được Firebase
      storage('removeItem', SIGNOUT_KEY);
    }
    const fbUser = await new Promise((resolve, reject) => {
      const stop = fb.authMod.onAuthStateChanged(fb.auth, (user) => {
        queueMicrotask(() => stop());
        resolve(user);
      }, reject);
    });
    if (fbUser) {
      const { error, ...checked } = await toAppUser(fbUser, fb);
      user = checked;
    } else if (navigator.onLine === false) {
      user = readTicket() || { ...GUEST };
    } else {
      clearTicket(); // online mà không còn phiên đăng nhập
      user = { ...GUEST };
    }
  } catch (error) {
    console.warn('[auth] Khởi tạo thất bại:', error);
    user = (isNetworkError(error) && readTicket()) || { ...GUEST };
  }
  currentUser = user.uid ? user : null;
  return announce(user);
}

// Gọi trực tiếp trong handler click (#btn-google-signin) để popup không bị chặn.
export async function signInWithGoogle() {
 // Thay hàm errorCode, initAuth và signInWithGoogle trong js/auth.js
const errorCode = (error) => {
  if (error?.code === 'auth/popup-blocked') return 'popup-blocked';
  if (error?.code === 'auth/popup-closed-by-user' || error?.code === 'auth/cancelled-popup-request') {
    return 'popup-closed';
  }
  return error?.code || (isNetworkError(error) ? 'network-error' : 'unknown');
};

export async function initAuth() {
  if (DEV_BYPASS_AUTH) {
    currentUser = { ...DEV_USER };
    return announce(currentUser);
  }
  let user;
  try {
    const fb = await loadFirebase();
    if (storage('getItem', SIGNOUT_KEY)) {
      await fb.authMod.signOut(fb.auth);
      storage('removeItem', SIGNOUT_KEY);
    }
    const fbUser = await new Promise((resolve, reject) => {
      const stop = fb.authMod.onAuthStateChanged(fb.auth, (u) => {
        queueMicrotask(() => stop());
        resolve(u);
      }, reject);
    });
    if (fbUser) {
      // Giữ lại mã lỗi (VD: not-whitelisted) để UI màn hình khóa hiển thị đúng lý do
      user = await toAppUser(fbUser, fb);
    } else if (navigator.onLine === false) {
      user = readTicket() || { ...GUEST };
    } else {
      clearTicket();
      user = { ...GUEST };
    }
  } catch (error) {
    console.warn('[auth] Khởi tạo thất bại:', error);
    user = (isNetworkError(error) && readTicket()) || { ...GUEST, error: errorCode(error) };
  }
  currentUser = user.uid ? user : null;
  return announce(user);
}

// Gọi trực tiếp trong handler click (#btn-google-signin) để iOS Safari không chặn popup.
export async function signInWithGoogle() {
  if (DEV_BYPASS_AUTH) return initAuth();
  try {
    const fb = await loadFirebase();
    const provider = new fb.authMod.GoogleAuthProvider();
    provider.setCustomParameters({ prompt: 'select_account' });
    const { user: fbUser } = await fb.authMod.signInWithPopup(fb.auth, provider);
    storage('removeItem', SIGNOUT_KEY);
    const checked = await toAppUser(fbUser, fb);
    currentUser = checked;
    announce(checked);
    return { ...checked };
  } catch (error) {
    console.warn('[auth] Đăng nhập thất bại:', error?.code || error);
    const code = errorCode(error);
    const fallback = { ...(currentUser || GUEST), error: code };
    announce(fallback);
    return fallback;
  }
}
