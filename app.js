let currentUser = getSessionUser();
if (!currentUser) {
  window.location.href = "index.html";
}

let selectedSymptoms = [];
let activeTriageLevel = "Normal";
let selectedSlot = "02:00 PM";
let appliedPromo = { code: null, discount: 0 };
let assignedPatient = null;
let videoSeconds = 0, videoTimer = null, localStream = null, isMuted = false;

function getInitials(name) {
  const parts = (name || "U").trim().split(/\s+/);
  return parts.length >= 2
    ? (parts[0][0] + parts[1][0]).toUpperCase()
    : (parts[0].substring(0, 2)).toUpperCase();
}

function renderProfileUI() {
  if (!currentUser) return;
  const isDoc = currentUser.role === "doctor";
  const initials = getInitials(currentUser.full_name);
  const roleLabel = isDoc ? "🩺 Doctor / Advisor" : "👤 Patient • Verified";

  document.getElementById("top-user-name").textContent = currentUser.full_name;
  document.getElementById("top-user-email").textContent = currentUser.email;
  document.getElementById("top-role-badge").textContent = roleLabel;
  document.getElementById("top-avatar").textContent = initials;

  document.getElementById("prof-avatar").textContent = initials;
  document.getElementById("prof-display-name").textContent = currentUser.full_name;
  document.getElementById("prof-display-email").textContent = currentUser.email;
  document.getElementById("prof-role-badge").textContent = roleLabel;
  document.getElementById("prof-id-badge").textContent = "ID: " + (currentUser.id_number || "Not set");

  document.getElementById("prof-name").value = currentUser.full_name || "";
  document.getElementById("prof-email").value = currentUser.email || "";
  document.getElementById("prof-role").value = isDoc ? "Doctor / Clinic Advisor" : "Patient";
  document.getElementById("prof-id-number").value = currentUser.id_number || "";
}

// Setup UI ikut Role (Patient vs Doctor)
(async function initPortal() {
  if (!currentUser) return;
  const isDoc = currentUser.role === "doctor";

  document.getElementById("nav-patient").classList.toggle("hidden", isDoc);
  document.getElementById("nav-doctor").classList.toggle("hidden", !isDoc);
  document.getElementById("dash-book-btn").classList.toggle("hidden", isDoc);
  document.getElementById("doctor-issue-rx-card").classList.toggle("hidden", !isDoc);
  document.getElementById("emr-save-btn").classList.toggle("hidden", !isDoc);

  ["emr-blood", "emr-allergies", "emr-diagnosis", "emr-notes"].forEach((id) => {
    const el = document.getElementById(id);
    el.readOnly = !isDoc;
    el.style.background = isDoc ? "white" : "#f8fafc";
  });

  document.getElementById("video-peer-title").textContent = isDoc
    ? "Teleconsultation Room (Doctor)"
    : "Teleconsultation Room (Patient)";

  renderProfileUI();

  if (!isDoc) {
    await loadDoctorsDropdown();
  }
  refreshAllData();
})();

// Simpan perubahan Profile ke Supabase
async function saveUserProfile(e) {
  e.preventDefault();
  const newName = document.getElementById("prof-name").value.trim();
  const newId = document.getElementById("prof-id-number").value.trim();
  const newPass = document.getElementById("prof-new-pass").value;

  const updates = { full_name: newName, id_number: newId };
  if (newPass) {
    if (newPass.length < 6) return showToast("⚠️ Password must be at least 6 characters.");
    updates.password = newPass;
  }

  const { error } = await sb.from("hp_users").update(updates).eq("email", currentUser.email);
  if (error) return showToast("❌ Failed to update profile: " + error.message);

  currentUser = { ...currentUser, ...updates };
  setSessionUser(currentUser);
  document.getElementById("prof-new-pass").value = "";
  renderProfileUI();
  showToast("✅ Profile updated & saved to database!");
}

// Muatkan semua doktor berdaftar dari database ke dalam dropdown Booking
async function loadDoctorsDropdown() {
  if (!isCloud) return;
  const select = document.getElementById("bk-doctor");
  if (!select) return;

  const { data } = await sb
    .from("hp_users")
    .select("full_name")
    .eq("role", "doctor")
    .order("created_at", { ascending: true });

  const dbDoctors = (data || []).map((d) => d.full_name);
  const defaults = [
    "Dr. Amirul Hakim (General Physician)",
    "Dr. Nurul Izzah (Family Medicine)",
    "Dr. Tan Wei Ming (Internal Medicine)"
  ];

  const finalList = [];
  dbDoctors.forEach((name) => {
    if (name === "Dr. Amirul Hakim") {
      finalList.push("Dr. Amirul Hakim (General Physician)");
    } else if (!finalList.some((x) => x.toLowerCase().includes(name.toLowerCase()))) {
      finalList.push(name + " (Clinic Advisor)");
    }
  });
  defaults.forEach((def) => {
    if (!finalList.includes(def)) finalList.push(def);
  });

  select.innerHTML = finalList.map((doc) => `<option value="${doc}">${doc}</option>`).join("");
}

