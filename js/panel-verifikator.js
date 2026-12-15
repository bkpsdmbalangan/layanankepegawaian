import { auth, db, EMAIL_DOMAIN } from "./firebase-config.js";
import { initializeApp, deleteApp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js";
import { getAuth, createUserWithEmailAndPassword, signOut } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
import {
  collection, query, where, getDocs, getDoc, doc, updateDoc, deleteDoc, setDoc, serverTimestamp, arrayUnion
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";
import { GAS_GDRIVE_URL } from "./layanan-forms.js";
import { REF_GOLONGAN_PNS, getStatusBadgeClass } from "./referensi-statis.js";

const loader = document.getElementById("global-loader");
const setLoading = (show) => loader.classList.toggle("hidden", !show);

let allUsulanList = [];
let lastFilteredList = [];

let admCurrentPage = 1;
let admPageSize = 10;

function renderSmartPagination({ totalItems, currentPage, pageSize, infoElId, controlsElId, onPageChange }) {
  const infoEl = document.getElementById(infoElId);
  const ctrlEl = document.getElementById(controlsElId);
  if (!infoEl || !ctrlEl) return;

  if (totalItems === 0) {
    infoEl.textContent = "Menampilkan 0 dari 0 data";
    ctrlEl.innerHTML = "";
    return;
  }

  if (pageSize === "all") {
    infoEl.textContent = `Menampilkan 1–${totalItems} dari ${totalItems} data`;
    ctrlEl.innerHTML = "";
    return;
  }

  const totalPages = Math.max(1, Math.ceil(totalItems / pageSize));
  const safePage = Math.min(Math.max(1, currentPage), totalPages);
  const startIdx = (safePage - 1) * pageSize;
  const endIdx = Math.min(startIdx + pageSize, totalItems);

  infoEl.textContent = `Menampilkan ${startIdx + 1}–${endIdx} dari ${totalItems} data`;

  if (totalPages <= 1) {
    ctrlEl.innerHTML = "";
    return;
  }

  const pages = [];
  for (let p = 1; p <= totalPages; p++) {
    if (p === 1 || p === totalPages || (p >= safePage - 1 && p <= safePage + 1)) {
      pages.push(p);
    } else if (pages[pages.length - 1] !== "...") {
      pages.push("...");
    }
  }

  const btnBase = "px-2.5 py-1 rounded-lg border text-xs font-semibold transition";
  const prevDisabled = safePage === 1;
  const nextDisabled = safePage === totalPages;

  let html = `<button type="button" data-pg="${safePage - 1}" ${prevDisabled ? "disabled" : ""}
    class="${btnBase} ${prevDisabled ? "border-slate-200 text-slate-300 cursor-not-allowed" : "border-slate-300 bg-white text-slate-700 hover:bg-slate-100"}">
    <i class="fa-solid fa-chevron-left"></i>
  </button>`;

  pages.forEach((p) => {
    if (p === "...") {
      html += `<span class="px-1.5 text-slate-400">...</span>`;
    } else {
      const isAct = p === safePage;
      html += `<button type="button" data-pg="${p}"
        class="${btnBase} ${isAct ? "bg-[#132F5B] border-[#132F5B] text-white" : "border-slate-300 bg-white text-slate-700 hover:bg-slate-100"}">
        ${p}
      </button>`;
    }
  });

  html += `<button type="button" data-pg="${safePage + 1}" ${nextDisabled ? "disabled" : ""}
    class="${btnBase} ${nextDisabled ? "border-slate-200 text-slate-300 cursor-not-allowed" : "border-slate-300 bg-white text-slate-700 hover:bg-slate-100"}">
    <i class="fa-solid fa-chevron-right"></i>
  </button>`;

  ctrlEl.innerHTML = html;
  ctrlEl.querySelectorAll("button[data-pg]").forEach((btn) => {
    btn.addEventListener("click", () => {
      if (!btn.disabled) onPageChange(Number(btn.dataset.pg));
    });
  });
}

let activeVervalItem = null;
let daftarPeriodeObj = [];
let daftarPeriodeAktif = ["1 Februari 2027", "1 April 2027"];
let unorShortMap = {}; // { "Dinas Pendidikan dan Kebudayaan": "DISDIKBUD", ... }
let unorMasterList = [];     // Daftar nama lengkap SKPD dari ref_master/unor_induk
let unorArrayField = "daftar"; // Otomatis mendeteksi nama field array yang dipakai di Firestore

function escapeHtml(str = "") {
  return String(str).replace(/[&<>"']/g, (m) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[m]));
}

function formatWaktuID(ts) {
  if (!ts) return "";
  const d = typeof ts.toDate === "function" ? ts.toDate() : new Date(ts);
  if (isNaN(d)) return "";
  return d.toLocaleDateString("id-ID", { day: "2-digit", month: "short", year: "numeric" }) + ", " +
    d.toLocaleTimeString("id-ID", { hour: "2-digit", minute: "2-digit", hour12: false }) + " WITA";
}

function formatTglSingkat(tglStr) {
  if (!tglStr) return "";
  const parts = String(tglStr).split("-");
  return parts.length === 3 ? `${parts[2]}-${parts[1]}-${parts[0]}` : tglStr;
}

// Ambil tag nama pendek verifikator dari username/email (misal rini@simpelblg.id -> rini)
function getVerifikatorTag() {
  const email = auth.currentUser?.email || "";
  if (email.includes("@")) return email.split("@")[0];
  return (window.CURRENT_USER?.nama || "verifikator").split(" ")[0].toLowerCase();
}

function getUnorPendek(namaLengkap = "") {
  return unorShortMap[namaLengkap] || namaLengkap || "-";
}

// Muat daftar SKPD & singkatan dari ref_master/unor_induk
async function loadUnorMap(forceReload = false) {
  if (!forceReload && unorMasterList.length > 0) return;
  try {
    const snap = await getDoc(doc(db, "ref_master", "unor_induk"));
    if (snap.exists()) {
      const data = snap.data();
      // Deteksi otomatis nama field array (daftar / items / data / dll.)
      const arrKey = Object.keys(data).find((k) => Array.isArray(data[k]));
      if (arrKey) {
        unorArrayField = arrKey;
        unorMasterList = data[arrKey].filter((x) => typeof x === "string");
      }
      unorShortMap = data.singkatan_map && typeof data.singkatan_map === "object"
        ? { ...data.singkatan_map }
        : {};
    }
  } catch (e) {
    console.error("Gagal memuat master unor_induk:", e);
  }
}

// Muat daftar periode dari settings/kp_periode
async function loadPeriodeSettings() {
  try {
    const snap = await getDoc(doc(db, "settings", "kp_periode"));
    if (snap.exists() && Array.isArray(snap.data().daftar) && snap.data().daftar.length > 0) {
      daftarPeriodeObj = snap.data().daftar;
    } else {
      daftarPeriodeObj = [
        { nama: "1 Februari 2027", aktif: true, mulai_wita: "", selesai_wita: "" },
        { nama: "1 April 2027", aktif: true, mulai_wita: "", selesai_wita: "" }
      ];
    }
  } catch (e) {
    daftarPeriodeObj = [
      { nama: "1 Februari 2027", aktif: true, mulai_wita: "", selesai_wita: "" },
      { nama: "1 April 2027", aktif: true, mulai_wita: "", selesai_wita: "" }
    ];
  }

  const aktif = daftarPeriodeObj.filter((p) => p.aktif).map((p) => p.nama);
  daftarPeriodeAktif = aktif.length > 0 ? aktif : daftarPeriodeObj.map((p) => p.nama);

  // Sinkronkan dropdown periode di Beranda, Rekap, & Modal Edit
  ["adm-dash-periode", "adm-filter-periode", "vve-periode"].forEach((id) => {
    const el = document.getElementById(id);
    if (!el) return;
    const prev = el.value;
    el.innerHTML = daftarPeriodeAktif.map((p) => `<option value="${escapeHtml(p)}">${escapeHtml(p)}</option>`).join("");
    if (prev && daftarPeriodeAktif.includes(prev)) el.value = prev;
  });

  // Isi dropdown Golongan sekali saja
  const selGol = document.getElementById("adm-filter-gol");
  if (selGol.options.length <= 1) {
    selGol.innerHTML = `<option value="">Semua Gol. Tujuan</option>` +
      REF_GOLONGAN_PNS.map((g) => `<option value="${g.gol}">${g.gol} (${g.pangkat})</option>`).join("");
  }
  const golOpts = `<option value="">-- Pilih --</option>` +
    REF_GOLONGAN_PNS.map((g) => `<option value="${g.gol}">${g.gol} - ${g.pangkat}</option>`).join("");
  document.getElementById("vve-gol-asal").innerHTML = golOpts;
  document.getElementById("vve-gol-tujuan").innerHTML = golOpts;
}

// Entry Point Panel Verifikator / Super Admin
export async function showVerifikatorView(userData, subTab = "beranda") {
  document.getElementById("view-profil").classList.add("hidden");
  document.getElementById("view-beranda").classList.add("hidden");
  document.getElementById("view-pengelola").classList.add("hidden");
  document.getElementById("view-verifikator").classList.remove("hidden");

  const roleText =
    userData.role === "superadmin" ? "Super Admin" :
    userData.role === "verifikator" ? "Verifikator" :
    "Pemantau (Mode Baca)";
  document.getElementById("adm-akun-info").textContent =
    `Login sebagai: ${userData.nama || "-"} (${getVerifikatorTag()}) • ${roleText}`;

  switchAdminTab(subTab);
  await loadUnorMap();
  await loadPeriodeSettings();
  await loadInstansiUsulan();
}

function switchAdminTab(tab) {
  ["beranda", "rekap", "pengaturan"].forEach((t) => {
    const panel = document.getElementById(`adm-sub-${t}`);
    if (panel) panel.classList.toggle("hidden", t !== tab);
    const btn = document.getElementById(`btn-adm-${t}`);
    if (btn) {
      btn.classList.toggle("text-amber-300", t === tab);
      btn.classList.toggle("bg-white/10", t === tab);
    }
  });
  if (tab === "pengaturan") {
    renderPengaturanPeriode();
    renderPengaturanSkpd();
    loadAdminUsers();
  }
}

// Query Hemat Spark: Muat semua SKPD khusus 1 periode terpilih
async function loadInstansiUsulan(periodeOverride) {
  const selectedPeriode = periodeOverride || document.getElementById("adm-filter-periode").value || daftarPeriodeAktif[0];
  document.getElementById("adm-dash-periode").value = selectedPeriode;
  document.getElementById("adm-filter-periode").value = selectedPeriode;

  setLoading(true);
  try {
    const q = query(collection(db, "usulan"), where("data_spesifik.periode_kp", "==", selectedPeriode));
    const snap = await getDocs(q);
    allUsulanList = snap.docs.map((d) => ({ id: d.id, ...d.data() }));

    populateUnorFilter();
    updateStatistikInstansi();
    renderTableVerifikator();
  } catch (err) {
    console.error(err);
    Swal.fire("Gagal Memuat Data", err.message, "error");
  } finally {
    setLoading(false);
  }
}

function populateUnorFilter() {
  const sel = document.getElementById("adm-filter-unor");
  const prev = sel.value;
  const uniqueUnor = Array.from(new Set(allUsulanList.map((u) => u.unor_induk).filter(Boolean))).sort();
  sel.innerHTML = `<option value="">Semua SKPD (${uniqueUnor.length})</option>` +
    uniqueUnor.map((u) => `<option value="${escapeHtml(u)}">${escapeHtml(getUnorPendek(u))}</option>`).join("");
  if (prev && uniqueUnor.includes(prev)) sel.value = prev;
}

function updateStatistikInstansi() {
  const total = allUsulanList.length;
  const belum = allUsulanList.filter((u) => u.status_bkpsdm === "Belum Diproses").length;
  const proses = allUsulanList.filter((u) =>
    [
      "Proses – Verval",
      "ACC – Profil/Berkas Sesuai",
      "ACC – Diinput ke SIASN",
      "ACC – Dikirim ke BKN",
      "Proses – Menunggu Pertek BKN",
      "Pertek BKN Terbit – Proses SK"
    ].includes(u.status_bkpsdm)
  ).length;
  const bts = allUsulanList.filter((u) => u.status_bkpsdm === "BTS – Perlu Perbaikan").length;
  const selesai = allUsulanList.filter((u) => u.status_bkpsdm === "Selesai – Terbit SK").length;
  const tms = allUsulanList.filter((u) => u.status_bkpsdm === "TMS – Ditolak/Ditunda/Batal").length;

  document.getElementById("stat-adm-total").textContent = total;
  document.getElementById("stat-adm-belum").textContent = belum;
  document.getElementById("stat-adm-proses").textContent = proses;
  document.getElementById("stat-adm-bts").textContent = bts;
  document.getElementById("stat-adm-selesai").textContent = selesai;
  document.getElementById("stat-adm-tms").textContent = tms;

  // Ringkasan sebaran per SKPD
  const countMap = {};
  allUsulanList.forEach((u) => {
    const key = u.unor_induk || "Lainnya";
    countMap[key] = (countMap[key] || 0) + 1;
  });
  const entries = Object.entries(countMap).sort((a, b) => b[1] - a[1]);
  const sumEl = document.getElementById("adm-skpd-summary");
  if (entries.length === 0) {
    sumEl.innerHTML = `<p class="text-slate-400 col-span-full">Belum ada usulan masuk pada periode ini.</p>`;
  } else {
    sumEl.innerHTML = entries.map(([unor, jml]) => `
      <div class="flex items-center justify-between px-3 py-2 rounded-xl bg-slate-50 border border-slate-200/80">
        <span class="font-semibold text-slate-700 truncate pr-2" title="${escapeHtml(unor)}">${escapeHtml(getUnorPendek(unor))}</span>
        <span class="px-2 py-0.5 rounded-full bg-[#132F5B] text-white font-bold text-[11px] shrink-0">${jml}</span>
      </div>
    `).join("");
  }
}

// Render Tabel 7 Kolom Verifikator
function renderTableVerifikator() {
  const tbody = document.getElementById("tbody-verifikator");
  const keyword = document.getElementById("adm-search").value.trim().toLowerCase();
  const unorFilter = document.getElementById("adm-filter-unor").value;
  const golFilter = document.getElementById("adm-filter-gol").value;
  const statusFilter = document.getElementById("adm-filter-status").value;
  const isSuperAdmin = window.CURRENT_USER?.role === "superadmin";
  const isPemantau = window.CURRENT_USER?.role === "pemantau";

  const filtered = allUsulanList.filter((u) => {
    const ds = u.data_spesifik || {};
    const matchText = !keyword ||
      (u.nama || "").toLowerCase().includes(keyword) ||
      (u.nip || "").includes(keyword) ||
      (ds.jenis_kp || "").toLowerCase().includes(keyword);
    const matchUnor = !unorFilter || u.unor_induk === unorFilter;
    const matchGol = !golFilter || ds.golongan_tujuan === golFilter;

    let matchStatus = true;
    if (statusFilter) {
      const [scope, val] = statusFilter.split("::");
      matchStatus = scope === "skpd" ? u.status_skpd === val : u.status_bkpsdm === val;
    }
    return matchText && matchUnor && matchGol && matchStatus;
  });

  lastFilteredList = filtered;

  if (filtered.length === 0) {
    tbody.innerHTML = `<tr><td colspan="7" class="px-4 py-10 text-center text-slate-400">Tidak ada data usulan yang sesuai dengan filter.</td></tr>`;
    renderSmartPagination({
      totalItems: 0,
      currentPage: 1,
      pageSize: admPageSize,
      infoElId: "adm-page-info",
      controlsElId: "adm-page-controls"
    });
    return;
  }

  const totalPages = admPageSize === "all" ? 1 : Math.max(1, Math.ceil(filtered.length / admPageSize));
  if (admCurrentPage > totalPages) admCurrentPage = totalPages;

  const pageItems = admPageSize === "all"
    ? filtered
    : filtered.slice((admCurrentPage - 1) * admPageSize, admCurrentPage * admPageSize);

  tbody.innerHTML = pageItems.map((u) => {
    const sp = u.snapshot_profil || {};
    const ds = u.data_spesifik || {};
    const tglSkpd = formatWaktuID(u.status_skpd_at || u.catatan_pengelola_at);
    const tglBkpsdm = formatWaktuID(u.status_bkpsdm_at || u.catatan_verifikator_at);
    const tglTanggapan = formatWaktuID(u.tanggapan_pengusul_at);
    const tglInternal = formatWaktuID(u.keterangan_internal_at);
    const verifikators = Array.isArray(u.verifikator_terlibat) ? u.verifikator_terlibat : [];

    return `
      <tr class="hover:bg-slate-50/80 transition">
        <!-- 1. Pengusul -->
        <td class="px-3.5 py-3">
          <p class="font-bold text-slate-900 leading-snug">${escapeHtml(u.nama)}</p>
          <p class="text-[11px] text-slate-500">${escapeHtml(u.nip)}</p>
          <p class="text-[11px] text-slate-600 mt-0.5">
            <strong>${escapeHtml(sp.golongan || "-")}</strong>${sp.tmt_golongan ? ` <span class="text-slate-500">• TMT ${escapeHtml(formatTglSingkat(sp.tmt_golongan))}</span>` : ""}
          </p>
          <p class="text-[11px] font-semibold text-[#132F5B] mt-0.5" title="${escapeHtml(u.unor_induk || "")}">${escapeHtml(getUnorPendek(u.unor_induk))}</p>
          <div class="mt-1.5">
            ${u.dibuat_oleh_pengelola
              ? `<span class="inline-block px-2 py-0.5 rounded-full text-[10px] font-semibold bg-amber-100 text-amber-800 border border-amber-200">Usul Pengelola</span>`
              : `<span class="inline-block px-2 py-0.5 rounded-full text-[10px] font-semibold bg-emerald-100 text-emerald-800 border border-emerald-200">Usul Mandiri</span>`
            }
          </div>
        </td>

        <!-- 2. Golongan Tujuan -->
        <td class="px-3.5 py-3">
          <p class="font-bold text-slate-800">${escapeHtml(ds.golongan_tujuan || "-")}</p>
          <p class="text-[11px] text-slate-500 mt-0.5">(${escapeHtml(ds.jenis_kp || "-")})</p>
        </td>

        <!-- 3. Status SKPD -->
        <td class="px-3.5 py-3 space-y-1">
          <span class="inline-block px-2 py-0.5 rounded-full text-[11px] font-semibold ${getStatusBadgeClass(u.status_skpd)}">${escapeHtml(u.status_skpd)}</span>
          ${u.catatan_pengelola ? `<p class="text-[11px] text-slate-600 whitespace-pre-line leading-snug">${escapeHtml(u.catatan_pengelola)}</p>` : ""}
          ${tglSkpd ? `<p class="text-[10px] text-slate-400"><i class="fa-regular fa-clock mr-1"></i>${tglSkpd}</p>` : ""}
        </td>

        <!-- 4. Status BKPSDM -->
        <td class="px-3.5 py-3 space-y-1">
          <span class="inline-block px-2 py-0.5 rounded-full text-[11px] font-semibold ${getStatusBadgeClass(u.status_bkpsdm)}">${escapeHtml(u.status_bkpsdm)}</span>
          ${u.catatan_verifikator ? `<p class="text-[11px] text-slate-600 whitespace-pre-line leading-snug">${escapeHtml(u.catatan_verifikator)}</p>` : ""}
          ${tglBkpsdm ? `<p class="text-[10px] text-slate-400"><i class="fa-regular fa-clock mr-1"></i>${tglBkpsdm}</p>` : ""}
        </td>

        <!-- 5. Tanggapan Pengusul -->
        <td class="px-3.5 py-3 space-y-1">
          ${u.tanggapan_pengusul
            ? `<p class="text-[11px] text-slate-700 whitespace-pre-line leading-snug">${escapeHtml(u.tanggapan_pengusul)}</p>
               ${tglTanggapan ? `<p class="text-[10px] text-slate-400"><i class="fa-regular fa-clock mr-1"></i>${tglTanggapan}</p>` : ""}`
            : `<span class="text-[11px] text-slate-400 italic">Belum ada</span>`
          }
        </td>

        <!-- 6. Keterangan Internal (Multi-Verifikator Badge) -->
        <td class="px-3.5 py-3 space-y-1">
          ${verifikators.length > 0
            ? `<div class="flex flex-wrap gap-1">${verifikators.map((v) => `<span class="px-1.5 py-0.5 rounded bg-slate-200 text-slate-700 text-[10px] font-bold">${escapeHtml(v)}</span>`).join("")}</div>`
            : ""
          }
          ${u.keterangan_internal
            ? `<p class="text-[11px] text-slate-700 whitespace-pre-line leading-snug">${escapeHtml(u.keterangan_internal)}</p>`
            : (verifikators.length === 0 ? `<span class="text-[11px] text-slate-400 italic">-</span>` : "")
          }
          ${tglInternal ? `<p class="text-[10px] text-slate-400"><i class="fa-regular fa-clock mr-1"></i>${tglInternal}</p>` : ""}
        </td>

        <!-- 7. Aksi -->
        <td class="px-3.5 py-3 text-right whitespace-nowrap">
          <div class="inline-flex items-center gap-1.5">
            ${u.folder_gdrive_url
              ? `<a href="${u.folder_gdrive_url}" target="_blank" title="Buka Folder Drive"
                   class="px-2.5 py-1.5 rounded-lg bg-amber-100 hover:bg-amber-200 text-amber-800 font-semibold transition">
                   <i class="fa-brands fa-google-drive"></i>
                 </a>`
              : ""}
            <button type="button" data-vv-id="${u.id}" title="${isPemantau ? "Lihat Detail Usulan" : "Verifikasi BKPSDM"}"
              class="px-2.5 py-1.5 rounded-lg ${isPemantau ? "bg-slate-700 hover:bg-slate-800" : "bg-[#132F5B] hover:bg-[#0B1D3A]"} text-white font-semibold transition">
              ${isPemantau ? '<i class="fa-regular fa-eye mr-1"></i>Detail' : "Verval"}
            </button>
            ${u.sk_url
              ? `<a href="${u.sk_url}" target="_blank" title="Unduh SK (PDF)"
                   class="px-2.5 py-1.5 rounded-lg bg-rose-100 hover:bg-rose-200 text-rose-700 font-semibold transition">
                   <i class="fa-solid fa-file-pdf"></i>
                 </a>`
              : ""}
            ${isSuperAdmin
              ? `<button type="button" data-del-id="${u.id}" data-del-nama="${escapeHtml(u.nama)}" title="Hapus Usulan (Super Admin)"
                   class="px-2 py-1.5 rounded-lg bg-slate-100 hover:bg-rose-600 text-slate-500 hover:text-white transition">
                   <i class="fa-solid fa-trash-can"></i>
                 </button>`
              : ""}
          </div>
        </td>
      </tr>
    `;
  }).join("");

  tbody.querySelectorAll("[data-vv-id]").forEach((btn) => {
    btn.addEventListener("click", () => openVervalVerifikator(btn.dataset.vvId));
  });
  tbody.querySelectorAll("[data-del-id]").forEach((btn) => {
    btn.addEventListener("click", () => hapusUsulan(btn.dataset.delId, btn.dataset.delNama));
  });

  renderSmartPagination({
    totalItems: filtered.length,
    currentPage: admCurrentPage,
    pageSize: admPageSize,
    infoElId: "adm-page-info",
    controlsElId: "adm-page-controls",
    onPageChange: (newPage) => {
      admCurrentPage = newPage;
      renderTableVerifikator();
    }
  });
}

// Hapus Usulan (Khusus Super Admin)
async function hapusUsulan(id, nama) {
  const res = await Swal.fire({
    title: "Hapus Usulan Ini?",
    html: `Usulan atas nama <strong>${escapeHtml(nama)}</strong> akan dihapus permanen dari database.`,
    icon: "warning",
    showCancelButton: true,
    reverseButtons: true,
    cancelButtonText: "Batal",
    cancelButtonColor: "#64748b",
    confirmButtonText: "Ya, Hapus Permanen",
    confirmButtonColor: "#e11d48"
  });
  if (!res.isConfirmed) return;

  setLoading(true);
  try {
    await deleteDoc(doc(db, "usulan", id));
    await loadInstansiUsulan();
    Swal.fire("Terhapus", "Data usulan berhasil dihapus.", "success");
  } finally {
    setLoading(false);
  }
}

// Buka Modal Verval Verifikator
function openVervalVerifikator(id) {
  const u = allUsulanList.find((x) => x.id === id);
  if (!u) return;
  activeVervalItem = u;

  const ds = u.data_spesifik || {};
  const sp = u.snapshot_profil || {};
  const unitLengkap = sp.nama_unit_kerja ? `${sp.nama_unit_kerja} — ${u.unor_induk}` : u.unor_induk;
  const waClean = (sp.no_wa || "").replace(/\D/g, "").replace(/^0/, "62");
  const waLink = waClean ? `https://wa.me/${waClean}` : "";

  document.getElementById("vv-title").innerHTML = `
    <span class="text-base sm:text-lg font-extrabold text-white tracking-tight">${escapeHtml(u.nama_layanan)}</span>${
      ds.periode_kp
        ? ` <span class="text-white/30 mx-1">•</span> <span class="inline-block px-2.5 py-0.5 rounded-full bg-white/15 text-amber-300 text-xs font-semibold align-middle">Periode ${escapeHtml(ds.periode_kp)}</span>`
        : ""
    }
  `;

  const tglAjuan = formatWaktuID(u.created_at);
  const viaPengelola = u.dibuat_oleh_pengelola ? ` <span class="text-amber-300 font-medium">(via Pengelola)</span>` : "";
  document.getElementById("vv-subtitle").innerHTML = `
    <div class="flex flex-wrap items-center gap-1.5 mt-1.5">
      <span class="px-1.5 py-0.5 rounded bg-amber-400 text-[#132F5B] text-[10px] font-extrabold uppercase tracking-wide">Pengusul</span>
      <span class="text-sm font-bold text-white">${escapeHtml(u.nama)} <span class="text-white/40 font-normal">/</span> ${escapeHtml(u.nip)}</span>
    </div>
    ${tglAjuan ? `<span class="block text-[11px] text-slate-300 mt-1"><i class="fa-regular fa-calendar-plus mr-1"></i>Diajukan: ${tglAjuan}${viaPengelola}</span>` : ""}
  `;

  document.getElementById("vv-info-box").innerHTML = `
    <div class="grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-3 text-xs pt-1">
      <div class="sm:col-span-2">
        <p class="text-[11px] text-slate-400 font-medium">Unit Kerja / Organisasi</p>
        <p class="font-semibold text-slate-800 mt-0.5">${escapeHtml(unitLengkap)}</p>
      </div>
      <div>
        <p class="text-[11px] text-slate-400 font-medium">Jabatan Saat Ini</p>
        <p class="font-semibold text-slate-800 mt-0.5">
          ${escapeHtml(sp.nama_jabatan || "-")}${sp.jenjang_jf ? ` <span class="text-slate-500 font-normal">• ${escapeHtml(sp.jenjang_jf)}</span>` : ""}${sp.tmt_jabatan ? ` <span class="text-slate-500 font-normal">• TMT ${escapeHtml(formatTglSingkat(sp.tmt_jabatan))}</span>` : ""}
        </p>
      </div>
      <div>
        <p class="text-[11px] text-slate-400 font-medium">Golongan Saat Ini</p>
        <p class="font-semibold text-slate-800 mt-0.5">${escapeHtml(sp.golongan || "-")} ${sp.pangkat ? `<span class="text-slate-500 font-normal">(${escapeHtml(sp.pangkat)})</span>` : ""}${sp.tmt_golongan ? ` <span class="text-slate-500 font-normal">• TMT ${escapeHtml(formatTglSingkat(sp.tmt_golongan))}</span>` : ""}</p>
      </div>
      <div class="sm:col-span-2 border-t border-slate-200/80 pt-2.5 grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-3">
        <div>
          <p class="text-[11px] text-slate-400 font-medium">Jenis Kenaikan Pangkat</p>
          <p class="font-semibold text-slate-800 mt-0.5">${escapeHtml(ds.jenis_kp || "-")}</p>
        </div>
        <div>
          <p class="text-[11px] text-slate-400 font-medium">Golongan Tujuan</p>
          <p class="font-bold text-[#132F5B] mt-0.5">${escapeHtml(ds.golongan_tujuan || "-")} ${ds.pangkat_tujuan ? `<span class="font-medium text-slate-600">(${escapeHtml(ds.pangkat_tujuan)})</span>` : ""}</p>
        </div>
        <div class="sm:col-span-2">
          <p class="text-[11px] text-slate-400 font-medium">Atasan Langsung</p>
          <p class="font-semibold text-slate-800 mt-0.5">
            ${escapeHtml(ds.nama_atasan || "-")} / ${escapeHtml(ds.nip_atasan || "-")}
          </p>
        </div>
      </div>
      <div class="sm:col-span-2 border-t border-slate-200/80 pt-3 flex flex-wrap items-center justify-between gap-2">
        <div>
          <p class="text-[10px] text-slate-400 font-medium">Nomor WhatsApp</p>
          ${waLink ? `<a href="${waLink}" target="_blank" class="inline-flex items-center font-semibold text-emerald-700 hover:underline mt-0.5"><i class="fa-brands fa-whatsapp mr-1.5 text-sm"></i>${escapeHtml(sp.no_wa)}</a>` : `<span class="font-semibold text-slate-500">-</span>`}
        </div>
        ${u.folder_gdrive_url ? `<a href="${u.folder_gdrive_url}" target="_blank" class="inline-flex items-center px-3.5 py-2 rounded-xl bg-amber-100 hover:bg-amber-200 text-amber-900 text-xs font-bold transition"><i class="fa-brands fa-google-drive mr-1.5"></i>Buka Berkas Usul</a>` : ""}
      </div>
    </div>
  `;

  // Isi form Edit Data Verifikator
  document.getElementById("form-vv-edit").classList.add("hidden");
  document.getElementById("vve-unit").value = sp.nama_unit_kerja || "";
  document.getElementById("vve-gol-asal").value = sp.golongan || "";
  document.getElementById("vve-tmt-gol").value = sp.tmt_golongan || "";
  document.getElementById("vve-jabatan").value = sp.nama_jabatan || "";
  document.getElementById("vve-wa").value = sp.no_wa || "";
  document.getElementById("vve-periode").value = ds.periode_kp || daftarPeriodeAktif[0];
  document.getElementById("vve-jenis-kp").value = ds.jenis_kp || "Reguler – Pelaksana";
  document.getElementById("vve-gol-tujuan").value = ds.golongan_tujuan || "";
  document.getElementById("vve-atasan").value = ds.nama_atasan || "";
  document.getElementById("vve-nip-atasan").value = ds.nip_atasan || "";

  // Info SKPD & Tanggapan
  document.getElementById("vv-status-skpd").textContent = u.status_skpd || "-";
  document.getElementById("vv-catskpd").textContent = u.catatan_pengelola || "Belum ada catatan.";
  document.getElementById("vv-catskpd-time").textContent = formatWaktuID(u.status_skpd_at || u.catatan_pengelola_at);
  document.getElementById("vv-tanggapan").textContent = u.tanggapan_pengusul || "Belum ada tanggapan.";
  document.getElementById("vv-tanggapan-time").textContent = u.tanggapan_pengusul ? formatWaktuID(u.tanggapan_pengusul_at) : "";

  // Form Verval Verifikator
  document.getElementById("vv-status").value = u.status_bkpsdm || "Belum Diproses";
  document.getElementById("vv-catatan").value = u.catatan_verifikator || "";
  document.getElementById("vv-internal").value = u.keterangan_internal || "";
  document.getElementById("vv-sk-url").value = u.sk_url || "";
  document.getElementById("vv-sk-file").value = "";

  const vers = Array.isArray(u.verifikator_terlibat) ? u.verifikator_terlibat : [];
  document.getElementById("vv-badges-verifikator").innerHTML = vers.map((v) =>
    `<span class="px-2 py-0.5 rounded bg-slate-200 text-slate-700 text-[10px] font-bold">${escapeHtml(v)}</span>`
  ).join("");

  // Atur Mode Read-Only jika login sebagai Pemantau
  const isPemantau = window.CURRENT_USER?.role === "pemantau";
  document.getElementById("btn-toggle-vv-edit").classList.toggle("hidden", isPemantau);
  document.getElementById("form-verval-verifikator").classList.toggle("hidden", isPemantau);

  const roBox = document.getElementById("vv-readonly-box");
  roBox.classList.toggle("hidden", !isPemantau);

  if (isPemantau) {
    roBox.innerHTML = `
      <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div class="p-3 rounded-xl bg-indigo-50 border border-indigo-200">
          <div class="flex justify-between items-center gap-1">
            <p class="font-bold text-indigo-900">Status BKPSDM</p>
            <span class="text-[10px] text-indigo-700">${formatWaktuID(u.status_bkpsdm_at || u.catatan_verifikator_at)}</span>
          </div>
          <p class="font-semibold text-slate-800 mt-1">${escapeHtml(u.status_bkpsdm || "-")}</p>
          <p class="text-slate-700 mt-0.5 whitespace-pre-line">${escapeHtml(u.catatan_verifikator || "Belum ada catatan.")}</p>
        </div>
        <div class="p-3 rounded-xl bg-slate-50 border border-slate-200">
          <div class="flex justify-between items-center gap-1">
            <p class="font-bold text-slate-800">Keterangan Internal</p>
            <span class="text-[10px] text-slate-500">${formatWaktuID(u.keterangan_internal_at)}</span>
          </div>
          ${vers.length > 0 ? `<div class="flex flex-wrap gap-1 mt-1">${vers.map((v) => `<span class="px-1.5 py-0.5 rounded bg-slate-200 text-slate-700 text-[10px] font-bold">${escapeHtml(v)}</span>`).join("")}</div>` : ""}
          <p class="text-slate-700 mt-1 whitespace-pre-line">${escapeHtml(u.keterangan_internal || "Belum ada keterangan.")}</p>
        </div>
      </div>
      <div class="flex items-center justify-between pt-2">
        <div>
          ${u.sk_url
            ? `<a href="${u.sk_url}" target="_blank" class="inline-flex items-center px-3.5 py-2 rounded-xl bg-rose-100 hover:bg-rose-200 text-rose-800 font-bold transition">
                 <i class="fa-solid fa-file-pdf mr-1.5"></i>Unduh File SK (PDF)
               </a>`
            : `<span class="text-slate-400 italic">File SK belum tersedia</span>`
          }
        </div>
        <button type="button" id="btn-tutup-ro" class="px-4 py-2 rounded-xl bg-slate-200 hover:bg-slate-300 text-slate-700 font-semibold">Tutup</button>
      </div>
    `;
    document.getElementById("btn-tutup-ro").onclick = () =>
      document.getElementById("modal-verval-verifikator").classList.add("hidden");
  }

  document.getElementById("modal-verval-verifikator").classList.remove("hidden");
}

// Simpan Perbaikan Data (Verifikator)
document.getElementById("form-vv-edit").addEventListener("submit", async (e) => {
  e.preventDefault();
  if (!activeVervalItem) return;

  const nipAtasan = document.getElementById("vve-nip-atasan").value.replace(/\D/g, "").trim();
  if (nipAtasan && !/^\d{16,18}$/.test(nipAtasan)) {
    return Swal.fire("NIP Atasan Tidak Valid", "Jika diisi, wajib 18 digit angka tanpa spasi.", "warning");
  }

  const noWa = document.getElementById("vve-wa").value.replace(/\D/g, "").trim();
  if (noWa && (noWa.length < 9 || noWa.length > 15)) {
    return Swal.fire("Nomor WA Tidak Valid", "Masukkan nomor WA berupa angka tanpa spasi (9–15 digit).", "warning");
  }

  const golAsal = document.getElementById("vve-gol-asal").value;
  const golAsalObj = REF_GOLONGAN_PNS.find((g) => g.gol === golAsal);
  const golTujuan = document.getElementById("vve-gol-tujuan").value;
  const golTujuanObj = REF_GOLONGAN_PNS.find((g) => g.gol === golTujuan);

  setLoading(true);
  try {
    await updateDoc(doc(db, "usulan", activeVervalItem.id), {
      snapshot_profil: {
        ...(activeVervalItem.snapshot_profil || {}),
        nama_unit_kerja: document.getElementById("vve-unit").value.trim(),
        golongan: golAsal,
        pangkat: golAsalObj ? golAsalObj.pangkat : (activeVervalItem.snapshot_profil?.pangkat || ""),
        tmt_golongan: document.getElementById("vve-tmt-gol").value,
        nama_jabatan: document.getElementById("vve-jabatan").value.trim(),
        no_wa: noWa
      },
      data_spesifik: {
        ...(activeVervalItem.data_spesifik || {}),
        periode_kp: document.getElementById("vve-periode").value,
        jenis_kp: document.getElementById("vve-jenis-kp").value,
        golongan_tujuan: golTujuan,
        pangkat_tujuan: golTujuanObj ? golTujuanObj.pangkat : "",
        nama_atasan: document.getElementById("vve-atasan").value.trim(),
        nip_atasan: nipAtasan
      },
      updated_at: serverTimestamp()
    });
    await loadInstansiUsulan();
    openVervalVerifikator(activeVervalItem.id);
    Swal.fire("Tersimpan", "Data usulan berhasil diperbarui.", "success");
  } finally {
    setLoading(false);
  }
});

// Unggah File PDF SK ke Google Drive via GAS
document.getElementById("btn-vv-upload-sk").addEventListener("click", async () => {
  if (!activeVervalItem) return;
  const fileInput = document.getElementById("vv-sk-file");
  const file = fileInput.files[0];
  if (!file) return Swal.fire("Pilih File", "Silakan pilih file SK dalam format PDF terlebih dahulu.", "info");
  if (file.type !== "application/pdf") return Swal.fire("Format Salah", "File SK wajib berformat PDF.", "warning");
  if (file.size > 5 * 1024 * 1024) return Swal.fire("File Terlalu Besar", "Ukuran maksimal file PDF adalah 5 MB.", "warning");

  setLoading(true);
  try {
    const base64 = await new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result.split(",")[1]);
      reader.onerror = reject;
      reader.readAsDataURL(file);
    });

    const namaClean = (activeVervalItem.nama || "").replace(/[^a-zA-Z0-9 ]/g, "").trim().replace(/\s+/g, "_");

    const res = await fetch(GAS_GDRIVE_URL, {
      method: "POST",
      body: JSON.stringify({
        action: "upload_sk",
        tahun: activeVervalItem.tahun || 2027,
        nama_layanan: activeVervalItem.nama_layanan || "Usul Kenaikan Pangkat",
        periode: activeVervalItem.data_spesifik?.periode_kp || "",
        nip: activeVervalItem.nip,
        nama: activeVervalItem.nama,
        fileName: `SK_${(activeVervalItem.kode_layanan || "kp").toUpperCase()}_${activeVervalItem.nip}_${namaClean}.pdf`,
        fileBase64: base64
      })
    });
    const json = await res.json();
    if (json.status !== "success" || !json.fileUrl) {
      throw new Error(json.message || "Endpoint upload_sk di GAS belum aktif. Anda tetap bisa menempelkan link SK secara manual.");
    }
    document.getElementById("vv-sk-url").value = json.fileUrl;
    document.getElementById("vv-status").value = "Selesai – Terbit SK";
    Swal.fire(
      "Unggah Berhasil",
      "File SK berhasil diunggah ke Drive dan status otomatis diubah ke 'Selesai – Terbit SK'. Klik Simpan Verifikasi BKPSDM untuk menyimpan.",
      "success"
    );
  } catch (err) {
    Swal.fire("Info Unggah SK", err.message, "warning");
  } finally {
    setLoading(false);
  }
});

// Simpan Verval BKPSDM (+ Akumulasi Badge Multi-Verifikator)
document.getElementById("form-verval-verifikator").addEventListener("submit", async (e) => {
  e.preventDefault();
  if (!activeVervalItem) return;

  const statusBkpsdm = document.getElementById("vv-status").value;
  const catatan = document.getElementById("vv-catatan").value.trim();
  const internal = document.getElementById("vv-internal").value.trim();
  const skUrl = document.getElementById("vv-sk-url").value.trim();

  const tag = getVerifikatorTag();
  const existingVers = Array.isArray(activeVervalItem.verifikator_terlibat) ? activeVervalItem.verifikator_terlibat : [];
  const nextVers = Array.from(new Set([...existingVers, tag]));

  const payload = {
    status_bkpsdm: statusBkpsdm,
    status_bkpsdm_at: serverTimestamp(),
    catatan_verifikator: catatan,
    keterangan_internal: internal,
    verifikator_terlibat: nextVers,
    sk_url: skUrl,
    terakhir_diubah_oleh: `${tag} (BKPSDM)`,
    riwayat_log: arrayUnion({
      waktu: new Date().toISOString(),
      aktor: tag,
      peran: window.CURRENT_USER?.role === "superadmin" ? "Super Admin" : "Verifikator BKPSDM",
      status: statusBkpsdm,
      catatan: catatan || "-",
      internal: internal || ""
    }),
    updated_at: serverTimestamp()
  };
  if (catatan !== (activeVervalItem.catatan_verifikator || "")) {
    payload.catatan_verifikator_at = serverTimestamp();
  }
  if (internal !== (activeVervalItem.keterangan_internal || "")) {
    payload.keterangan_internal_at = serverTimestamp();
  }

  setLoading(true);
  try {
    await updateDoc(doc(db, "usulan", activeVervalItem.id), payload);
    document.getElementById("modal-verval-verifikator").classList.add("hidden");
    await loadInstansiUsulan();
    Swal.fire("Tersimpan", "Hasil verifikasi BKPSDM berhasil disimpan.", "success");
  } finally {
    setLoading(false);
  }
});

// ================= PENGATURAN PERIODE & BATAS WAKTU (SUPER ADMIN) =================
function renderPengaturanPeriode() {
  const container = document.getElementById("list-pengaturan-periode");
  container.innerHTML = daftarPeriodeObj.map((p, idx) => `
    <div data-periode-row="${idx}" class="p-3.5 rounded-xl border border-slate-200 bg-slate-50/70 grid grid-cols-1 sm:grid-cols-12 gap-2.5 items-end text-xs">
      <div class="sm:col-span-4">
        <label class="block font-semibold text-slate-600 mb-1">Nama Periode</label>
        <input type="text" data-p-nama value="${escapeHtml(p.nama || "")}" placeholder="Cth: 1 Juni 2027"
          class="w-full px-3 py-2 rounded-lg border border-slate-300 bg-white font-semibold" />
      </div>
      <div class="sm:col-span-3">
        <label class="block font-semibold text-slate-600 mb-1">Mulai Global (WITA)</label>
        <input type="datetime-local" data-p-mulai value="${escapeHtml(p.mulai_wita || "")}"
          class="w-full px-2.5 py-2 rounded-lg border border-slate-300 bg-white" />
      </div>
      <div class="sm:col-span-3">
        <label class="block font-semibold text-slate-600 mb-1">Tutup Global (WITA)</label>
        <input type="datetime-local" data-p-selesai value="${escapeHtml(p.selesai_wita || "")}"
          class="w-full px-2.5 py-2 rounded-lg border border-slate-300 bg-white" />
      </div>
      <div class="sm:col-span-2 flex items-center justify-between gap-2 pb-1">
        <label class="inline-flex items-center gap-1.5 font-semibold text-slate-700 cursor-pointer">
          <input type="checkbox" data-p-aktif ${p.aktif ? "checked" : ""} class="w-4 h-4 accent-[#132F5B]" />
          Aktif
        </label>
        <button type="button" data-p-del="${idx}" title="Hapus Baris"
          class="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 transition">
          <i class="fa-solid fa-trash-can"></i>
        </button>
      </div>
    </div>
  `).join("");

  container.querySelectorAll("[data-p-del]").forEach((btn) => {
    btn.addEventListener("click", () => {
      syncPeriodeObjFromDom();
      daftarPeriodeObj.splice(Number(btn.dataset.pDel), 1);
      renderPengaturanPeriode();
    });
  });
}

function syncPeriodeObjFromDom() {
  const rows = document.querySelectorAll("[data-periode-row]");
  daftarPeriodeObj = Array.from(rows).map((row) => ({
    nama: row.querySelector("[data-p-nama]").value.trim(),
    mulai_wita: row.querySelector("[data-p-mulai]").value,
    selesai_wita: row.querySelector("[data-p-selesai]").value,
    aktif: row.querySelector("[data-p-aktif]").checked
  })).filter((p) => p.nama);
}

document.getElementById("btn-tambah-periode-row").addEventListener("click", () => {
  syncPeriodeObjFromDom();
  daftarPeriodeObj.push({ nama: "", aktif: true, mulai_wita: "", selesai_wita: "" });
  renderPengaturanPeriode();
});

document.getElementById("btn-simpan-pengaturan-periode").addEventListener("click", async () => {
  syncPeriodeObjFromDom();
  if (daftarPeriodeObj.length === 0) return Swal.fire("Kosong", "Minimal harus ada 1 periode.", "warning");
  if (!daftarPeriodeObj.some((p) => p.aktif)) return Swal.fire("Belum Ada yang Aktif", "Centang minimal 1 periode aktif.", "warning");

  setLoading(true);
  try {
    await setDoc(doc(db, "settings", "kp_periode"), {
      daftar: daftarPeriodeObj,
      updated_by: getVerifikatorTag(),
      updated_at: serverTimestamp()
    }, { merge: true });
    await loadPeriodeSettings();
    Swal.fire("Tersimpan", "Pengaturan periode & batas waktu global berhasil diperbarui.", "success");
  } finally {
    setLoading(false);
  }
});

function renderPengaturanSkpd() {
  const container = document.getElementById("list-pengaturan-skpd");
  if (!container) return;

  if (unorMasterList.length === 0) {
    container.innerHTML = `<p class="text-xs text-slate-400 py-4 text-center">Belum ada data SKPD di ref_master/unor_induk.</p>`;
    return;
  }

  container.innerHTML = unorMasterList.map((nama, idx) => `
    <div data-skpd-row="${idx}" class="grid grid-cols-1 sm:grid-cols-12 gap-2 items-center p-2.5 rounded-xl border border-slate-200 bg-slate-50/70 text-xs">
      <div class="sm:col-span-7">
        <input type="text" data-skpd-nama value="${escapeHtml(nama)}" placeholder="Nama Lengkap SKPD / Unor Induk"
          class="w-full px-3 py-1.5 rounded-lg border border-slate-300 bg-white font-medium text-slate-800" />
      </div>
      <div class="sm:col-span-3">
        <input type="text" data-skpd-singkat value="${escapeHtml(unorShortMap[nama] || "")}" placeholder="Singkatan (cth: DISDIKBUD)"
          class="w-full px-3 py-1.5 rounded-lg border border-slate-300 bg-white font-bold uppercase text-[#132F5B]" />
      </div>
      <div class="sm:col-span-2 flex items-center justify-end gap-1">
        <button type="button" data-skpd-up="${idx}" title="Geser ke Atas" ${idx === 0 ? "disabled" : ""}
          class="p-1.5 rounded-lg text-slate-500 hover:text-[#132F5B] hover:bg-slate-200/70 disabled:opacity-30 disabled:pointer-events-none transition">
          <i class="fa-solid fa-arrow-up"></i>
        </button>
        <button type="button" data-skpd-down="${idx}" title="Geser ke Bawah" ${idx === unorMasterList.length - 1 ? "disabled" : ""}
          class="p-1.5 rounded-lg text-slate-500 hover:text-[#132F5B] hover:bg-slate-200/70 disabled:opacity-30 disabled:pointer-events-none transition">
          <i class="fa-solid fa-arrow-down"></i>
        </button>
        <button type="button" data-skpd-del="${idx}" title="Hapus SKPD"
          class="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 transition">
          <i class="fa-solid fa-trash-can"></i>
        </button>
      </div>
    </div>
  `).join("");

  container.querySelectorAll("[data-skpd-up]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const i = Number(btn.dataset.skpdUp);
      if (i <= 0) return;
      syncSkpdFromDom();
      [unorMasterList[i - 1], unorMasterList[i]] = [unorMasterList[i], unorMasterList[i - 1]];
      renderPengaturanSkpd();
    });
  });

  container.querySelectorAll("[data-skpd-down]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const i = Number(btn.dataset.skpdDown);
      if (i >= unorMasterList.length - 1) return;
      syncSkpdFromDom();
      [unorMasterList[i], unorMasterList[i + 1]] = [unorMasterList[i + 1], unorMasterList[i]];
      renderPengaturanSkpd();
    });
  });

  container.querySelectorAll("[data-skpd-del]").forEach((btn) => {
    btn.addEventListener("click", () => {
      syncSkpdFromDom();
      unorMasterList.splice(Number(btn.dataset.skpdDel), 1);
      renderPengaturanSkpd();
    });
  });
}

