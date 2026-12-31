
import { auth, db } from "./firebase.js";

import {
    signInWithEmailAndPassword,
    onAuthStateChanged,
    signOut,
    setPersistence,
    browserSessionPersistence
} from "https://www.gstatic.com/firebasejs/12.6.0/firebase-auth.js";

import {
    collection,
    addDoc,
    query,
    where,
    onSnapshot,
    serverTimestamp,
    doc,
    setDoc,
    updateDoc,
    arrayUnion,
    getDocs
} from "https://www.gstatic.com/firebasejs/12.6.0/firebase-firestore.js";

// Only two authorized accounts
const FIRST_USER_UID = "KPhemjIkflZLtVXD06O1jo9Sn0I2";
const SECOND_USER_UID = "ul30qptPLQRTuGfTFjUL1Dpp1fS2";

const loginSection = document.getElementById("loginSection");
const chatSection = document.getElementById("chatSection");
const loginForm = document.getElementById("loginForm");
const messageForm = document.getElementById("messageForm");
const messages = document.getElementById("messages");
const errorMessage = document.getElementById("errorMessage");
const logoutBtn = document.getElementById("logoutBtn");

let currentUser = null;
let unsubscribeMessages = null;
let unsubscribePresence = null;
let activeMessageDocs = [];

let logoutInProgress = false;
function getSessionId() {
    let id = sessionStorage.getItem("privateChatSessionId");

    if (!id) {
        id = crypto.randomUUID();
        sessionStorage.setItem("privateChatSessionId", id);
    }

    return id;
}

let currentSessionId = getSessionId();

const messagesRef = collection(db, "messages");

// Presence display
const presenceStatus = document.createElement("div");

presenceStatus.style.cssText = `
    padding: 8px 12px;
    font-size: 12px;
    color: #9ca3af;
`;

chatSection.insertBefore(presenceStatus, chatSection.firstChild);

// Check authorized UID
function isAllowed(uid) {
    return uid === FIRST_USER_UID ||
           uid === SECOND_USER_UID;
}

// Get other account UID
function getOtherUid(uid) {
    return uid === FIRST_USER_UID
        ? SECOND_USER_UID
        : FIRST_USER_UID;
}

// Format message time
function formatTime(timestamp) {
    if (!timestamp?.toDate) return "";

    return timestamp.toDate().toLocaleTimeString([], {
        hour: "2-digit",
        minute: "2-digit"
    });
}

// Format last online
function formatLastOnline(timestamp) {
    if (!timestamp?.toDate) {
        return "Last online unavailable";
    }

    return "Last online: " +
        timestamp.toDate().toLocaleString([], {
            dateStyle: "medium",
            timeStyle: "short"
        });
}

// Clear login fields
function clearLoginFields() {
    document.getElementById("email").value = "";
    document.getElementById("password").value = "";
    errorMessage.textContent = "";
}

// Stop Firebase listeners
function stopListeners() {
    if (unsubscribeMessages) {
        unsubscribeMessages();
        unsubscribeMessages = null;
    }

    if (unsubscribePresence) {
        unsubscribePresence();
        unsubscribePresence = null;
    }

    activeMessageDocs = [];
}

// Hide messages only for one account.
// Messages are NOT globally deleted.
async function clearChatsForSession(uid, sessionId) {

    if (!isAllowed(uid)) return;

    const chatQuery = query(
        messagesRef,
        where("participants", "array-contains", uid)
    );

    const snapshot = await getDocs(chatQuery);

    const operations = snapshot.docs.map(item => {

        return updateDoc(item.ref, {
            deletedForSessions: arrayUnion(sessionId)
        });

    });

    await Promise.all(operations);
}
        .map(item => {
            return updateDoc(item.ref, {
                deletedFor: arrayUnion(uid)
            });
        });

    await Promise.all(operations);
}

// Best-effort cleanup on refresh or tab close.
// Only the currently logged-in account is affected.
function clearVisibleChatsOnPageExit() {

    if (!currentUser) return;

    const uid = currentUser.uid;

    if (!isAllowed(uid)) return;

    activeMessageDocs.forEach(item => {

        const deletedFor = item.data().deletedFor || [];

        if (deletedFor.includes(uid)) return;

        updateDoc(item.ref, {
            deletedFor: arrayUnion(uid)
        }).catch(error => {
            console.error("Page exit cleanup error:", error);
        });
    });
}

