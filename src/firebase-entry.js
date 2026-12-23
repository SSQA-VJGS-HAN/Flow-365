// Lớp nối web SSQA với Firebase: đăng nhập bằng email và đọc/ghi Firestore theo thời gian thực.
import { initializeApp } from 'firebase/app';
import { getAuth, onAuthStateChanged, signInWithEmailAndPassword, sendPasswordResetEmail, signOut, connectAuthEmulator } from 'firebase/auth';
import { getFirestore, collection, doc, getDocFromServer, onSnapshot, serverTimestamp, setDoc, connectFirestoreEmulator } from 'firebase/firestore';

window.ssqaFirebase = function (config) {
  const app = initializeApp(config);
  const auth = getAuth(app);
  auth.languageCode = 'vi';
  const db = getFirestore(app);
  if (EMULATOR) {
    connectAuthEmulator(auth, 'http://127.0.0.1:9099', { disableWarnings: true });
    connectFirestoreEmulator(db, '127.0.0.1', 8080);
  }
  const baseRef = doc(db, 'ssqa', 'base');

  // Khi mất mạng, lệnh ghi của Firestore chờ mãi, nên giới hạn thời gian để web báo và thử lại
  const withTimeout = (promise) => Promise.race([
    promise,
    new Promise((_, reject) => setTimeout(() => reject(new Error('Hết thời gian chờ kết nối')), 15000))
  ]);

  return {
    onUser: (fn) => onAuthStateChanged(auth, fn),
    signIn: (email, password) => signInWithEmailAndPassword(auth, email, password),
    sendPasswordEmail: (email) => sendPasswordResetEmail(auth, email),
    signOut: () => signOut(auth),
    async readBase() {
      const snap = await withTimeout(getDocFromServer(baseRef));
      return snap.exists() ? snap.data().text : null;
    },
    writeBase: (text) => withTimeout(setDoc(baseRef, { text, updatedAt: serverTimestamp() })),
    watchChanges: (onData, onError) => onSnapshot(collection(db, 'changes'), (snap) => {
      const docs = new Map();
      snap.forEach(d => docs.set(d.id, d.data({ serverTimestamps: 'estimate' })));
      onData(docs);
    }, onError),
    writeChange: (id, text) => withTimeout(setDoc(doc(db, 'changes', id), { text, updatedAt: serverTimestamp() }))
  };
};
