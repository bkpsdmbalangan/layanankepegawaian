import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js";
import { getAuth } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
import { getFirestore } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";

// Your web app's Firebase configuration
const firebaseConfig = {
  apiKey: "AIzaSyClisucOSZ3_acSNbdv8wbOep4vaUPIdCI",
  authDomain: "layanan-asn-balangan.firebaseapp.com",
  projectId: "layanan-asn-balangan",
  storageBucket: "layanan-asn-balangan.firebasestorage.app",
  messagingSenderId: "916398568690",
  appId: "1:916398568690:web:f30bf9f18e7f9700e58c6b"
};

const app = initializeApp(firebaseConfig);
export const auth = getAuth(app);
export const db = getFirestore(app);
export const EMAIL_DOMAIN = "@simpelblg.id";