// Login
loginForm.addEventListener("submit", async event => {

    event.preventDefault();

    const email = document.getElementById("email").value.trim();
    const password = document.getElementById("password").value;

    errorMessage.textContent = "Logging in...";

    try {

        const credential = await signInWithEmailAndPassword(
            auth,
            email,
            password
        );

        if (!isAllowed(credential.user.uid)) {
            await signOut(auth);
            errorMessage.textContent = "This account is not allowed.";
        }

    } catch (error) {

        errorMessage.textContent =
            "Login failed. Check your login details.";

        console.error("Login error:", error);
    }
});

// Authentication state
async function handleAuthState(user) {

    stopListeners();

    currentUser = user;

    if (!user) {

        loginSection.hidden = false;
        chatSection.hidden = true;

        messages.replaceChildren();
        presenceStatus.textContent = "";

        clearLoginFields();

        return;
    }

    if (!isAllowed(user.uid)) {

        await signOut(auth);
        errorMessage.textContent = "This account is not allowed.";

        return;
    }

    loginSection.hidden = true;
    chatSection.hidden = false;

    const otherUid = getOtherUid(user.uid);

    // Mark this account online
    try {

        await setDoc(
            doc(db, "users", user.uid),
            {
                online: true
            },
            { merge: true }
        );

    } catch (error) {
        console.error("Online status error:", error);
    }

    if (!currentUser || currentUser.uid !== user.uid) return;

    // Watch other account presence
    unsubscribePresence = onSnapshot(
        doc(db, "users", otherUid),

        snapshot => {

            if (!snapshot.exists()) {
                presenceStatus.textContent =
                    "Last online unavailable";
                return;
            }

            const data = snapshot.data();

            if (data.online === true) {

                presenceStatus.textContent = "Online";
                presenceStatus.style.color = "#22c55e";

            } else {

                presenceStatus.textContent =
                    formatLastOnline(data.lastOnline);

                presenceStatus.style.color = "#9ca3af";
            }
        },

        error => {
            console.error("Presence error:", error);
            presenceStatus.textContent = "Status unavailable";
        }
    );

    // Load messages without deleting anything
    loadMessages(user.uid);
    
}

// Initialize authentication
async function initializeAuthentication() {

    try {

        await setPersistence(
            auth,
            browserSessionPersistence
        );

        onAuthStateChanged(auth, user => {

            handleAuthState(user).catch(error => {
                console.error("Authentication state error:", error);
            });

        });

    } catch (error) {

        console.error("Authentication initialization error:", error);

        errorMessage.textContent =
            "Authentication initialization failed.";
    }
}

initializeAuthentication();