function syncSkpdFromDom() {
  const rows = document.querySelectorAll("[data-skpd-row]");
  const newList = [];
  const newMap = {};
  rows.forEach((row) => {
    const nama = row.querySelector("[data-skpd-nama]").value.trim();
    const singkat = row.querySelector("[data-skpd-singkat]").value.trim().toUpperCase();
    if (nama) {
      newList.push(nama);
      if (singkat) newMap[nama] = singkat;
    }
  });
  unorMasterList = newList;
  unorShortMap = newMap;
}

document.getElementById("btn-tambah-skpd-row").addEventListener("click", () => {
  syncSkpdFromDom();
  unorMasterList.push("");
  renderPengaturanSkpd();
  const box = document.getElementById("list-pengaturan-skpd");
  box.scrollTop = box.scrollHeight;
});

document.getElementById("btn-simpan-pengaturan-skpd").addEventListener("click", async () => {
  syncSkpdFromDom();
  if (unorMasterList.length === 0) return Swal.fire("Kosong", "Minimal harus ada 1 SKPD.", "warning");

  setLoading(true);
  try {
    await setDoc(doc(db, "ref_master", "unor_induk"), {
      [unorArrayField]: unorMasterList,
      singkatan_map: unorShortMap,
      updated_by: getVerifikatorTag(),
      updated_at: serverTimestamp()
    }, { merge: true });

    await loadUnorMap(true);
    populateUnorFilter();
    updateStatistikInstansi();
    renderTableVerifikator();
    Swal.fire("Tersimpan", "Master SKPD dan singkatan berhasil diperbarui.", "success");
  } finally {
    setLoading(false);
  }
});

