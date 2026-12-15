import { auth, db, EMAIL_DOMAIN } from "./firebase-config.js";
import {
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
  onAuthStateChanged,
  signOut
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
import { doc, getDoc, setDoc, updateDoc, serverTimestamp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";
import { initProfilView, showBerandaView } from "./profil.js";
import { showPengelolaView } from "./panel-pengelola.js";
import { showVerifikatorView } from "./panel-verifikator.js";

const loader = document.getElementById("global-loader");
const setLoading = (show) => loader.classList.toggle("hidden", !show);

// Helper Toggle Mata Password
document.querySelectorAll("[data-toggle-pw]").forEach((btn) => {
  btn.addEventListener("click", () => {
    const input = document.getElementById(btn.dataset.togglePw);
    const isPw = input.type === "password";
    input.type = isPw ? "text" : "password";
    btn.innerHTML = isPw ? '<i class="fa-regular fa-eye-slash"></i>' : '<i class="fa-regular fa-eye"></i>';
  });
});

// Modal Pendaftaran
const regModal = document.getElementById("register-modal");
const regNipInput = document.getElementById("reg-nip");
const regInfoBox = document.getElementById("reg-info-box");
const regForm = document.getElementById("register-form");

let verifiedPegawai = null;
let isRegistering = false;

document.getElementById("btn-open-register").addEventListener("click", () => {
  regModal.classList.remove("hidden");
  regNipInput.value = "";
  regInfoBox.classList.add("hidden");
  regForm.classList.add("hidden");
  verifiedPegawai = null;
});

document.getElementById("btn-close-register").addEventListener("click", () => {
  regModal.classList.add("hidden");
});

// Cek NIP di ref_pegawai
document.getElementById("btn-cek-nip").addEventListener("click", async () => {
  const nip = regNipInput.value.trim();
  if (!/^\d{18}$/.test(nip)) {
    return Swal.fire("NIP Tidak Valid", "NIP harus terdiri dari 18 digit angka.", "warning");
  }

  setLoading(true);
  try {
    const snap = await getDoc(doc(db, "ref_pegawai", nip));
    if (!snap.exists()) {
      regInfoBox.classList.add("hidden");
      regForm.classList.add("hidden");
      return Swal.fire("NIP Tidak Ditemukan", "NIP Anda belum terdaftar di database referensi pegawai. Silakan hubungi Admin.", "error");
    }

    const data = snap.data();

    if (data.sudah_daftar) {
      regInfoBox.classList.add("hidden");
      regForm.classList.add("hidden");
      return Swal.fire(
        "Sudah Terdaftar",
        "Anda telah terdaftar sebelumnya. Silakan langsung login atau hubungi Admin jika lupa password.",
        "info"
      );
    }

    document.getElementById("reg-nama").textContent = data.nama;
    document.getElementById("reg-status").textContent = data.status_kepegawaian;
    regInfoBox.classList.remove("hidden");

    if (data.status_kepegawaian === "PPPKPW") {
      regForm.classList.add("hidden");
      return Swal.fire(
        "Belum Berlaku",
        "Mohon maaf, layanan kepegawaian ini belum berlaku bagi PPPK Paruh Waktu.",
        "warning"
      );
    }

    // PNS atau PPPK & belum terdaftar
    verifiedPegawai = { nip, ...data };
    regForm.classList.remove("hidden");
  } catch (err) {
    console.error(err);
    Swal.fire("Gagal", "Terjadi kesalahan saat memeriksa NIP.", "error");
  } finally {
    setLoading(false);
  }
});

// Submit Pendaftaran
regForm.addEventListener("submit", async (e) => {
  e.preventDefault();
  if (!verifiedPegawai) return;

  const password = document.getElementById("reg-password").value;
  // Validasi minimal 8 karakter, gabungan huruf dan angka
  if (!/^(?=.*[A-Za-z])(?=.*\d).{8,}$/.test(password)) {
    return Swal.fire("Password Lemah", "Password wajib minimal 8 karakter dan merupakan gabungan huruf serta angka.", "warning");
  }

  // Konfirmasi Screenshot sebelum buat akun
  const confirm = await Swal.fire({
    title: "Catat / Screenshot Akun Anda",
    html: `
      <div class="text-left bg-slate-100 p-3 rounded-lg text-sm space-y-1">
        <p><strong>NIP:</strong> ${verifiedPegawai.nip}</p>
        <p><strong>Password:</strong> ${password}</p>
      </div>
      <p class="text-xs text-slate-500 mt-3">Pastikan Anda sudah mencatat atau men-screenshot password di atas agar tidak lupa.</p>
    `,
    icon: "info",
    showCancelButton: true,
    reverseButtons: true,
    cancelButtonText: "Batal",
    cancelButtonColor: "#64748b",
    confirmButtonText: "Ya, Buat Akun",
    confirmButtonColor: "#059669"
  });

  if (!confirm.isConfirmed) return;

  isRegistering = true;
  regModal.classList.add("hidden");
  setLoading(true);
  try {
    const email = `${verifiedPegawai.nip}${EMAIL_DOMAIN}`;
    const cred = await createUserWithEmailAndPassword(auth, email, password);

    // Simpan dokumen awal users/{uid}
    // Cek apakah Pengelola pernah menginputkan data profil titipan untuk NIP ini
    let dataTitipan = {};
    let sudahLengkap = false;
    try {
      const titipSnap = await getDoc(doc(db, "profil_titipan", verifiedPegawai.nip));
      if (titipSnap.exists()) {
        dataTitipan = titipSnap.data();
        sudahLengkap = true;
      }
    } catch (e) {}

    const userDocData = {
      ...dataTitipan,
      nip: verifiedPegawai.nip,
      nama: verifiedPegawai.nama,
      status_kepegawaian: verifiedPegawai.status_kepegawaian,
      role: "pengusul",
      aktif: true,
      profil_lengkap: sudahLengkap,
      created_at: serverTimestamp()
    };

    // Simpan dokumen users/{uid} (otomatis terisi jika ada profil_titipan)
    await setDoc(doc(db, "users", cred.user.uid), userDocData);

    // Tandai sudah_daftar di ref_pegawai
    await updateDoc(doc(db, "ref_pegawai", verifiedPegawai.nip), {
      sudah_daftar: true
    });

    isRegistering = false;
    window.CURRENT_USER = { uid: cred.user.uid, ...userDocData };
    document.getElementById("auth-section").classList.add("hidden");
    document.getElementById("app-section").classList.remove("hidden");
    document.getElementById("nav-user-role").textContent = "Pengusul";
    document.getElementById("nav-group-pengusul").classList.remove("hidden");
    document.getElementById("nav-group-pengelola").classList.add("hidden");
    document.getElementById("nav-group-admin").classList.add("hidden");

    if (!sudahLengkap) {
      await initProfilView(window.CURRENT_USER, true);
    } else {
      showBerandaView(window.CURRENT_USER);
    }

    Swal.fire(
      "Berhasil!",
      sudahLengkap
        ? "Akun berhasil dibuat. Data profil dan riwayat usulan Anda dari Pengelola SKPD sudah otomatis dimuat!"
        : "Akun berhasil dibuat. Silakan lengkapi profil Anda.",
      "success"
    );
  } catch (err) {
    console.error(err);
    isRegistering = false;
    Swal.fire("Gagal Mendaftar", err.message, "error");
  } finally {
    setLoading(false);
  }
});

// Login
document.getElementById("login-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const rawInput = document.getElementById("login-nip").value.trim().toLowerCase();
  const password = document.getElementById("login-password").value;
  const email = rawInput.includes("@") ? rawInput : `${rawInput}${EMAIL_DOMAIN}`;

  setLoading(true);
  try {
    await signInWithEmailAndPassword(auth, email, password);
  } catch (err) {
    Swal.fire("Login Gagal", "NIP/Username atau Password salah. Pastikan Anda telah terdaftar. Hubungi Admin jika lupa password.", "error");
  } finally {
    setLoading(false);
  }
});

// Logout
document.getElementById("btn-logout").addEventListener("click", async () => {
  const res = await Swal.fire({
    title: "Keluar dari aplikasi?",
    icon: "question",
    showCancelButton: true,
    reverseButtons: true,
    cancelButtonText: "Batal",
    cancelButtonColor: "#64748b",
    confirmButtonText: "Ya, Keluar",
    confirmButtonColor: "#e11d48"
  });
  if (res.isConfirmed) await signOut(auth);
});

// Pantau Status Login & Gerbang Profil
onAuthStateChanged(auth, async (user) => {
  const authSec = document.getElementById("auth-section");
  const appSec = document.getElementById("app-section");

  if (!user) {
    authSec.classList.remove("hidden");
    appSec.classList.add("hidden");
    return;
  }

  if (isRegistering) return;

  setLoading(true);
  try {
    const userSnap = await getDoc(doc(db, "users", user.uid));
    if (!userSnap.exists()) {
      await signOut(auth);
      return;
    }

    const userData = { uid: user.uid, ...userSnap.data() };

    // Cek jika akun dinonaktifkan oleh Super Admin
    if (userData.aktif === false) {
      await signOut(auth);
      return Swal.fire("Akun Nonaktif", "Akun Anda sedang dinonaktifkan. Hubungi Admin BKPSDM.", "error");
    }

    window.CURRENT_USER = userData;
    authSec.classList.add("hidden");
    appSec.classList.remove("hidden");

    const role = userData.role;
    // Sembunyikan semua grup menu dulu
    document.getElementById("nav-group-pengusul").classList.add("hidden");
    document.getElementById("nav-group-pengelola").classList.add("hidden");
    document.getElementById("nav-group-admin").classList.add("hidden");

    if (role === "pengusul") {
      document.getElementById("nav-user-role").textContent = "Pengusul";
      document.getElementById("nav-group-pengusul").classList.remove("hidden");
      if (!userData.profil_lengkap) {
        await initProfilView(userData, true);
      } else {
        showBerandaView(userData);
      }
    } else if (role === "pengelola") {
      const labelSkpd = userData.unor_singkatan || userData.unor_induk || "SKPD";
      document.getElementById("nav-user-role").textContent = `Pengelola – ${labelSkpd}`;
      document.getElementById("nav-group-pengelola").classList.remove("hidden");
      await showPengelolaView(userData, "beranda");
    } else {
      // Verifikator, Pemantau, Super Admin
      const labelRole =
        role === "superadmin" ? "Super Admin – BKPSDM" :
        role === "verifikator" ? "Verifikator – BKPSDM" :
        "Pemantau – Pimpinan";
      document.getElementById("nav-user-role").textContent = labelRole;
      document.getElementById("nav-group-admin").classList.remove("hidden");
      document.getElementById("btn-adm-pengaturan").classList.toggle("hidden", role !== "superadmin");
      await showVerifikatorView(userData, "beranda");
    }
  } finally {
    setLoading(false);
  }
});