function logout() {
  stopVideoCallMedia();
  clearSessionUser();
  window.location.href = "index.html";
}

const viewMeta = {
  dashboard: ["Dashboard & Appointments", "Real-time overview of bookings, payments, and clinical workflow."],
  triage: ["Run AI Symptom Triage", "Pre-consultation assessment powered by AI Triage Engine."],
  booking: ["Schedule & Payment", "Book slot, apply promo code, and pay via Payment Gateway."],
  video: ["Consult Via Video Call", "Encrypted live video teleconsultation session."],
  messages: ["Send Medical Message", "Private patient-doctor clinical messaging (PDPA protected)."],
  records: ["Digital Medical Record (EMR)", "View and update patient clinical profile & diagnosis."],
  prescriptions: ["E-Prescriptions & Pharmacy", "Digitally signed prescriptions synced with pharmacies."],
  profile: ["My Profile & Account", "Manage your personal details, ID, and account security."]
};

function switchView(id) {
  document.querySelectorAll(".view-section").forEach((v) => v.classList.add("hidden"));
  document.getElementById("view-" + id).classList.remove("hidden");
  document.querySelectorAll(".nav-item").forEach((b) => b.classList.toggle("active", b.dataset.view === id));
  document.getElementById("view-title").textContent = viewMeta[id][0];
  document.getElementById("view-sub").textContent = viewMeta[id][1];
  if (id === "video") startVideoTimer();
  else stopVideoCallMedia();
  if (id === "profile") renderProfileUI();
  else refreshAllData();
}

// 1. AI TRIAGE
function toggleSym(el, name, lvl) {
  el.classList.toggle("selected");
  const idx = selectedSymptoms.findIndex((s) => s.name === name);
  if (idx > -1) selectedSymptoms.splice(idx, 1);
  else selectedSymptoms.push({ name, lvl });
}

async function runTriage() {
  if (!selectedSymptoms.length) return showToast("⚠️ Select at least one symptom.");
  const hasUrgent = selectedSymptoms.some((s) => s.lvl === "URGENT");
  const hasMod = selectedSymptoms.some((s) => s.lvl === "Moderate");
  const level = hasUrgent ? "URGENT" : hasMod ? "Moderate" : "Low";
  const syms = selectedSymptoms.map((s) => s.name).join(", ");
  const rec = hasUrgent ? "Call 999 / Visit Emergency Room Immediately" : "Recommended: Video Teleconsultation";
  activeTriageLevel = level;

  await sb.from("hp_triage").insert({
    patient_email: currentUser.email,
    patient_name: currentUser.full_name,
    symptoms: syms,
    duration: document.getElementById("triage-duration").value,
    notes: document.getElementById("triage-notes").value,
    urgency_level: level,
    recommendation: rec
  });

  const box = document.getElementById("triage-result-box");
  box.classList.remove("hidden");
  box.style.background = hasUrgent ? "#fee2e2" : hasMod ? "#fef3c7" : "#d1fae5";
  box.style.border = "1.5px solid " + (hasUrgent ? "#ef4444" : hasMod ? "#f59e0b" : "#10b981");
  box.innerHTML = `
    <strong>AI Triage Result: ${level} URGENCY</strong><br/>
    <p style="font-size:0.88rem; margin:6px 0;">Symptoms: ${syms}. ${rec}.</p>
    ${!hasUrgent ? `<button class="btn btn-primary btn-sm" onclick="extendToBooking()">Proceed to Schedule Appointment →</button>` : ""}
  `;
  showToast("🤖 AI Triage assessment saved!");
}

function extendToBooking() {
  const b = document.getElementById("triage-banner");
  b.textContent = "✅ AI Triage Attached: " + activeTriageLevel + " Priority";
  b.classList.remove("hidden");
  switchView("booking");
}

// 2. BOOKING + PAYMENT + PROMO
function pickSlot(btn, time) {
  document.querySelectorAll(".slot-btn").forEach((b) => b.classList.remove("selected"));
  btn.classList.add("selected");
  selectedSlot = time;
}