// ================= EKSPOR EXCEL & PDF INSTANSI =================
document.getElementById("btn-adm-export-excel").addEventListener("click", () => {
  document.getElementById("menu-adm-unduh").classList.add("hidden");
  if (lastFilteredList.length === 0) return Swal.fire("Data Kosong", "Tidak ada data untuk diunduh.", "info");

  const periode = document.getElementById("adm-filter-periode").value;
  const rows = lastFilteredList.map((u, idx) => {
    const sp = u.snapshot_profil || {};
    const ds = u.data_spesifik || {};
    return {
      No: idx + 1,
      NIP: u.nip,
      Nama: u.nama,
      SKPD: getUnorPendek(u.unor_induk),
      "Gol. Saat Ini": sp.golongan || "-",
      "TMT Golongan": formatTglSingkat(sp.tmt_golongan) || "-",
      "Gol. Tujuan": ds.golongan_tujuan || "-",
      "Jenis KP": ds.jenis_kp || "-",
      "Status SKPD": u.status_skpd || "-",
      "Catatan SKPD": u.catatan_pengelola || "-",
      "Status BKPSDM": u.status_bkpsdm || "-",
      "Catatan BKPSDM": u.catatan_verifikator || "-",
      "Verifikator": (u.verifikator_terlibat || []).join(", "),
      "Keterangan Internal": u.keterangan_internal || "-"
    };
  });

  const ws = XLSX.utils.json_to_sheet(rows);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, "Rekap Instansi");
  XLSX.writeFile(wb, `Rekap_KP_Instansi_${periode.replace(/\s+/g, "_")}.xlsx`);
});