// Load messages
function loadMessages(uid) {

    const chatQuery = query(
        messagesRef,
        where("participants", "array-contains", uid)
    );

    unsubscribeMessages = onSnapshot(
        chatQuery,

        snapshot => {

            activeMessageDocs = snapshot.docs;

            messages.replaceChildren();

            const chatMessages = snapshot.docs
                .map(item => ({
                    id: item.id,
                    ...item.data()
                }))
          .filter(message => {
    const deletedSessions =
        message.deletedForSessions || [];

    return !deletedSessions.includes(currentSessionId);
});

            chatMessages.sort((a, b) => {

                const timeA = a.createdAt?.toMillis?.() || 0;
                const timeB = b.createdAt?.toMillis?.() || 0;

                return timeA - timeB;
            });

            const otherUid = getOtherUid(uid);

            chatMessages.forEach(message => {

                const bubble = document.createElement("div");

                bubble.style.cssText = `
                    max-width: 80%;
                    width: fit-content;
                    padding: 10px 12px 6px;
                    margin: 10px 0;
                    border-radius: 12px;
                    background: ${
                        message.senderId === uid
                            ? "#4f46e5"
                            : "#374151"
                    };
                    margin-left: ${
                        message.senderId === uid ? "auto" : "0"
                    };
                    overflow-wrap: anywhere;
                    color: white;
                `;

                const textElement = document.createElement("div");

                textElement.textContent = message.text || "";

                textElement.style.cssText = `
                    font-size: 14px;
                    white-space: pre-wrap;
                `;

                bubble.appendChild(textElement);

                // Message time and blue ticks
                const meta = document.createElement("div");

                meta.style.cssText = `
                    display: flex;
                    justify-content: flex-end;
                    align-items: center;
                    gap: 5px;
                    margin-top: 5px;
                    font-size: 10px;
                    color: #d1d5db;
                `;

                const time = document.createElement("span");

                time.textContent =
                    formatTime(message.createdAt) || "--:--";

                meta.appendChild(time);

                if (message.senderId === uid) {

                    const readBy = message.readBy || [];
                    const isRead = readBy.includes(otherUid);

                    const ticks = document.createElement("span");

                    ticks.textContent = "✓✓";

                    ticks.style.cssText = `
                        font-size: 13px;
                        font-weight: bold;
                        color: ${
                            isRead ? "#38bdf8" : "#d1d5db"
                        };
                    `;

                    meta.appendChild(ticks);
                }

                bubble.appendChild(meta);
                messages.appendChild(bubble);

                // Mark received messages as read
                if (
                    message.senderId !== uid &&
                    !(message.readBy || []).includes(uid)
                ) {

                    updateDoc(
                        doc(db, "messages", message.id),
                        {
                            readBy: arrayUnion(uid)
                        }
                    ).catch(error => {
                        console.error("Read receipt error:", error);
                    });
                }

            });

            messages.scrollTop = messages.scrollHeight;

            const status =
                document.getElementById("connectionStatus");

            if (status) {
                status.textContent = navigator.onLine
                    ? "Connected"
                    : "Offline — messages may not send";
            }
        },

        error => {

            console.error("Message loading error:", error);

            const status =
                document.getElementById("connectionStatus");

            if (status) {
                status.textContent = "Connection error";
            }
        }
    );
}

// Send message
messageForm.addEventListener("submit", async event => {

    event.preventDefault();

    if (!currentUser || !isAllowed(currentUser.uid)) return;

    const input = document.getElementById("messageInput");
    const text = input.value.trim();

    if (!text) return;

    const otherUid = getOtherUid(currentUser.uid);

    try {

        await addDoc(messagesRef, {

            text: text,
            senderId: currentUser.uid,
            participants: [
                currentUser.uid,
                otherUid
            ],
            readBy: [],
            deletedFor: [],
            createdAt: serverTimestamp()

        });

        input.value = "";

    } catch (error) {

        console.error("Send error:", error);

        alert("Message could not be sent.");
    }
});

// Logout
logoutBtn.addEventListener("click", async () => {

    if (!currentUser || logoutInProgress) return;

    const uid = currentUser.uid;
    const sessionId = currentSessionId;

    logoutInProgress = true;
    logoutBtn.disabled = true;

    try {

        // Delete only this session's visible chats
        await clearChatsForSession(uid, sessionId);

        stopListeners();

        // Clear this session's local data
        messages.replaceChildren();

        // Logout this authentication session
        await signOut(auth);

        sessionStorage.removeItem("privateChatSessionId");

        clearLoginFields();

    } catch (error) {

        console.error("Logout error:", error);

        alert("Logout failed. Please try again.");

    } finally {

        logoutInProgress = false;
        logoutBtn.disabled = false;

    }
});

        // Hide messages only for the logging-out account
        await clearChatsForAccount(uid);

    } catch (error) {

        logoutError = error;
        console.error("Chat cleanup error:", error);
    }

    try {

        // Update only this account's presence
        await setDoc(
            doc(db, "users", uid),
            {
                online: false,
                lastOnline: serverTimestamp()
            },
            { merge: true }
        );

    } catch (error) {

        console.error("Presence logout error:", error);
    }

    stopListeners();

    try {

        await signOut(auth);

        messages.replaceChildren();
        clearLoginFields();

    } catch (error) {

        console.error("Logout error:", error);
        alert("Logout failed. Please try again.");

    } finally {

        logoutInProgress = false;
        logoutBtn.disabled = false;
    }

    if (logoutError) {
        console.error("Some chat cleanup operations failed.");
    }
});

// Refresh and tab close cleanup

// Network status
window.addEventListener("online", () => {
    const status = document.getElementById("connectionStatus");
    if (status) status.textContent = "Connected";
});

window.addEventListener("offline", () => {
    const status = document.getElementById("connectionStatus");
    if (status) status.textContent = "Offline — messages may not send";
});
