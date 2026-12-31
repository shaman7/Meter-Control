// Import the functions you need from the SDKs you need
import { initializeApp } from "firebase/app";
import { getAnalytics } from "firebase/analytics";
// TODO: Add SDKs for Firebase products that you want to use
// https://firebase.google.com/docs/web/setup#available-libraries

// Your web app's Firebase configuration
// For Firebase JS SDK v7.20.0 and later, measurementId is optional
const firebaseConfig = {
  apiKey: "AIzaSyB0jB7ZORwOO9kgGsc6LpQJHTtXrLAGQRI",
  authDomain: "meter-control-migration.firebaseapp.com",
  projectId: "meter-control-migration",
  storageBucket: "meter-control-migration.firebasestorage.app",
  messagingSenderId: "78943750918",
  appId: "1:78943750918:web:f6dc0af1907da5ab2b6c87",
  measurementId: "G-T2LJFJ3728"
};

// Initialize Firebase
const app = initializeApp(firebaseConfig);
const analytics = getAnalytics(app);