document.getElementById("btn-adm-export-pdf").addEventListener("click", () => {
  document.getElementById("menu-adm-unduh").classList.add("hidden");
  if (lastFilteredList.length === 0) return Swal.fire("Data Kosong", "Tidak ada data untuk diunduh.", "info");

  const { jsPDF } = window.jspdf;
  const docPdf = new jsPDF({ orientation: "landscape", unit: "mm", format: "a4" });
  const periode = document.getElementById("adm-filter-periode").value;

  docPdf.setFontSize(13);
  docPdf.text(`REKAP USUL KENAIKAN PANGKAT INSTANSI — PERIODE ${periode.toUpperCase()}`, 14, 15);
  docPdf.setFontSize(9);
  docPdf.text(`BKPSDM Kabupaten Balangan  |  Dicetak: ${formatWaktuID(new Date())}`, 14, 21);

  const body = lastFilteredList.map((u, i) => {
    const sp = u.snapshot_profil || {};
    const ds = u.data_spesifik || {};
    return [
      i + 1,
      `${u.nama}\n${u.nip}\nGol. ${sp.golongan || "-"} (TMT ${formatTglSingkat(sp.tmt_golongan) || "-"})\n${getUnorPendek(u.unor_induk)}`,
      `${ds.golongan_tujuan || "-"}\n(${ds.jenis_kp || "-"})`,
      `${u.status_skpd}${u.catatan_pengelola ? `\n${u.catatan_pengelola}` : ""}`,
      `${u.status_bkpsdm}${u.catatan_verifikator ? `\n${u.catatan_verifikator}` : ""}`,
      `${(u.verifikator_terlibat || []).join(", ")}${u.keterangan_internal ? `\n${u.keterangan_internal}` : ""}`
    ];
  });

  docPdf.autoTable({
    startY: 25,
    head: [["No", "Pengusul & SKPD", "Gol. Tujuan", "Status SKPD", "Status BKPSDM", "Keterangan Internal"]],
    body,
    styles: { fontSize: 7.5, cellPadding: 2, overflow: "linebreak" },
    headStyles: { fillColor: [19, 47, 91] }
  });

  docPdf.save(`Rekap_KP_Instansi_${periode.replace(/\s+/g, "_")}.pdf`);
});

