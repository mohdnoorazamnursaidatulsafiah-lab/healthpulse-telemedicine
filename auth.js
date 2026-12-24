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
}

async function handleLogin(e) {
    e.preventDefault();
    if (!isCloud) return showToast("⚠️ Sila isi URL & Key di supabase-config.js");

    const email = document.getElementById("login-email").value.trim().toLowerCase();
    const pass = document.getElementById("login-pass").value;

    const { data, error } = await sb
        .from("hp_users")
        .select("*")
        .eq("email", email)
        .eq("password", pass)
        .maybeSingle();

    if (error) return showToast("❌ DB Error: " + error.message);
    if (!data) return showToast("❌ Invalid email or password.");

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