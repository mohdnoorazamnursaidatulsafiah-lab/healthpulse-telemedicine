//EMAILJS
const EMAILJS_PUBLIC_KEY = "9J4zMejmds_wCDUkU";
const EMAILJS_SERVICE_ID = "service_wpp4qlr";
const EMAILJS_TEMPLATE_ID = "template_er8elxd";

const DEMO_EMAILS = ["aisyah@patient.my", "dr.amirul@healthpulse.my"];
let activeOtp = { email: null, code: null, expiresAt: 0 };

document.getElementById("auth-db-badge").textContent = isCloud
  ? "🟢 Connected to Supabase Cloud PostgreSQL Database"
  : "⚠️ Please add SUPABASE_URL & SUPABASE_ANON_KEY in supabase-config.js";

function setAuthMode(mode) {
  document.getElementById("tab-login").classList.toggle("active", mode === "login");
  document.getElementById("tab-register").classList.toggle("active", mode === "register");
  document.getElementById("login-form").classList.toggle("hidden", mode !== "login");
  document.getElementById("register-form").classList.toggle("hidden", mode !== "register");
}

function fillDemo(role) {
  document.getElementById("login-email").value =
    role === "patient" ? "aisyah@patient.my" : "dr.amirul@healthpulse.my";
  document.getElementById("login-pass").value = "123456";
  document.getElementById("login-otp").value = "482910";
  document.getElementById("otp-status-text").textContent =
    "ℹ️ Akaun Demo aktif (OTP lalai: 482910). Guna Gmail sendiri untuk test Emel OTP sebenar.";
}

async function sendEmailOtp() {
  const email = document.getElementById("login-email").value.trim().toLowerCase();
  const statusEl = document.getElementById("otp-status-text");
  const btn = document.getElementById("btn-send-otp");

  if (!email) return showToast("⚠️ Sila masukkan alamat emel dahulu.");

  if (DEMO_EMAILS.includes(email)) {
    document.getElementById("login-otp").value = "482910";
    statusEl.style.color = "var(--primary-dark)";
    statusEl.textContent = "ℹ️ Akaun demo guna OTP: 482910. Masukkan Gmail sebenar untuk terima emel OTP!";
    return showToast("ℹ️ Akaun demo guna OTP 482910.");
  }

  const code = String(Math.floor(100000 + Math.random() * 900000));
  activeOtp = { email, code, expiresAt: Date.now() + 5 * 60 * 1000 };

  btn.disabled = true;
  btn.textContent = "Sending...";

  try {
    await emailjs.send(
      EMAILJS_SERVICE_ID,
      EMAILJS_TEMPLATE_ID,
      { to_email: email, otp_code: code },
      { publicKey: EMAILJS_PUBLIC_KEY }
    );
    document.getElementById("login-otp").value = "";
    statusEl.style.color = "var(--success)";
    statusEl.textContent = `✅ Kod OTP 6-digit telah dihantar ke ${email}! Semak Inbox / Spam Gmail.`;
    showToast("📧 Kod OTP sebenar telah dihantar ke Gmail awak!");
  } catch (err) {
    statusEl.style.color = "var(--danger)";
    statusEl.textContent = "❌ Gagal hantar emel. Semak tetapan EmailJS.";
    showToast("❌ Gagal hantar OTP: " + (err.text || err.message));
  } finally {
    btn.disabled = false;
    btn.textContent = "📧 Send OTP";
  }
}

async function handleLogin(e) {
  e.preventDefault();
  if (!isCloud) return showToast("⚠️ Sila isi URL & Key di supabase-config.js");

  const email = document.getElementById("login-email").value.trim().toLowerCase();
  const pass = document.getElementById("login-pass").value;
  const enteredOtp = document.getElementById("login-otp").value.trim();

  const { data, error } = await sb
    .from("hp_users")
    .select("*")
    .eq("email", email)
    .eq("password", pass)
    .maybeSingle();

  if (error) return showToast("❌ DB Error: " + error.message);
  if (!data) return showToast("❌ Invalid email or password.");

  const isDemoValid = DEMO_EMAILS.includes(email) && enteredOtp === "482910";
  const isRealOtpValid =
    activeOtp.email === email &&
    activeOtp.code === enteredOtp &&
    Date.now() <= activeOtp.expiresAt;

  if (!isDemoValid && !isRealOtpValid) {
    return showToast('❌ Kod MFA OTP salah atau tamat tempoh! Sila klik "Send OTP" & semak Gmail.');
  }

  setSessionUser(data);
  window.location.href = "dashboard.html";
}

async function handleRegister(e) {
  e.preventDefault();
  if (!isCloud) return showToast("⚠️ Sila isi URL & Key di supabase-config.js");

  const role = document.getElementById("reg-role").value;
  const newUser = {
    full_name: document.getElementById("reg-name").value.trim(),
    role,
    email: document.getElementById("reg-email").value.trim().toLowerCase(),
    password: document.getElementById("reg-pass").value,
    id_number: (role === "doctor" ? "MMC-" : "HP-2026-") + Math.floor(1000 + Math.random() * 9000)
  };

  const { error } = await sb.from("hp_users").insert(newUser);
  if (error) return showToast("❌ Registration failed: " + error.message);

  if (role === "patient") {
    await sb.from("hp_medical_records").upsert(
      { patient_email: newUser.email, patient_name: newUser.full_name },
      { onConflict: "patient_email" }
    );
  }

  setSessionUser(newUser);
  showToast("✅ Account created! Redirecting...");
  setTimeout(() => (window.location.href = "dashboard.html"), 700);
}