document.getElementById("btn-adm-export-log").addEventListener("click", () => {
  document.getElementById("menu-adm-unduh").classList.add("hidden");
  if (lastFilteredList.length === 0) return Swal.fire("Data Kosong", "Tidak ada data untuk diekspor.", "info");

  const periode = document.getElementById("adm-filter-periode").value;
  const rows = [];
  let no = 1;

  lastFilteredList.forEach((u) => {
    const logs = Array.isArray(u.riwayat_log) ? u.riwayat_log : [];
    const jalurUsulan = u.dibuat_oleh_pengelola ? "Usul Pengelola" : "Usul Mandiri";
    logs.forEach((log) => {
      rows.push({
        No: no++,
        Waktu: formatWaktuID(log.waktu),
        SKPD: getUnorPendek(u.unor_induk),
        NIP: u.nip,
        Nama: u.nama,
        "Jalur Usulan": jalurUsulan,
        "Gol. Tujuan": u.data_spesifik?.golongan_tujuan || "-",
        "Jenis KP": u.data_spesifik?.jenis_kp || "-",
        Peran: log.peran || "-",
        Pelaku: log.aktor || "-",
        Status: log.status || "-",
        "Catatan Publik": log.catatan || "-",
        "Keterangan Internal": log.internal || "-"
      });
    });
  });

  if (rows.length === 0) {
    return Swal.fire("Log Masih Kosong", "Belum ada riwayat perubahan status yang tercatat pada periode ini.", "info");
  }

  const ws = XLSX.utils.json_to_sheet(rows);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, "Log Evaluasi Instansi");
  XLSX.writeFile(wb, `Log_Evaluasi_Instansi_${periode.replace(/\s+/g, "_")}.xlsx`);
});

