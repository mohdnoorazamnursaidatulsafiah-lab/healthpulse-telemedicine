// TAMPAL KUNCI SUPABASE AWAK DI SINI:
const SUPABASE_URL = "https://hiusaytsktqolllhwzza.supabase.co";
const SUPABASE_ANON_KEY = "sb_publishable_ucmENF5Miyrt2xonvdC90w_sWtS9KJi";

// Sambungan Cloud PostgreSQL (Supabase)
const isCloud = Boolean(
    SUPABASE_URL &&
    SUPABASE_ANON_KEY &&
    !SUPABASE_URL.includes("xxxxx") &&
    window.supabase
);

const sb = isCloud
    ? window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
        auth: { persistSession: false }
    })
    : null;

// Pengurusan Sesi Pengguna (antara index.html & dashboard.html)
function getSessionUser() {
    try {
        const raw = localStorage.getItem("hp_active_user");
        return raw ? JSON.parse(raw) : null;
    } catch {
        return null;
    }
}

function setSessionUser(user) {
    try {
        localStorage.setItem("hp_active_user", JSON.stringify(user));
    } catch { }
}

function clearSessionUser() {
    try {
        localStorage.removeItem("hp_active_user");
    } catch { }
}

// Notifikasi Toast
function showToast(text) {
    const t = document.createElement("div");
    t.className = "toast";
    t.textContent = text;
    document.body.appendChild(t);
    setTimeout(() => t.remove(), 3500);
}