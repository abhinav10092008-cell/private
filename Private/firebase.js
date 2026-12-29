
import { initializeApp } from "https://www.gstatic.com/firebasejs/12.6.0/firebase-app.js";
import { getAuth } from "https://www.gstatic.com/firebasejs/12.6.0/firebase-auth.js";
import { getFirestore } from "https://www.gstatic.com/firebasejs/12.6.0/firebase-firestore.js";

const firebaseConfig = {
  apiKey: "AIzaSyAxll-ZVxL_B7nVIm9A_LDb7CitUCSGSOU",
  authDomain: "private-f506e.firebaseapp.com",
  projectId: "private-f506e",
  storageBucket: "private-f506e.firebasestorage.app",
  messagingSenderId: "409858061109",
  appId: "1:409858061109:web:433ca3c0efad3c3b94d27c"
};

const app = initializeApp(firebaseConfig);

export const auth = getAuth(app);
export const db = getFirestore(app);