// ================= EVENT LISTENERS UI =================
document.getElementById("btn-adm-beranda").addEventListener("click", () => switchAdminTab("beranda"));
document.getElementById("btn-adm-rekap").addEventListener("click", () => switchAdminTab("rekap"));
document.getElementById("btn-adm-pengaturan").addEventListener("click", () => switchAdminTab("pengaturan"));

document.getElementById("adm-dash-periode").addEventListener("change", (e) => {
  admCurrentPage = 1;
  loadInstansiUsulan(e.target.value);
});
document.getElementById("adm-filter-periode").addEventListener("change", (e) => {
  admCurrentPage = 1;
  loadInstansiUsulan(e.target.value);
});
document.getElementById("adm-filter-unor").addEventListener("change", () => { admCurrentPage = 1; renderTableVerifikator(); });
document.getElementById("adm-filter-gol").addEventListener("change", () => { admCurrentPage = 1; renderTableVerifikator(); });
document.getElementById("adm-filter-status").addEventListener("change", () => { admCurrentPage = 1; renderTableVerifikator(); });
document.getElementById("adm-search").addEventListener("input", () => { admCurrentPage = 1; renderTableVerifikator(); });
document.getElementById("adm-page-size")?.addEventListener("change", (e) => {
  admPageSize = e.target.value === "all" ? "all" : Number(e.target.value);
  admCurrentPage = 1;
  renderTableVerifikator();
});
document.getElementById("btn-adm-refresh").addEventListener("click", () => loadInstansiUsulan());