function getBaseFee() {
  const sel = document.getElementById("bk-type");
  return Number(sel.options[sel.selectedIndex].dataset.fee || 60);
}

function applyPromo() {
  const code = document.getElementById("promo-input").value.trim().toUpperCase();
  const base = getBaseFee();
  const msg = document.getElementById("promo-msg");
  if (code === "UTHM20") {
    appliedPromo = { code, discount: +(base * 0.2).toFixed(2) };
    msg.style.color = "var(--success)";
    msg.textContent = "✅ Promo UTHM20 applied (20% OFF)!";
  } else if (code === "HEALTH10") {
    appliedPromo = { code, discount: 10 };
    msg.style.color = "var(--success)";
    msg.textContent = "✅ Promo HEALTH10 applied (RM 10 OFF)!";
  } else if (code === "FIRST50") {
    appliedPromo = { code, discount: +(base * 0.5).toFixed(2) };
    msg.style.color = "var(--success)";
    msg.textContent = "✅ Promo FIRST50 applied (50% OFF)!";
  } else {
    appliedPromo = { code: null, discount: 0 };
    msg.style.color = "var(--danger)";
    msg.textContent = "❌ Invalid code. Try UTHM20, HEALTH10, or FIRST50.";
  }
  recalcPayment();
}

function recalcPayment() {
  const base = getBaseFee();
  const disc = Math.min(base, appliedPromo.discount);
  const total = Math.max(0, base - disc);
  document.getElementById("pay-base").textContent = "RM " + base.toFixed(2);
  document.getElementById("pay-disc").textContent = "- RM " + disc.toFixed(2);
  document.getElementById("pay-total").textContent = "RM " + total.toFixed(2);
}

async function submitBookingAndPayment() {
  const base = getBaseFee();
  const disc = Math.min(base, appliedPromo.discount);
  const total = Math.max(0, base - disc);

  const appt = {
    booking_ref: "APT-" + Math.floor(1000 + Math.random() * 8999),
    patient_email: currentUser.email,
    patient_name: currentUser.full_name,
    doctor_name: document.getElementById("bk-doctor").value,
    consult_type: document.getElementById("bk-type").value,
    appt_date: document.getElementById("bk-date").value,
    appt_time: selectedSlot,
    triage_level: activeTriageLevel,
    base_fee: base,
    promo_code: appliedPromo.code,
    discount: disc,
    total_paid: total,
    payment_method: document.getElementById("pay-method").value,
    payment_ref: "PAY-" + Math.floor(100000 + Math.random() * 899999),
    status: "Confirmed"
  };

  const { error } = await sb.from("hp_appointments").insert(appt);
  if (error) return showToast("❌ Error: " + error.message);

  appliedPromo = { code: null, discount: 0 };
  document.getElementById("promo-input").value = "";
  document.getElementById("promo-msg").textContent = "";
  recalcPayment();
  showToast(`💳 Payment RM ${total.toFixed(2)} Authorized (${appt.payment_ref})!`);
  switchView("dashboard");
}

// 3. VIDEO CALL
function startVideoTimer() {
  if (videoTimer) clearInterval(videoTimer);
  videoSeconds = 0;
  videoTimer = setInterval(() => {
    videoSeconds++;
    const m = String(Math.floor(videoSeconds / 60)).padStart(2, "0");
    const s = String(videoSeconds % 60).padStart(2, "0");
    document.getElementById("video-timer").textContent = `● LIVE ${m}:${s}`;
  }, 1000);
}

async function toggleRealWebcam() {
  const vid = document.getElementById("local-video");
  const btn = document.getElementById("btn-webcam");
  if (localStream) {
    localStream.getTracks().forEach((t) => t.stop());
    localStream = null;
    vid.srcObject = null;
    btn.textContent = "📹 Webcam";
    return;
  }
  try {
    localStream = await navigator.mediaDevices.getUserMedia({ video: true, audio: false });
    vid.srcObject = localStream;
    btn.textContent = "📹 Stop Cam";
  } catch {
    showToast("⚠️ Camera blocked — using simulated mode.");
  }
}

function toggleMute() {
  isMuted = !isMuted;
  const btn = document.getElementById("btn-mute");
  btn.classList.toggle("off", isMuted);
  btn.textContent = isMuted ? "🔇 Muted" : "🎤 Mic On";
}

function stopVideoCallMedia() {
  if (videoTimer) { clearInterval(videoTimer); videoTimer = null; }
  if (localStream) { localStream.getTracks().forEach((t) => t.stop()); localStream = null; }
}

function endVideoCall() {
  stopVideoCallMedia();
  showToast("📞 Teleconsultation ended.");
  switchView("dashboard");
}

