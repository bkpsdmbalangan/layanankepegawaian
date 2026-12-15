import { db } from "./firebase-config.js";
import { doc, getDoc, setDoc, updateDoc, serverTimestamp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";
import {
  REF_JENIS_UNIT_KERJA, REF_GOLONGAN_PNS, REF_GOLONGAN_PPPK,
  REF_JENJANG_JF, REF_JENIS_JABATAN
} from "./referensi-statis.js";
import { initBerandaUsulan } from "./usulan-core.js";

const viewProfil = document.getElementById("view-profil");
const viewBeranda = document.getElementById("view-beranda");
const warningBanner = document.getElementById("profil-warning-banner");

const fillSelect = (elId, items, selectedVal = "") => {
  const el = document.getElementById(elId);
  el.innerHTML = `<option value="">-- Pilih --</option>` +
    items.map((item) => `<option value="${item}" ${item === selectedVal ? "selected" : ""}>${item}</option>`).join("");
};

// Ambil Master Referensi dengan cache localStorage (hemat read Firestore)
export async function getMasterList(docId) {
  const cacheKey = `ref_master_${docId}`;
  const cached = localStorage.getItem(cacheKey);
  if (cached) {
    try {
      const parsed = JSON.parse(cached);
      if (Date.now() - parsed.ts < 86400000 && Array.isArray(parsed.items)) return parsed.items;
    } catch (e) {}
  }
  const snap = await getDoc(doc(db, "ref_master", docId));
  const items = snap.exists() && Array.isArray(snap.data().items) ? snap.data().items : [];
  localStorage.setItem(cacheKey, JSON.stringify({ ts: Date.now(), items }));
  return items;
}

export async function initProfilView(userData, isLocked = false) {
  viewBeranda.classList.add("hidden");
  viewProfil.classList.remove("hidden");
  warningBanner.classList.toggle("hidden", !isLocked);

  document.getElementById("prof-nip").value = userData.nip;
  document.getElementById("prof-nama").value = userData.nama || "";
  document.getElementById("prof-status").value = userData.status_kepegawaian;
  document.getElementById("prof-wa").value = userData.no_wa || "";
  const profWaInput = document.getElementById("prof-wa");
  profWaInput.value = userData.no_wa || "";
  profWaInput.oninput = (e) => {
    e.target.value = e.target.value.replace(/\D/g, "").slice(0, 15);
  };
  document.getElementById("prof-tmt-gol").value = userData.tmt_golongan || "";
  document.getElementById("prof-tempat-lahir").value = userData.tempat_lahir || "";
  document.getElementById("prof-tgl-lahir").value = userData.tanggal_lahir || "";
  document.getElementById("prof-tmt-jab").value = userData.tmt_jabatan || "";
  document.getElementById("prof-nama-unit").value = userData.nama_unit_kerja || "";
  document.getElementById("view-pengelola").classList.add("hidden");

  // 1. Jenis Unit Kerja -> kontrol tampilan Nama Unit Kerja
  fillSelect("prof-jenis-unit", REF_JENIS_UNIT_KERJA, userData.jenis_unit_kerja);
  const toggleNamaUnit = (val) => {
    const wrap = document.getElementById("wrap-nama-unit");
    const inp = document.getElementById("prof-nama-unit");
    const isUnorInduk = !val || val === "Unor Induk";
    wrap.classList.toggle("hidden", isUnorInduk);
    inp.required = !isUnorInduk;
    if (isUnorInduk) inp.value = "";
  };
  toggleNamaUnit(userData.jenis_unit_kerja);
  document.getElementById("prof-jenis-unit").onchange = (e) => toggleNamaUnit(e.target.value);

  // 2. Unor Induk
  const listUnor = await getMasterList("unor_induk");
  fillSelect("prof-unor", listUnor, userData.unor_induk);

  // 3 & 4. Golongan & Pangkat Otomatis (PNS)
  const isPns = userData.status_kepegawaian === "PNS";
  const wrapPangkat = document.getElementById("wrap-pangkat");
  wrapPangkat.classList.toggle("hidden", !isPns);

  const listGol = isPns ? REF_GOLONGAN_PNS.map((g) => g.gol) : REF_GOLONGAN_PPPK;
  fillSelect("prof-golongan", listGol, userData.golongan);

  const syncPangkat = (golVal) => {
    if (!isPns) return;
    const found = REF_GOLONGAN_PNS.find((g) => g.gol === golVal);
    document.getElementById("prof-pangkat").value = found ? found.pangkat : "";
  };
  syncPangkat(userData.golongan);
  document.getElementById("prof-golongan").onchange = (e) => syncPangkat(e.target.value);

  // 8 & 9. Jenis Jabatan, Nama Jabatan, & Jenjang JF
  fillSelect("prof-jenis-jabatan", REF_JENIS_JABATAN, userData.jenis_jabatan);
  fillSelect("prof-jenjang-jf", REF_JENJANG_JF, userData.jenjang_jf);

  const updateJabatanField = async (jenis, selectedJab = "") => {
    const wrapJF = document.getElementById("wrap-jenjang-jf");
    const selectJF = document.getElementById("prof-jenjang-jf");

    if (jenis === "Fungsional") {
      wrapJF.classList.remove("hidden");
      selectJF.required = true;
      fillSelect("prof-nama-jabatan", await getMasterList("jabatan_fungsional"), selectedJab);
    } else if (jenis === "Struktural") {
      wrapJF.classList.add("hidden");
      selectJF.required = false;
      fillSelect("prof-nama-jabatan", await getMasterList("jabatan_struktural"), selectedJab);
    } else {
      wrapJF.classList.add("hidden");
      selectJF.required = false;
      fillSelect("prof-nama-jabatan", await getMasterList("jabatan_pelaksana"), selectedJab);
    }
  };
  await updateJabatanField(userData.jenis_jabatan || "Pelaksana", userData.nama_jabatan);
  document.getElementById("prof-jenis-jabatan").onchange = (e) => updateJabatanField(e.target.value);
}

export function showBerandaView(userData) {
  viewProfil.classList.add("hidden");
  viewBeranda.classList.remove("hidden");
  document.getElementById("dash-nama").innerHTML =
    `${userData.nama} <span class="text-white/40 font-normal">/</span> <span class="font-semibold text-slate-200">${userData.nip}</span>`;
  const jabLengkap = userData.jenis_jabatan === "Fungsional" && userData.jenjang_jf
    ? `${userData.nama_jabatan} ${userData.jenjang_jf}`
    : (userData.nama_jabatan || "-");

  document.getElementById("dash-info").textContent =
    `${jabLengkap} • ${userData.unor_induk || "-"}`;
  document.getElementById("view-pengelola").classList.add("hidden");
  initBerandaUsulan(userData);
}

// Navigasi Navbar
document.getElementById("btn-nav-profil").addEventListener("click", () => {
  if (window.CURRENT_USER) initProfilView(window.CURRENT_USER, !window.CURRENT_USER.profil_lengkap);
});
document.getElementById("btn-nav-beranda").addEventListener("click", () => {
  if (!window.CURRENT_USER?.profil_lengkap) {
    return Swal.fire("Profil Belum Lengkap", "Lengkapi dan simpan profil terlebih dahulu.", "warning");
  }
  showBerandaView(window.CURRENT_USER);
});

// Simpan Profil
document.getElementById("profil-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const user = window.CURRENT_USER;
  if (!user) return;

  const jenisUnit = document.getElementById("prof-jenis-unit").value;
  const jenisJabatan = document.getElementById("prof-jenis-jabatan").value;

  const noWa = document.getElementById("prof-wa").value.replace(/\D/g, "").trim();
  if (noWa.length < 9 || noWa.length > 15) {
    return Swal.fire("Nomor WA Tidak Valid", "Masukkan nomor WA berupa angka tanpa spasi (9–15 digit).", "warning");
  }

  const payload = {
    jenis_unit_kerja: jenisUnit,
    nama_unit_kerja: jenisUnit === "Unor Induk" ? "" : document.getElementById("prof-nama-unit").value.trim(),
    unor_induk: document.getElementById("prof-unor").value,
    golongan: document.getElementById("prof-golongan").value,
    pangkat: user.status_kepegawaian === "PNS" ? document.getElementById("prof-pangkat").value : "",
    tmt_golongan: document.getElementById("prof-tmt-gol").value,
    tempat_lahir: document.getElementById("prof-tempat-lahir").value.trim(),
    tanggal_lahir: document.getElementById("prof-tgl-lahir").value,
    jenis_jabatan: jenisJabatan,
    nama_jabatan: document.getElementById("prof-nama-jabatan").value,
    jenjang_jf: jenisJabatan === "Fungsional" ? document.getElementById("prof-jenjang-jf").value : "",
    tmt_jabatan: document.getElementById("prof-tmt-jab").value,
    no_wa: noWa,
    profil_lengkap: true,
    updated_at: serverTimestamp()
  };

  try {
    await updateDoc(doc(db, "users", user.uid), payload);
    await setDoc(doc(db, "profil_titipan", user.nip), {
      ...payload,
      nip: user.nip,
      nama: user.nama,
      status_kepegawaian: user.status_kepegawaian,
      sumber_profil: "pengusul"
    }, { merge: true });
    window.CURRENT_USER = { ...user, ...payload };
    Swal.fire("Tersimpan!", "Profil Anda berhasil diperbarui.", "success");
    showBerandaView(window.CURRENT_USER);
  } catch (err) {
    console.error(err);
    Swal.fire("Gagal", "Tidak dapat menyimpan profil.", "error");
  }
});