// Dropdown Unduh
const btnAdmUnduh = document.getElementById("btn-adm-unduh");
const menuAdmUnduh = document.getElementById("menu-adm-unduh");
btnAdmUnduh.addEventListener("click", (e) => {
  e.stopPropagation();
  menuAdmUnduh.classList.toggle("hidden");
});
document.addEventListener("click", () => menuAdmUnduh.classList.add("hidden"));

["vve-wa", "vve-nip-atasan"].forEach((id) => {
  const max = id === "vve-wa" ? 15 : 18;
  document.getElementById(id)?.addEventListener("input", (e) => {
    e.target.value = e.target.value.replace(/\D/g, "").slice(0, max);
  });
});

// Modal Verval & Edit Toggle
document.getElementById("btn-close-vv").addEventListener("click", () => document.getElementById("modal-verval-verifikator").classList.add("hidden"));
document.getElementById("btn-batal-vv").addEventListener("click", () => document.getElementById("modal-verval-verifikator").classList.add("hidden"));
document.getElementById("btn-toggle-vv-edit").addEventListener("click", () => document.getElementById("form-vv-edit").classList.toggle("hidden"));
document.getElementById("btn-batal-vv-edit").addEventListener("click", () => document.getElementById("form-vv-edit").classList.add("hidden"));

// ================= MANAJEMEN AKUN ADMIN (SUPER ADMIN) =================
let adminUsersList = [];

function getRoleBadge(role) {
  const map = {
    superadmin: "bg-purple-100 text-purple-800",
    verifikator: "bg-indigo-100 text-indigo-800",
    pemantau: "bg-amber-100 text-amber-800",
    pengelola: "bg-blue-100 text-blue-800"
  };
  return map[role] || "bg-slate-100 text-slate-700";
}

async function loadAdminUsers() {
  const tbody = document.getElementById("tbody-pengaturan-admin");
  if (!tbody) return;

  // Isi pilihan SKPD pada form tambah akun
  const selUnor = document.getElementById("adm-new-unor");
  if (selUnor) {
    selUnor.innerHTML = `<option value="">-- Pilih SKPD --</option>` +
      unorMasterList.map((u) => `<option value="${escapeHtml(u)}">${escapeHtml(u)}</option>`).join("");
  }

  tbody.innerHTML = `<tr><td colspan="5" class="px-4 py-6 text-center text-slate-400">Memuat daftar akun...</td></tr>`;
  try {
    const q = query(collection(db, "users"), where("role", "in", ["pengelola", "verifikator", "pemantau", "superadmin"]));
    const snap = await getDocs(q);
    adminUsersList = snap.docs.map((d) => ({ uid: d.id, ...d.data() }))
      .sort((a, b) => (a.role || "").localeCompare(b.role || "") || (a.nama || "").localeCompare(b.nama || ""));
    renderAdminUsersTable();
  } catch (err) {
    console.error(err);
    tbody.innerHTML = `<tr><td colspan="5" class="px-4 py-6 text-center text-rose-500">Gagal memuat: ${escapeHtml(err.message)}</td></tr>`;
  }
}

function renderAdminUsersTable() {
  const tbody = document.getElementById("tbody-pengaturan-admin");
  if (adminUsersList.length === 0) {
    tbody.innerHTML = `<tr><td colspan="5" class="px-4 py-6 text-center text-slate-400">Belum ada akun admin/pengelola.</td></tr>`;
    return;
  }

  const myUid = window.CURRENT_USER?.uid;
  tbody.innerHTML = adminUsersList.map((u) => {
    const isAktif = u.aktif !== false;
    const isSelf = u.uid === myUid;
    const unorLabel = u.role === "pengelola" ? getUnorPendek(u.unor_induk) : "INSTANSI";

    return `
      <tr class="hover:bg-slate-50 transition ${!isAktif ? "opacity-60" : ""}">
        <td class="px-3.5 py-2.5">
          <p class="font-bold text-slate-800">${escapeHtml(u.nama || "-")}</p>
          <p class="text-[11px] font-mono text-slate-500">${escapeHtml(u.email || u.username || "-")}</p>
        </td>
        <td class="px-3.5 py-2.5">
          <span class="px-2 py-0.5 rounded-full text-[10px] font-bold uppercase ${getRoleBadge(u.role)}">${escapeHtml(u.role)}</span>
        </td>
        <td class="px-3.5 py-2.5 font-semibold text-slate-700" title="${escapeHtml(u.unor_induk || "")}">
          ${escapeHtml(unorLabel)}
        </td>
        <td class="px-3.5 py-2.5">
          <span class="px-2 py-0.5 rounded-full text-[10px] font-bold ${isAktif ? "bg-emerald-100 text-emerald-800" : "bg-rose-100 text-rose-800"}">
            ${isAktif ? "Aktif" : "Nonaktif"}
          </span>
        </td>
        <td class="px-3.5 py-2.5 text-right whitespace-nowrap space-x-1">
          <button type="button" data-adm-edit="${u.uid}" title="Edit Nama/Peran"
            class="px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 font-semibold transition">
            Edit
          </button>
          ${!isSelf
            ? `<button type="button" data-adm-toggle="${u.uid}" data-adm-aktif="${isAktif}"
                 class="px-2.5 py-1 rounded-lg font-semibold transition ${isAktif ? "bg-rose-50 hover:bg-rose-100 text-rose-700" : "bg-emerald-50 hover:bg-emerald-100 text-emerald-700"}">
                 ${isAktif ? "Nonaktifkan" : "Aktifkan"}
               </button>`
            : `<span class="text-[10px] text-slate-400 italic px-1">Akun Anda</span>`
          }
        </td>
      </tr>
    `;
  }).join("");

  tbody.querySelectorAll("[data-adm-toggle]").forEach((btn) => {
    btn.addEventListener("click", () => toggleAdminAktif(btn.dataset.admToggle, btn.dataset.admAktif === "true"));
  });
  tbody.querySelectorAll("[data-adm-edit]").forEach((btn) => {
    btn.addEventListener("click", () => editAdminUser(btn.dataset.admEdit));
  });
}