// 4. MESSAGES, EMR, PRESCRIPTIONS
async function sendMedicalMessage(e) {
  e.preventDefault();
  const isDoc = currentUser.role === "doctor";
  if (isDoc && !assignedPatient) {
    return showToast("⚠️ Belum ada pesakit membuat tempahan dengan anda.");
  }

  const input = document.getElementById("msg-input");
  const text = input.value.trim();
  if (!text) return;

  const { error } = await sb.from("hp_messages").insert({
    patient_email: isDoc ? assignedPatient.email : currentUser.email,
    sender_name: currentUser.full_name,
    sender_role: currentUser.role,
    message_text: text
  });
  if (error) return showToast("❌ Error: " + error.message);
  input.value = "";
  refreshAllData();
}

async function saveMedicalRecord(e) {
  e.preventDefault();
  if (!assignedPatient) {
    return showToast("⚠️ Belum ada pesakit ditugaskan untuk dikemas kini.");
  }

  const { error } = await sb.from("hp_medical_records").upsert(
    {
      patient_email: assignedPatient.email,
      patient_name: assignedPatient.name,
      blood_type: document.getElementById("emr-blood").value,
      allergies: document.getElementById("emr-allergies").value,
      diagnosis: document.getElementById("emr-diagnosis").value,
      clinical_notes: document.getElementById("emr-notes").value,
      updated_by: currentUser.full_name
    },
    { onConflict: "patient_email" }
  );
  if (error) return showToast("❌ Error: " + error.message);
  showToast(`💾 Digital Medical Record for ${assignedPatient.name} updated!`);
  refreshAllData();
}

async function issuePrescription(e) {
  e.preventDefault();
  if (!assignedPatient) {
    return showToast("⚠️ Belum ada pesakit membuat tempahan dengan anda.");
  }

  const rx = {
    rx_code: "RX-" + Math.floor(1000 + Math.random() * 8999),
    patient_email: assignedPatient.email,
    patient_name: assignedPatient.name,
    doctor_name: currentUser.full_name,
    medication: document.getElementById("rx-med").value,
    dosage: document.getElementById("rx-dosage").value,
    duration: document.getElementById("rx-duration").value,
    notes: document.getElementById("rx-notes").value || "Follow dosage instructions.",
    pharmacy_branch: document.getElementById("rx-pharmacy").value,
    pharmacy_status: "Sent to Pharmacy"
  };

  const { error } = await sb.from("hp_prescriptions").insert(rx);
  if (error) return showToast("❌ Error: " + error.message);
  e.target.reset();
  showToast(`💊 E-Prescription ${rx.rx_code} sent for ${assignedPatient.name}!`);
  refreshAllData();
}

async function advancePharmacyStatus(id, currentStatus) {
  const next = currentStatus === "Sent to Pharmacy" ? "Preparing Medication" : "Ready for Pickup";
  await sb.from("hp_prescriptions").update({ pharmacy_status: next }).eq("id", id);
  showToast("🏪 Pharmacy status: " + next);
  refreshAllData();
}

