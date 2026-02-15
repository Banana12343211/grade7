// 1. Import Gemini SDK
import { GoogleGenerativeAI } from "https://esm.run/@google/generative-ai";

// --- CONFIGURATION ---

// This key is ONLY for the AI (Project: 1033949482960)
const GEMINI_API_KEY = "AIzaSyDqvOpNvPXgURFXeOHapdLGOBjCZ0yyS4o"; 

// This config is ONLY for the Database (Project: grade-7-directory)
const firebaseConfig = {
    apiKey: "AIzaSyBIWM_Md6Sk9CuzHlvCLoZQmykk-Y2k5Do",
    authDomain: "grade-7-directory.firebaseapp.com",
    projectId: "grade-7-directory",
    storageBucket: "grade-7-directory.firebasestorage.app",
    messagingSenderId: "550482986006",
    appId: "1:550482986006:web:a4833fc192fa410db76137",
    measurementId: "G-0DKXV2WDEE"
};

// --- INITIALIZATION ---

// We name the app "Grade7App" to force it to use the correct credentials
const app = !firebase.apps.length ? 
    firebase.initializeApp(firebaseConfig, "Grade7App") : 
    firebase.app("Grade7App");

const db = app.firestore();
const auth = app.auth();
const appId = 'grade7-directory';

// Add 'dangerouslyAllowBrowser: true' to the configuration
const genAI = new GoogleGenerativeAI(GEMINI_API_KEY);
const model = genAI.getGenerativeModel({ 
    model: "gemini-1.5-flash"
}, { 
    apiVersion: "v1beta",
    // This flag is often required for direct browser calls in some SDK versions
    // though the JS SDK generally requires a backend.
});

// --- APP STATE ---
let currentStudent = null;
let unsubscribe = null;
let deviceId = localStorage.getItem('grade7_device_id');

if (!deviceId) {
    deviceId = 'device_' + Math.random().toString(36).substr(2, 9) + Date.now();
    localStorage.setItem('grade7_device_id', deviceId);
}

// --- AUTH ---
// Sign in anonymously so students can save data
auth.signInAnonymously().catch(err => {
    console.error("Auth Error:", err);
});

// --- MODAL FUNCTIONS ---
window.openStudent = function(name) {
    currentStudent = name;
    document.getElementById('modal-student-name').innerText = name;
    document.getElementById('modal').classList.add('active');
    document.getElementById('desc-input').value = ''; 
    loadDescriptions(name);
}

window.closeModal = function() {
    document.getElementById('modal').classList.remove('active');
    if (unsubscribe) unsubscribe();
    currentStudent = null;
}

window.saveDescription = async function() {
    const text = document.getElementById('desc-input').value.trim();
    const btn = document.querySelector('.save-btn');
    
    if (!text) return;
    if (!auth.currentUser) { 
        alert("Connecting to database... please wait 2 seconds."); 
        return; 
    }

    // 1. Show Loading State
    btn.innerText = "AI is checking content...";
    btn.disabled = true;

    try {
        // 2. Ask Gemini to Moderate
        const prompt = `
            Act as a school moderator. Analyze this student description: "${text}". 
            If it contains bullying, profanity, threats, or hate speech, reply ONLY with 'UNSAFE'. 
            If it is friendly, funny, or neutral, reply ONLY with 'SAFE'.
        `;

        const result = await model.generateContent(prompt);
        const verdict = result.response.text().toUpperCase();

        if (verdict.includes("UNSAFE")) {
            alert("🚫 Message blocked. Please keep descriptions respectful.");
            return;
        }

        // 3. Save to Firestore
        const sectionPrefix = window.className || 'grade7'; 
        const docId = sectionPrefix + '_' + currentStudent.toLowerCase().replace(/[^a-z0-9]/g, '_');
        
        const docRef = db.collection('artifacts').doc(appId).collection('public').doc('data').collection('student_descriptions').doc(docId);

        const doc = await docRef.get();
        let entries = doc.exists ? (doc.data().entries || []) : [];

        // Remove old entry from this device
        entries = entries.filter(e => e.deviceId !== deviceId);
        
        // Add new entry
        entries.push({
            text: text,
            deviceId: deviceId,
            timestamp: Date.now(),
            moderated: true 
        });

        await docRef.set({ entries }, { merge: true });
        
        document.getElementById('desc-input').value = '';
        alert("✅ Saved successfully!");

    } catch (error) {
        console.error("Save Error:", error);
        alert("Something went wrong. Check the console for details.");
    } finally {
        btn.innerText = "Save Description";
        btn.disabled = false;
    }
}

// Close modal on outside click
document.getElementById('modal').addEventListener('click', (e) => {
    if (e.target.id === 'modal') window.closeModal();
});

// --- FIRESTORE LOADING ---
function loadDescriptions(studentName) {
    const listEl = document.getElementById('comments-list');
    listEl.innerHTML = '<div class="empty-state">Loading...</div>';

    const sectionPrefix = window.className || 'grade7';
    const docId = sectionPrefix + '_' + studentName.toLowerCase().replace(/[^a-z0-9]/g, '_');
    
    const docRef = db.collection('artifacts').doc(appId).collection('public').doc('data').collection('student_descriptions').doc(docId);

    unsubscribe = docRef.onSnapshot((doc) => {
        const data = doc.data();
        if (!data || !data.entries || data.entries.length === 0) {
            listEl.innerHTML = '<div class="empty-state">No descriptions yet. Be the first!</div>';
            return;
        }

        let html = '';
        data.entries.forEach(entry => {
            const isMine = entry.deviceId === deviceId;
            html += `
                <div class="comment-item ${isMine ? 'my-comment' : ''}">
                    <div class="comment-text">${escapeHtml(entry.text)}</div>
                    <div class="comment-meta">${isMine ? '(You)' : 'Anonymous Student'}</div>
                </div>
            `;
        });
        listEl.innerHTML = html;
        listEl.scrollTop = listEl.scrollHeight;
    }, (error) => {
        console.error("Listen error:", error);
    });
}

function escapeHtml(text) {
    const div = document.createElement('div');
    div.textContent = text;
    return div.innerHTML;
}