// Toggle Form Tambah Akun & Field SKPD
document.getElementById("btn-toggle-form-admin").addEventListener("click", () => {
  document.getElementById("form-tambah-admin").classList.toggle("hidden");
});
document.getElementById("btn-batal-form-admin").addEventListener("click", () => {
  document.getElementById("form-tambah-admin").classList.add("hidden");
});
document.getElementById("adm-new-role").addEventListener("change", (e) => {
  const isPengelola = e.target.value === "pengelola";
  document.getElementById("adm-wrap-new-unor").classList.toggle("hidden", !isPengelola);
  document.getElementById("adm-new-unor").required = isPengelola;
});

// Submit Buat Akun Admin Baru (Pakai Secondary App agar Super Admin tidak logout)
document.getElementById("form-tambah-admin").addEventListener("submit", async (e) => {
  e.preventDefault();
  const rawUser = document.getElementById("adm-new-user").value.trim().toLowerCase().replace(/\s+/g, "");
  const nama = document.getElementById("adm-new-nama").value.trim();
  const role = document.getElementById("adm-new-role").value;
  const password = document.getElementById("adm-new-pw").value;
  const unor = role === "pengelola" ? document.getElementById("adm-new-unor").value : "INSTANSI";

  if (!rawUser || !nama) return;
  if (role === "pengelola" && !unor) return Swal.fire("Pilih SKPD", "Akun Pengelola wajib memilih Unit Organisasi Induk.", "warning");

  const email = rawUser.includes("@") ? rawUser : `${rawUser}${EMAIL_DOMAIN}`;
  const unorSingkat = role === "pengelola" ? getUnorPendek(unor) : "INSTANSI";

  setLoading(true);
  let tempApp = null;
  try {
    // 1. Buat user di Firebase Auth menggunakan instance sementara
    tempApp = initializeApp(auth.app.options, `tempCreator_${Date.now()}`);
    const tempAuth = getAuth(tempApp);
    const cred = await createUserWithEmailAndPassword(tempAuth, email, password);
    const newUid = cred.user.uid;
    await signOut(tempAuth);

    // 2. Simpan metadata ke Firestore users/{newUid}
    await setDoc(doc(db, "users", newUid), {
      nama,
      username: rawUser.split("@")[0],
      email,
      role,
      unor_induk: unor,
      unor_singkatan: unorSingkat,
      aktif: true,
      profil_lengkap: true,
      created_by: getVerifikatorTag(),
      created_at: serverTimestamp()
    });

    document.getElementById("form-tambah-admin").reset();
    document.getElementById("adm-new-role").dispatchEvent(new Event("change"));
    document.getElementById("form-tambah-admin").classList.add("hidden");
    await loadAdminUsers();

    Swal.fire({
      title: "Akun Berhasil Dibuat!",
      html: `<div class="text-left bg-slate-100 p-3 rounded-lg text-xs space-y-1">
        <p><strong>Nama:</strong> ${escapeHtml(nama)}</p>
        <p><strong>Login:</strong> <code>${escapeHtml(rawUser.split("@")[0])}</code> (${escapeHtml(email)})</p>
        <p><strong>Password:</strong> <code>${escapeHtml(password)}</code></p>
        <p><strong>Peran:</strong> ${escapeHtml(role.toUpperCase())}</p>
      </div>`,
      icon: "success",
      confirmButtonColor: "#132F5B"
    });
  } catch (err) {
    console.error(err);
    const msg = err.code === "auth/email-already-in-use"
      ? `Username "${rawUser}" sudah digunakan akun lain.`
      : err.message;
    Swal.fire("Gagal Membuat Akun", msg, "error");
  } finally {
    if (tempApp) await deleteApp(tempApp).catch(() => {});
    setLoading(false);
  }
});

// Aktifkan / Nonaktifkan Akun Admin
async function toggleAdminAktif(uid, currentAktif) {
  const targetStatus = !currentAktif;
  const res = await Swal.fire({
    title: targetStatus ? "Aktifkan Kembali Akun?" : "Nonaktifkan Akun?",
    text: targetStatus ? "Akun ini akan dapat login kembali." : "Akun ini tidak akan bisa login ke aplikasi.",
    icon: "question",
    showCancelButton: true,
    reverseButtons: true,
    cancelButtonText: "Batal",
    cancelButtonColor: "#64748b",
    confirmButtonText: targetStatus ? "Ya, Aktifkan" : "Ya, Nonaktifkan",
    confirmButtonColor: targetStatus ? "#059669" : "#e11d48"
  });
  if (!res.isConfirmed) return;

  setLoading(true);
  try {
    await updateDoc(doc(db, "users", uid), {
      aktif: targetStatus,
      updated_at: serverTimestamp()
    });
    await loadAdminUsers();
    Swal.fire("Berhasil", `Status akun telah diubah menjadi ${targetStatus ? "Aktif" : "Nonaktif"}.`, "success");
  } finally {
    setLoading(false);
  }
}

// Edit Nama / Role / SKPD Akun Admin
async function editAdminUser(uid) {
  const u = adminUsersList.find((x) => x.uid === uid);
  if (!u) return;

  const { value: formVal } = await Swal.fire({
    title: "Edit Akun Admin",
    html: `
      <div class="text-left space-y-2.5 text-xs">
        <div>
          <label class="block font-semibold text-slate-600 mb-1">Nama Tampilan</label>
          <input id="ea-nama" value="${escapeHtml(u.nama || "")}" class="w-full px-3 py-2 border rounded-lg" />
        </div>
        <div>
          <label class="block font-semibold text-slate-600 mb-1">Peran (Role)</label>
          <select id="ea-role" class="w-full px-3 py-2 border rounded-lg bg-white">
            <option value="pengelola" ${u.role === "pengelola" ? "selected" : ""}>Pengelola SKPD</option>
            <option value="verifikator" ${u.role === "verifikator" ? "selected" : ""}>Verifikator BKPSDM</option>
            <option value="pemantau" ${u.role === "pemantau" ? "selected" : ""}>Pemantau (Pimpinan)</option>
            <option value="superadmin" ${u.role === "superadmin" ? "selected" : ""}>Super Admin</option>
          </select>
        </div>
        <div>
          <label class="block font-semibold text-slate-600 mb-1">SKPD (Khusus Pengelola)</label>
          <select id="ea-unor" class="w-full px-3 py-2 border rounded-lg bg-white">
            <option value="">-- Pilih SKPD --</option>
            ${unorMasterList.map((s) => `<option value="${escapeHtml(s)}" ${s === u.unor_induk ? "selected" : ""}>${escapeHtml(s)}</option>`).join("")}
          </select>
        </div>
      </div>
    `,
    showCancelButton: true,
    reverseButtons: true,
    cancelButtonText: "Batal",
    cancelButtonColor: "#64748b",
    confirmButtonText: "Simpan Perubahan",
    confirmButtonColor: "#132F5B",
    preConfirm: () => {
      const nama = document.getElementById("ea-nama").value.trim();
      const role = document.getElementById("ea-role").value;
      const unor = role === "pengelola" ? document.getElementById("ea-unor").value : "INSTANSI";
      if (!nama) return Swal.showValidationMessage("Nama wajib diisi.");
      if (role === "pengelola" && !unor) return Swal.showValidationMessage("Pilih SKPD untuk Pengelola.");
      return { nama, role, unor };
    }
  });

  if (!formVal) return;

  setLoading(true);
  try {
    await updateDoc(doc(db, "users", uid), {
      nama: formVal.nama,
      role: formVal.role,
      unor_induk: formVal.unor,
      unor_singkatan: formVal.role === "pengelola" ? getUnorPendek(formVal.unor) : "INSTANSI",
      updated_at: serverTimestamp()
    });
    await loadAdminUsers();
    Swal.fire("Tersimpan", "Data akun berhasil diperbarui.", "success");
  } finally {
    setLoading(false);
  }
}