// 5. SYNC DATA IKUT AKAUN (PDPA ISOLATION)
async function refreshAllData() {
  if (!isCloud || !currentUser) return;
  const isDoc = currentUser.role === "doctor";

  let appts = [], rxs = [], msgs = [], rec = null;

  if (isDoc) {
    const [aRes, rRes] = await Promise.all([
      sb.from("hp_appointments").select("*").ilike("doctor_name", `%${currentUser.full_name}%`).order("created_at", { ascending: false }),
      sb.from("hp_prescriptions").select("*").ilike("doctor_name", `%${currentUser.full_name}%`).order("created_at", { ascending: false })
    ]);

    appts = aRes.data || [];
    rxs = rRes.data || [];

    const myPatientEmails = [...new Set(appts.map((a) => a.patient_email))];
    assignedPatient = appts.length ? { email: appts[0].patient_email, name: appts[0].patient_name } : null;

    if (myPatientEmails.length > 0) {
      const [mRes, eRes] = await Promise.all([
        sb.from("hp_messages").select("*").in("patient_email", myPatientEmails).order("created_at", { ascending: true }),
        sb.from("hp_medical_records").select("*").eq("patient_email", assignedPatient.email).maybeSingle()
      ]);
      msgs = mRes.data || [];
      rec = eRes.data;
    }
  } else {
    const [aRes, rRes, mRes, eRes] = await Promise.all([
      sb.from("hp_appointments").select("*").eq("patient_email", currentUser.email).order("created_at", { ascending: false }),
      sb.from("hp_prescriptions").select("*").eq("patient_email", currentUser.email).order("created_at", { ascending: false }),
      sb.from("hp_messages").select("*").eq("patient_email", currentUser.email).order("created_at", { ascending: true }),
      sb.from("hp_medical_records").select("*").eq("patient_email", currentUser.email).maybeSingle()
    ]);

    appts = aRes.data || [];
    rxs = rRes.data || [];
    msgs = mRes.data || [];
    rec = eRes.data;
  }

  document.getElementById("stat-appts").textContent = appts.length;
  document.getElementById("stat-rxs").textContent = rxs.length;
  document.getElementById("stat-msgs").textContent = msgs.length;

  document.getElementById("appointments-tbody").innerHTML =
    appts
      .map(
        (a) => `
      <tr>
        <td><strong>${a.booking_ref}</strong></td>
        <td><strong>${a.patient_name}</strong><br/><span style="font-size:0.76rem; color:var(--muted);">${a.doctor_name}</span></td>
        <td>${a.consult_type}<br/><span style="font-size:0.76rem; color:var(--muted);">${a.appt_date} • ${a.appt_time}</span></td>
        <td><span class="badge ${a.triage_level === "URGENT" ? "badge-red" : a.triage_level === "Moderate" ? "badge-amber" : "badge-green"}">${a.triage_level}</span></td>
        <td><strong>RM ${Number(a.total_paid).toFixed(2)}</strong> ${a.promo_code ? `<span class="badge badge-blue">${a.promo_code}</span>` : ""}</td>
        <td><button class="btn btn-primary btn-sm" onclick="switchView('video')">Join Video</button></td>
      </tr>`
      )
      .join("") || `<tr><td colspan="6" style="text-align:center; color:var(--muted); padding:24px;">No appointments yet.</td></tr>`;

  const chatEl = document.getElementById("medical-chat-list");
  chatEl.innerHTML =
    msgs
      .map((m) => {
        const mine = m.sender_role === currentUser.role;
        return `<div class="msg-bubble ${mine ? "mine" : "other"}"><div class="msg-meta">${m.sender_name} (${m.sender_role})</div><div>${m.message_text}</div></div>`;
      })
      .join("") ||
    `<div style="margin:auto; text-align:center; color:var(--muted); font-size:0.86rem;">No medical messages yet.</div>`;
  chatEl.scrollTop = chatEl.scrollHeight;

  if (rec) {
    document.getElementById("emr-name").value = rec.patient_name || currentUser.full_name;
    document.getElementById("emr-blood").value = rec.blood_type || "";
    document.getElementById("emr-allergies").value = rec.allergies || "";
    document.getElementById("emr-diagnosis").value = rec.diagnosis || "";
    document.getElementById("emr-notes").value = rec.clinical_notes || "";
    document.getElementById("emr-updated-by").textContent = "Updated by " + (rec.updated_by || "Doctor");
  } else {
    document.getElementById("emr-name").value = isDoc ? "No assigned patient yet" : currentUser.full_name;
    document.getElementById("emr-blood").value = "";
    document.getElementById("emr-allergies").value = "";
    document.getElementById("emr-diagnosis").value = "";
    document.getElementById("emr-notes").value = "";
    document.getElementById("emr-updated-by").textContent = isDoc ? "No Patient Assigned" : "New Patient Record";
  }

  document.getElementById("prescriptions-list").innerHTML =
    rxs
      .map(
        (r) => `
      <div class="item-row">
        <div>
          <strong>${r.medication}</strong> <span class="badge badge-blue">${r.rx_code}</span>
          <div style="font-size:0.82rem; color:var(--muted);">${r.dosage} (${r.duration}) • Patient: ${r.patient_name} • By ${r.doctor_name}</div>
          <div style="font-size:0.8rem; margin-top:4px;">🏪 <strong>${r.pharmacy_branch}</strong> — ${r.notes}</div>
        </div>
        <div style="display:flex; flex-direction:column; gap:6px; align-items:flex-end;">
          <span class="badge ${r.pharmacy_status === "Ready for Pickup" ? "badge-green" : "badge-amber"}">${r.pharmacy_status}</span>
          ${r.pharmacy_status !== "Ready for Pickup" ? `<button class="btn btn-outline btn-sm" onclick="advancePharmacyStatus(${r.id}, '${r.pharmacy_status}')">🏪 Simulate Pharmacy Update →</button>` : ""}
        </div>
      </div>`
      )
      .join("") || `<p style="color:var(--muted); font-size:0.88rem;">No prescriptions issued yet.</p>`;
}
