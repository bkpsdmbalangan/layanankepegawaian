import { db } from "./firebase-config.js";
import {
  collection, query, where, getDocs, getDoc, doc, addDoc, updateDoc, setDoc, serverTimestamp, arrayUnion
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";
import { GAS_GDRIVE_URL } from "./layanan-forms.js";
import { REF_GOLONGAN_PNS, getStatusBadgeClass } from "./referensi-statis.js";

const loader = document.getElementById("global-loader");
const setLoading = (show) => loader.classList.toggle("hidden", !show);

let skpdUsulanList = [];
let lastFilteredList = [];

let pengCurrentPage = 1;
let pengPageSize = 10; // angka atau "all"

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
let daftarPeriodeAktif = ["1 Februari 2027", "1 April 2027"];

let daftarPeriodeObj = [];
let batasLokalMap = {};

function parseWitaDate(str) {
  if (!str) return null;
  const iso = /[Z+]\d{2}:\d{2}$/.test(str) ? str : (str.length === 16 ? `${str}:00+08:00` : `${str}+08:00`);
  const d = new Date(iso);
  return isNaN(d) ? null : d;
}

function getDocIdLokal(unor = "") {
  return `lokal_${unor.replace(/[^a-zA-Z0-9]/g, "_").toLowerCase()}`;
}

function cekBatasGlobal(periodeNama) {
  const pObj = daftarPeriodeObj.find((p) => p.nama === periodeNama);
  const now = new Date();
  const gMulai = parseWitaDate(pObj?.mulai_wita);
  const gSelesai = parseWitaDate(pObj?.selesai_wita);

  if (gMulai && now < gMulai) {
    return { ok: false, pesan: `Baru dibuka pada ${formatWaktuID(gMulai)}.` };
  }
  if (gSelesai && now > gSelesai) {
    return { ok: false, pesan: `Telah ditutup pada ${formatWaktuID(gSelesai)}.` };
  }
  return { ok: true };
}

function formatWaktuID(ts) {
  if (!ts) return "";
  const d = typeof ts.toDate === "function" ? ts.toDate() : new Date(ts);
  if (isNaN(d)) return "";
  return d.toLocaleDateString("id-ID", { day: "2-digit", month: "short", year: "numeric" }) + ", " +
    d.toLocaleTimeString("id-ID", { hour: "2-digit", minute: "2-digit", hour12: false }) + " WITA";
}

// Helper format YYYY-MM-DD -> DD-MM-YYYY (cth: 01-04-2022)
function formatTglSingkat(tglStr) {
  if (!tglStr) return "";
  const parts = String(tglStr).split("-");
  return parts.length === 3 ? `${parts[2]}-${parts[1]}-${parts[0]}` : tglStr;
}

function escapeHtml(str = "") {
  return String(str).replace(/[&<>"']/g, (m) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[m]));
}

// Ambil Periode Aktif dari Pengaturan Super Admin
async function loadPeriodeAktif() {
  try {
    const snap = await getDoc(doc(db, "settings", "kp_periode"));
    if (snap.exists() && Array.isArray(snap.data().daftar)) {
      daftarPeriodeObj = snap.data().daftar;
      const aktif = daftarPeriodeObj.filter((p) => p.aktif).map((p) => p.nama);
      if (aktif.length > 0) daftarPeriodeAktif = aktif;
    }
  } catch (e) {}

  // Muat batas lokal SKPD yang pernah disimpan (1 read)
  try {
    const unor = window.CURRENT_USER?.unor_induk;
    if (unor) {
      const lokalSnap = await getDoc(doc(db, "settings", getDocIdLokal(unor)));
      if (lokalSnap.exists()) {
        batasLokalMap = lokalSnap.data().per_periode || {};
      }
    }
  } catch (e) {}

  // Isi Dropdown Periode di Rekap, Beranda, & Atur Batas
  const selRekap = document.getElementById("peng-filter-periode");
  const selDash = document.getElementById("peng-dash-periode");
  const prevVal = selRekap.value;
  const optsHtml = daftarPeriodeAktif.map((p) => `<option value="${p}">${p}</option>`).join("");

  selRekap.innerHTML = optsHtml;
  if (selDash) selDash.innerHTML = optsHtml;

  const activeVal = (prevVal && daftarPeriodeAktif.includes(prevVal)) ? prevVal : daftarPeriodeAktif[0];
  selRekap.value = activeVal;
  if (selDash) selDash.value = activeVal;

  const selBatas = document.getElementById("batas-periode");
  if (selBatas) {
    selBatas.innerHTML = optsHtml;
    renderInfoBatasGlobal();
  }

  // Isi Dropdown Golongan Tujuan & Edit Terbatas (sekali saja)
  const selGol = document.getElementById("peng-filter-gol");
  if (selGol.options.length <= 1) {
    selGol.innerHTML = `<option value="">Semua Gol. Tujuan</option>` +
      REF_GOLONGAN_PNS.map((g) => `<option value="${g.gol}">${g.gol} (${g.pangkat})</option>`).join("");
  }
  const golOptions = REF_GOLONGAN_PNS.map((g) => `<option value="${g.gol}">${g.gol} - ${g.pangkat}</option>`).join("");
  document.getElementById("vpe-gol-asal").innerHTML = `<option value="">-- Pilih --</option>` + golOptions;
  document.getElementById("vpe-gol-tujuan").innerHTML = `<option value="">-- Pilih --</option>` + golOptions;
}

// Tampilkan Info Jadwal Global & Isi Ulang Input Batas Lokal per Periode
function renderInfoBatasGlobal() {
  const periode = document.getElementById("batas-periode")?.value;
  const infoEl = document.getElementById("batas-global-info");
  if (!periode || !infoEl) return;

  const pObj = daftarPeriodeObj.find((p) => p.nama === periode);
  const gMulai = parseWitaDate(pObj?.mulai_wita);
  const gSelesai = parseWitaDate(pObj?.selesai_wita);

  if (gMulai || gSelesai) {
    infoEl.innerHTML = `
      <p class="font-bold"><i class="fa-solid fa-circle-info mr-1.5 text-blue-600"></i>Jadwal Global BKPSDM (${escapeHtml(periode)}):</p>
      <p class="text-slate-700">
        Mulai: <strong>${gMulai ? formatWaktuID(gMulai) : "Tidak dibatasi"}</strong><br/>
        Tutup: <strong>${gSelesai ? formatWaktuID(gSelesai) : "Tidak dibatasi"}</strong>
      </p>
    `;
  } else {
    infoEl.innerHTML = `
      <p class="font-bold"><i class="fa-solid fa-circle-info mr-1.5 text-blue-600"></i>Jadwal Global BKPSDM (${escapeHtml(periode)}):</p>
      <p class="text-slate-600">Belum ditetapkan batas waktu global (terbuka selama periode aktif).</p>
    `;
  }

  // Isi input dengan batas lokal yang sudah tersimpan untuk periode ini (jika ada)
  const lokal = batasLokalMap[periode];
  document.getElementById("batas-mulai").value = lokal?.mulai_wita ? lokal.mulai_wita.slice(0, 16) : "";
  document.getElementById("batas-selesai").value = lokal?.selesai_wita ? lokal.selesai_wita.slice(0, 16) : "";
}

// Pindah Sub-View Pengelola (beranda | rekap | batas)
export async function showPengelolaView(userData, subTab = "beranda") {
  document.getElementById("view-profil").classList.add("hidden");
  document.getElementById("view-beranda").classList.add("hidden");
  document.getElementById("view-pengelola").classList.remove("hidden");

  document.getElementById("pengelola-unor-title").textContent = userData.unor_induk || "SKPD";
  document.getElementById("pengelola-akun-info").textContent = `Login sebagai: ${userData.nama || "-"}`;

  switchPengelolaTab(subTab);
  await loadPeriodeAktif();
  await loadSkpdUsulan(userData);
}

function switchPengelolaTab(tab) {
  ["beranda", "rekap", "batas"].forEach((t) => {
    document.getElementById(`peng-sub-${t}`).classList.toggle("hidden", t !== tab);
    const btn = document.getElementById(`btn-peng-${t}`);
    if (btn) {
      btn.classList.toggle("text-amber-300", t === tab);
      btn.classList.toggle("bg-white/10", t === tab);
    }
  });
}

// Query Hemat Spark: Filter berdasarkan unor_induk + periode aktif
async function loadSkpdUsulan(userData) {
  const selectedPeriode = document.getElementById("peng-filter-periode").value || daftarPeriodeAktif[0];
  setLoading(true);
  try {
    const q = query(
      collection(db, "usulan"),
      where("unor_induk", "==", userData.unor_induk),
      where("data_spesifik.periode_kp", "==", selectedPeriode)
    );
    const snap = await getDocs(q);
    skpdUsulanList = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
    updateStatistikPengelola();
    renderTablePengelola();
  } catch (err) {
    console.error(err);
    Swal.fire("Gagal Memuat Data", err.message, "error");
  } finally {
    setLoading(false);
  }
}

function updateStatistikPengelola() {
  const total = skpdUsulanList.length;
  const countSkpd = (st) => skpdUsulanList.filter((u) => u.status_skpd === st).length;

  document.getElementById("stat-peng-total").textContent = total;
  document.getElementById("stat-peng-menunggu").textContent = countSkpd("Menunggu");
  document.getElementById("stat-peng-proses").textContent = countSkpd("Proses – Verval");
  document.getElementById("stat-peng-bts").textContent = countSkpd("BTS – Perlu Perbaikan");
  document.getElementById("stat-peng-acc").textContent = countSkpd("ACC – Profil/Berkas Sesuai");
  document.getElementById("stat-peng-tms").textContent = countSkpd("TMS – Ditunda/Batal");

  // Progres Tingkat Instansi (BKPSDM)
  const belum = skpdUsulanList.filter((u) => !u.status_bkpsdm || u.status_bkpsdm === "Belum Diproses").length;
  const bts = skpdUsulanList.filter((u) => u.status_bkpsdm === "BTS – Perlu Perbaikan").length;
  const tms = skpdUsulanList.filter((u) => u.status_bkpsdm === "TMS – Ditunda/Batal").length;
  const selesai = skpdUsulanList.filter((u) => u.status_bkpsdm === "Selesai – Terbit SK").length;
  const proses = Math.max(0, total - belum - bts - tms - selesai);
  const pct = total > 0 ? Math.round((selesai / total) * 100) : 0;

  document.getElementById("stat-peng-bkpsdm-belum").textContent = belum;
  document.getElementById("stat-peng-bkpsdm-proses").textContent = proses;
  document.getElementById("stat-peng-bkpsdm-bts").textContent = bts;
  document.getElementById("stat-peng-bkpsdm-selesai").textContent = selesai;
  document.getElementById("stat-peng-bkpsdm-tms").textContent = tms;
  document.getElementById("stat-peng-bkpsdm-pct").textContent = `${pct}% Terbit SK`;
  document.getElementById("stat-peng-bkpsdm-bar").style.width = `${pct}%`;
}

function renderTablePengelola() {
  const tbody = document.getElementById("tbody-pengelola");
  const keyword = document.getElementById("peng-search").value.trim().toLowerCase();
  const golFilter = document.getElementById("peng-filter-gol").value;
  const statusFilter = document.getElementById("peng-filter-status").value;

  const filtered = skpdUsulanList.filter((u) => {
    const ds = u.data_spesifik || {};
    // Cari berdasarkan Nama, NIP, dan (tersembunyi) Jenis Kenaikan Pangkat
    const matchText = !keyword ||
      (u.nama || "").toLowerCase().includes(keyword) ||
      (u.nip || "").includes(keyword) ||
      (ds.jenis_kp || "").toLowerCase().includes(keyword);

    const matchGol = !golFilter || ds.golongan_tujuan === golFilter;

    let matchStatus = true;
    if (statusFilter) {
      const [scope, val] = statusFilter.split("::");
      matchStatus = scope === "skpd" ? u.status_skpd === val : u.status_bkpsdm === val;
    }

    return matchText && matchGol && matchStatus;
  });

  lastFilteredList = filtered;

  if (filtered.length === 0) {
    tbody.innerHTML = `<tr><td colspan="6" class="px-4 py-10 text-center text-slate-400">Tidak ada data usulan pada periode & filter ini.</td></tr>`;
    renderSmartPagination({
      totalItems: 0,
      currentPage: 1,
      pageSize: pengPageSize,
      infoElId: "peng-page-info",
      controlsElId: "peng-page-controls"
    });
    return;
  }

  const totalPages = pengPageSize === "all" ? 1 : Math.max(1, Math.ceil(filtered.length / pengPageSize));
  if (pengCurrentPage > totalPages) pengCurrentPage = totalPages;

  const pageItems = pengPageSize === "all"
    ? filtered
    : filtered.slice((pengCurrentPage - 1) * pengPageSize, pengCurrentPage * pengPageSize);

  tbody.innerHTML = pageItems.map((u) => {
    const sp = u.snapshot_profil || {};
    const ds = u.data_spesifik || {};
    const unitKerja = sp.nama_unit_kerja ? `${sp.nama_unit_kerja}` : (sp.unor_induk || u.unor_induk || "-");
    const tglSkpd = formatWaktuID(u.status_skpd_at || u.catatan_pengelola_at);
    const tglBkpsdm = formatWaktuID(u.status_bkpsdm_at || u.catatan_verifikator_at);
    const tglTanggapan = formatWaktuID(u.tanggapan_pengusul_at);

    return `
      <tr class="hover:bg-slate-50/80 transition">
        <!-- 1. Pengusul -->
        <td class="px-3.5 py-3">
          <p class="font-bold text-slate-900 leading-snug">${escapeHtml(u.nama)}</p>
          <p class="text-[11px] text-slate-500">${escapeHtml(u.nip)}</p>
          <p class="text-[11px] text-slate-600 mt-0.5">
            <strong>${escapeHtml(sp.golongan || "-")}</strong>${sp.tmt_golongan ? ` <span class="text-slate-500"> • TMT ${escapeHtml(formatTglSingkat(sp.tmt_golongan))}</span>` : ""}
          </p>
          <p class="text-[11px] text-slate-500 leading-tight mt-0.5">${escapeHtml(unitKerja)}</p>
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

        <!-- 6. Aksi -->
        <td class="px-3.5 py-3 text-right whitespace-nowrap">
          <div class="inline-flex items-center gap-1.5">
            ${u.folder_gdrive_url
              ? `<a href="${u.folder_gdrive_url}" target="_blank" title="Buka Folder Drive"
                   class="px-2.5 py-1.5 rounded-lg bg-amber-100 hover:bg-amber-200 text-amber-800 font-semibold transition">
                   <i class="fa-brands fa-google-drive"></i>
                 </a>`
              : ""}
            <button type="button" data-verval-id="${u.id}" title="Verifikasi & Validasi"
              class="px-2.5 py-1.5 rounded-lg bg-[#132F5B] hover:bg-[#0B1D3A] text-white font-semibold transition">
              Verval
            </button>
            ${u.sk_url
              ? `<a href="${u.sk_url}" target="_blank" title="Unduh SK (PDF)"
                   class="px-2.5 py-1.5 rounded-lg bg-rose-100 hover:bg-rose-200 text-rose-700 font-semibold transition">
                   <i class="fa-solid fa-file-pdf"></i>
                 </a>`
              : ""}
          </div>
        </td>
      </tr>
    `;
  }).join("");

  tbody.querySelectorAll("[data-verval-id]").forEach((btn) => {
    btn.addEventListener("click", () => openVervalModal(btn.dataset.vervalId));
  });

  renderSmartPagination({
    totalItems: filtered.length,
    currentPage: pengCurrentPage,
    pageSize: pengPageSize,
    infoElId: "peng-page-info",
    controlsElId: "peng-page-controls",
    onPageChange: (newPage) => {
      pengCurrentPage = newPage;
      renderTablePengelola();
    }
  });
}

// Buka Modal Verval (+ Cek izin Edit Terbatas)
function openVervalModal(id) {
  const u = skpdUsulanList.find((x) => x.id === id);
  if (!u) return;
  activeVervalItem = u;

  const ds = u.data_spesifik || {};
  const sp = u.snapshot_profil || {};
  const unitLengkap = sp.nama_unit_kerja ? `${sp.nama_unit_kerja} — ${u.unor_induk}` : u.unor_induk;

  // Ganti "vp-" menjadi "vv-" saat menempel di panel-verifikator.js
  document.getElementById("vp-title").innerHTML = `
    <span class="text-base sm:text-lg font-extrabold text-white tracking-tight">${escapeHtml(u.nama_layanan)}</span>${
      ds.periode_kp
        ? ` <span class="text-white/30 mx-1">•</span> <span class="inline-block px-2.5 py-0.5 rounded-full bg-white/15 text-amber-300 text-xs font-semibold align-middle">Periode ${escapeHtml(ds.periode_kp)}</span>`
        : ""
    }
  `;

  const tglAjuan = formatWaktuID(u.created_at);
  const viaPengelola = u.dibuat_oleh_pengelola ? ` <span class="text-amber-300 font-medium">(via Pengelola)</span>` : "";
  document.getElementById("vp-subtitle").innerHTML = `
    <div class="flex flex-wrap items-center gap-1.5 mt-1.5">
      <span class="px-1.5 py-0.5 rounded bg-amber-400 text-[#132F5B] text-[10px] font-extrabold uppercase tracking-wide">Pengusul</span>
      <span class="text-sm font-bold text-white">${escapeHtml(u.nama)} <span class="text-white/40 font-normal">/</span> ${escapeHtml(u.nip)}</span>
    </div>
    ${tglAjuan ? `<span class="block text-[11px] text-slate-300 mt-1"><i class="fa-regular fa-calendar-plus mr-1"></i>Diajukan: ${tglAjuan}${viaPengelola}</span>` : ""}
  `;

  const waClean = (sp.no_wa || "").replace(/\D/g, "").replace(/^0/, "62");
  const waLink = waClean ? `https://wa.me/${waClean}` : "";

  document.getElementById("vp-info-box").innerHTML = `
    <div class="grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-3 text-xs pt-1">
      <!-- Data Profil Pegawai -->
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

      <!-- Pemisah ke Data Usulan KP -->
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

      <!-- Bar Bawah: No. WA (Klik ke WA) & Folder GDrive -->
      <div class="sm:col-span-2 border-t border-slate-200/80 pt-3 flex flex-wrap items-center justify-between gap-2">
        <div>
          <p class="text-[10px] text-slate-400 font-medium">Nomor WhatsApp</p>
          ${waLink
            ? `<a href="${waLink}" target="_blank" class="inline-flex items-center font-semibold text-emerald-700 hover:text-emerald-800 hover:underline mt-0.5">
                 <i class="fa-brands fa-whatsapp mr-1.5 text-sm"></i>${escapeHtml(sp.no_wa)}
               </a>`
            : `<span class="font-semibold text-slate-500">-</span>`
          }
        </div>
        ${u.folder_gdrive_url
          ? `<a href="${u.folder_gdrive_url}" target="_blank"
               class="inline-flex items-center px-3.5 py-2 rounded-xl bg-amber-100 hover:bg-amber-200 text-amber-900 text-xs font-bold transition shadow-xs">
               <i class="fa-brands fa-google-drive mr-1.5"></i>Buka Berkas Usul
             </a>`
          : ""
        }
      </div>
    </div>
  `;

  // Cek apakah masih boleh edit terbatas (belum ACC BKPSDM & belum Selesai)
  const stBkpsdm = u.status_bkpsdm || "";
  const canEdit = !stBkpsdm.startsWith("ACC") && stBkpsdm !== "Selesai – Terbit SK";
  document.getElementById("btn-toggle-vp-edit").classList.toggle("hidden", !canEdit);
  document.getElementById("form-vp-edit").classList.add("hidden");

  // Isi nilai awal form edit terbatas
  document.getElementById("vpe-unit").value = sp.nama_unit_kerja || "";
  document.getElementById("vpe-gol-asal").value = sp.golongan || "";
  document.getElementById("vpe-tmt-gol").value = sp.tmt_golongan || "";
  document.getElementById("vpe-jabatan").value = sp.nama_jabatan || "";
  document.getElementById("vpe-wa").value = sp.no_wa || "";
  document.getElementById("vpe-jenis-kp").value = ds.jenis_kp || "Reguler – Pelaksana";
  document.getElementById("vpe-gol-tujuan").value = ds.golongan_tujuan || "";
  document.getElementById("vpe-atasan").value = ds.nama_atasan || "";
  document.getElementById("vpe-nip-atasan").value = ds.nip_atasan || "";

  document.getElementById("vp-tanggapan").textContent = u.tanggapan_pengusul || "Belum ada tanggapan.";
  document.getElementById("vp-tanggapan-time").textContent = u.tanggapan_pengusul ? formatWaktuID(u.tanggapan_pengusul_at) : "";
  document.getElementById("vp-catver").textContent = u.catatan_verifikator || "Belum ada catatan.";
  document.getElementById("vp-catver-time").textContent = u.catatan_verifikator ? formatWaktuID(u.catatan_verifikator_at) : "";

  document.getElementById("vp-status").value = u.status_skpd || "Menunggu";
  document.getElementById("vp-catatan").value = u.catatan_pengelola || "";

  document.getElementById("modal-verval-pengelola").classList.remove("hidden");
}

// Toggle Panel Edit Terbatas
document.getElementById("btn-toggle-vp-edit").addEventListener("click", () => {
  document.getElementById("form-vp-edit").classList.toggle("hidden");
});
document.getElementById("btn-batal-vp-edit").addEventListener("click", () => {
  document.getElementById("form-vp-edit").classList.add("hidden");
});

// Simpan Perbaikan Data Terbatas oleh Pengelola
document.getElementById("form-vp-edit").addEventListener("submit", async (e) => {
  e.preventDefault();
  if (!activeVervalItem) return;

  const nipAtasan = document.getElementById("vpe-nip-atasan").value.replace(/\D/g, "").trim();
  if (nipAtasan && !/^\d{16,18}$/.test(nipAtasan)) {
    return Swal.fire("NIP Atasan Tidak Valid", "Jika diisi, wajib 18 digit angka tanpa spasi.", "warning");
  }

  const noWa = document.getElementById("vpe-wa").value.replace(/\D/g, "").trim();
  if (noWa && (noWa.length < 9 || noWa.length > 15)) {
    return Swal.fire("Nomor WA Tidak Valid", "Masukkan nomor WA berupa angka tanpa spasi (9–15 digit).", "warning");
  }

  const golAsal = document.getElementById("vpe-gol-asal").value;
  const golAsalObj = REF_GOLONGAN_PNS.find((g) => g.gol === golAsal);
  const golTujuan = document.getElementById("vpe-gol-tujuan").value;
  const golTujuanObj = REF_GOLONGAN_PNS.find((g) => g.gol === golTujuan);

  const newSnapshot = {
    ...(activeVervalItem.snapshot_profil || {}),
    nama_unit_kerja: document.getElementById("vpe-unit").value.trim(),
    golongan: golAsal,
    pangkat: golAsalObj ? golAsalObj.pangkat : (activeVervalItem.snapshot_profil?.pangkat || ""),
    tmt_golongan: document.getElementById("vpe-tmt-gol").value,
    nama_jabatan: document.getElementById("vpe-jabatan").value.trim(),
    no_wa: noWa
  };

  const newDataSpec = {
    ...(activeVervalItem.data_spesifik || {}),
    jenis_kp: document.getElementById("vpe-jenis-kp").value,
    golongan_tujuan: golTujuan,
    pangkat_tujuan: golTujuanObj ? golTujuanObj.pangkat : "",
    nama_atasan: document.getElementById("vpe-atasan").value.trim(),
    nip_atasan: nipAtasan
  };

  setLoading(true);
  try {
    await updateDoc(doc(db, "usulan", activeVervalItem.id), {
      snapshot_profil: newSnapshot,
      data_spesifik: newDataSpec,
      diedit_oleh_pengelola: `${window.CURRENT_USER.nama}`,
      updated_at: serverTimestamp()
    });
    await loadSkpdUsulan(window.CURRENT_USER);
    openVervalModal(activeVervalItem.id);
    Swal.fire("Data Diperbarui", "Perbaikan data snapshot & usulan berhasil disimpan.", "success");
  } finally {
    setLoading(false);
  }
});

// Simpan Keputusan Verval Pengelola
document.getElementById("form-verval-pengelola").addEventListener("submit", async (e) => {
  e.preventDefault();
  if (!activeVervalItem) return;

  const statusSkpd = document.getElementById("vp-status").value;
  const catatan = document.getElementById("vp-catatan").value.trim();

  setLoading(true);
  try {
    const payload = {
      status_skpd: statusSkpd,
      status_skpd_at: serverTimestamp(),
      catatan_pengelola: catatan,
      terakhir_diubah_oleh: `${window.CURRENT_USER.nama} (Pengelola)`,
      riwayat_log: arrayUnion({
        waktu: new Date().toISOString(),
        aktor: window.CURRENT_USER?.nama || "Pengelola SKPD",
        peran: "Pengelola SKPD",
        status: statusSkpd,
        catatan: catatan || "-"
      }),
      updated_at: serverTimestamp()
    };
    if (catatan !== (activeVervalItem.catatan_pengelola || "")) {
      payload.catatan_pengelola_at = serverTimestamp();
    }

    await updateDoc(doc(db, "usulan", activeVervalItem.id), payload);
    document.getElementById("modal-verval-pengelola").classList.add("hidden");
    await loadSkpdUsulan(window.CURRENT_USER);
    Swal.fire("Tersimpan", "Status verifikasi SKPD berhasil diperbarui.", "success");
  } finally {
    setLoading(false);
  }
});

// Ekspor Excel (.xlsx)
document.getElementById("btn-export-excel").addEventListener("click", () => {
  document.getElementById("menu-peng-unduh").classList.add("hidden");
  if (lastFilteredList.length === 0) return Swal.fire("Data Kosong", "Tidak ada data untuk diunduh.", "info");

  const periode = document.getElementById("peng-filter-periode").value;
  const rows = lastFilteredList.map((u, idx) => {
    const sp = u.snapshot_profil || {};
    const ds = u.data_spesifik || {};
    return {
      No: idx + 1,
      NIP: u.nip,
      Nama: u.nama,
      "Gol. Saat Ini": sp.golongan || "-",
      "Unit Kerja": sp.nama_unit_kerja || u.unor_induk || "-",
      "Gol. Tujuan": ds.golongan_tujuan || "-",
      "Jenis KP": ds.jenis_kp || "-",
      "Status SKPD": u.status_skpd || "-",
      "Catatan SKPD": u.catatan_pengelola || "-",
      "Status BKPSDM": u.status_bkpsdm || "-",
      "Catatan BKPSDM": u.catatan_verifikator || "-",
      "Tanggapan Pengusul": u.tanggapan_pengusul || "-"
    };
  });

  const ws = XLSX.utils.json_to_sheet(rows);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, "Rekap KP");
  const skpd = (window.CURRENT_USER?.unor_singkatan || "SKPD").replace(/\s+/g, "_");
  XLSX.writeFile(wb, `Rekap_KP_${skpd}_${periode.replace(/\s+/g, "_")}.xlsx`);
});

// Ekspor PDF (.pdf Lanskap)
document.getElementById("btn-export-pdf").addEventListener("click", () => {
  document.getElementById("menu-peng-unduh").classList.add("hidden");
  if (lastFilteredList.length === 0) return Swal.fire("Data Kosong", "Tidak ada data untuk diunduh.", "info");

  const { jsPDF } = window.jspdf;
  const docPdf = new jsPDF({ orientation: "landscape", unit: "mm", format: "a4" });
  const periode = document.getElementById("peng-filter-periode").value;
  const unor = window.CURRENT_USER?.unor_induk || "SKPD";

  docPdf.setFontSize(13);
  docPdf.text(`REKAP USUL KENAIKAN PANGKAT — PERIODE ${periode.toUpperCase()}`, 14, 15);
  docPdf.setFontSize(9);
  docPdf.text(`Unit Organisasi Induk: ${unor}  |  Dicetak: ${formatWaktuID(new Date())}`, 14, 21);

  const body = lastFilteredList.map((u, i) => {
    const sp = u.snapshot_profil || {};
    const ds = u.data_spesifik || {};
    return [
      i + 1,
      `${u.nama}\n${u.nip}\nGol. ${sp.golongan || "-"}`,
      sp.nama_unit_kerja || u.unor_induk || "-",
      `${ds.golongan_tujuan || "-"}\n(${ds.jenis_kp || "-"})`,
      `${u.status_skpd}${u.catatan_pengelola ? `\n${u.catatan_pengelola}` : ""}`,
      `${u.status_bkpsdm}${u.catatan_verifikator ? `\n${u.catatan_verifikator}` : ""}`,
      u.tanggapan_pengusul || "-"
    ];
  });

  docPdf.autoTable({
    startY: 25,
    head: [["No", "Pengusul", "Unit Kerja", "Gol. Tujuan", "Status SKPD", "Status BKPSDM", "Tanggapan"]],
    body,
    styles: { fontSize: 7.5, cellPadding: 2, overflow: "linebreak" },
    headStyles: { fillColor: [19, 47, 91] }
  });

  const skpd = (window.CURRENT_USER?.unor_singkatan || "SKPD").replace(/\s+/g, "_");
  docPdf.save(`Rekap_KP_${skpd}_${periode.replace(/\s+/g, "_")}.pdf`);
});

// Fitur Buat Usulan Titipan (Cepat via NIP dari ref_pegawai)
// ================= FITUR TAMBAH USUL LENGKAP (MODAL + AUTO-FILL + PROFIL TITIPAN) =================
let tuVerifiedPegawai = null;

function resetTambahUsulModal() {
  tuVerifiedPegawai = null;
  document.getElementById("tu-nip").value = "";
  document.getElementById("tu-pegawai-info").classList.add("hidden");
  document.getElementById("form-tambah-usul").reset();
  document.getElementById("form-tambah-usul").classList.add("hidden");
  document.getElementById("tu-wrap-nama-unit").classList.add("hidden");
  document.getElementById("tu-wrap-jenjang-jf").classList.add("hidden");

  // Isi opsi dropdown Periode & Golongan
  const golOpts = `<option value="">-- Pilih Golongan --</option>` +
    REF_GOLONGAN_PNS.map((g) => `<option value="${g.gol}">${g.gol}</option>`).join("");
  document.getElementById("tu-gol-asal").innerHTML = golOpts;
  document.getElementById("tu-gol-tujuan").innerHTML = golOpts;
  document.getElementById("tu-periode").innerHTML = daftarPeriodeAktif.map((p) => {
    const cek = cekBatasGlobal(p);
    return `<option value="${p}" ${!cek.ok ? "disabled" : ""}>${p}${!cek.ok ? " (Ditutup / Belum Dibuka)" : ""}</option>`;
  }).join("");
  document.getElementById("tu-unor-induk").value = window.CURRENT_USER?.unor_induk || "";
}

document.getElementById("btn-open-titipan").addEventListener("click", () => {
  const hasilCek = daftarPeriodeAktif.map((p) => ({ periode: p, ...cekBatasGlobal(p) }));
  const adaYangBuka = hasilCek.some((h) => h.ok);

  if (!adaYangBuka) {
    const detailHtml = hasilCek
      .map((h) => `<li class="mb-1"><strong>${escapeHtml(h.periode)}:</strong> ${escapeHtml(h.pesan)}</li>`)
      .join("");
    return Swal.fire({
      title: "Masa Pengusulan Global Ditutup",
      html: `<p class="text-xs text-slate-500 mb-2">Saat ini tidak ada periode KP yang sedang dibuka oleh BKPSDM:</p>
             <ul class="text-left text-xs text-slate-600 list-disc pl-4 space-y-1">${detailHtml}</ul>`,
      icon: "warning",
      confirmButtonText: "Mengerti",
      confirmButtonColor: "#132F5B"
    });
  }

  resetTambahUsulModal();
  document.getElementById("modal-tambah-usul").classList.remove("hidden");
});

document.getElementById("btn-close-tu").addEventListener("click", () => document.getElementById("modal-tambah-usul").classList.add("hidden"));
document.getElementById("btn-batal-tu").addEventListener("click", () => document.getElementById("modal-tambah-usul").classList.add("hidden"));

// Input NIP hanya angka
document.getElementById("tu-nip").addEventListener("input", (e) => {
  e.target.value = e.target.value.replace(/\D/g, "").slice(0, 18);
});
document.getElementById("tu-nip-atasan").addEventListener("input", (e) => {
  e.target.value = e.target.value.replace(/\D/g, "").slice(0, 18);
});

["tu-wa", "vpe-wa"].forEach((id) => {
  document.getElementById(id)?.addEventListener("input", (e) => {
    e.target.value = e.target.value.replace(/\D/g, "").slice(0, 15);
  });
});

// Toggle Unit Kerja & Jenjang JF + Auto-fill Pangkat
document.getElementById("tu-jenis-unit").addEventListener("change", (e) => {
  const isSub = e.target.value !== "Unor Induk";
  document.getElementById("tu-wrap-nama-unit").classList.toggle("hidden", !isSub);
  document.getElementById("tu-nama-unit").required = isSub;
});

document.getElementById("tu-jenis-jab").addEventListener("change", (e) => {
  const isJf = e.target.value === "Fungsional";
  document.getElementById("tu-wrap-jenjang-jf").classList.toggle("hidden", !isJf);
  document.getElementById("tu-jenjang-jf").required = isJf;
});

document.getElementById("tu-gol-asal").addEventListener("change", (e) => {
  const found = REF_GOLONGAN_PNS.find((g) => g.gol === e.target.value);
  document.getElementById("tu-pangkat-asal").value = found ? found.pangkat : "";
});

document.getElementById("tu-gol-tujuan").addEventListener("change", (e) => {
  const found = REF_GOLONGAN_PNS.find((g) => g.gol === e.target.value);
  document.getElementById("tu-pangkat-tujuan").value = found ? found.pangkat : "";
});

// Cek NIP + Auto-fill dari Akun Users / Profil Titipan
document.getElementById("btn-tu-cek-nip").addEventListener("click", async () => {
  const nip = document.getElementById("tu-nip").value.trim();
  if (!/^\d{18}$/.test(nip)) {
    return Swal.fire("NIP Tidak Valid", "NIP wajib terdiri dari 18 digit angka.", "warning");
  }

  setLoading(true);
  try {
    const refSnap = await getDoc(doc(db, "ref_pegawai", nip));
    if (!refSnap.exists()) {
      return Swal.fire("NIP Tidak Ditemukan", "NIP tidak terdaftar di database Referensi Pegawai.", "error");
    }

    const emp = refSnap.data();
    if (emp.status_kepegawaian !== "PNS") {
      return Swal.fire("Tidak Memenuhi Syarat", `Status pegawai adalah ${emp.status_kepegawaian}. Usul Kenaikan Pangkat hanya berlaku bagi PNS.`, "warning");
    }

    // Cek apakah pegawai sudah memiliki usulan KP yang masih aktif (belum Selesai & belum TMS)
    const qCekUsul = query(
      collection(db, "usulan"),
      where("unor_induk", "==", window.CURRENT_USER.unor_induk),
      where("nip", "==", nip)
    );
    const usulSnap = await getDocs(qCekUsul);
    const usulAktif = usulSnap.docs
      .map((d) => d.data())
      .find((u) => {
        if (u.kode_layanan !== "kp") return false;
        const isTms = u.status_skpd === "TMS – Ditunda/Batal" || u.status_bkpsdm === "TMS – Ditunda/Batal";
        const isSelesai = u.status_bkpsdm === "Selesai – Terbit SK";
        return !isTms && !isSelesai;
      });

    if (usulAktif) {
      return Swal.fire({
        title: "Usulan Masih Berjalan",
        html: `Pegawai atas nama <strong>${escapeHtml(emp.nama)}</strong> sudah memiliki Usul Kenaikan Pangkat yang masih aktif pada periode <strong>${escapeHtml(usulAktif.data_spesifik?.periode_kp || "-")}</strong>.<br><br>
          <span class="text-xs text-slate-600">Status SKPD: <strong>${escapeHtml(usulAktif.status_skpd)}</strong><br>Status BKPSDM: <strong>${escapeHtml(usulAktif.status_bkpsdm)}</strong></span>`,
        icon: "warning",
        confirmButtonText: "Mengerti",
        confirmButtonColor: "#132F5B"
      });
    }

    // Cek apakah profil sudah dilengkapi oleh Pengusul atau tersimpan di profil_titipan
    let existingProfil = null;
    let sumberProfil = "Belum ada data profil tersimpan. Silakan lengkapi di bawah.";

    const titipSnap = await getDoc(doc(db, "profil_titipan", nip));
    if (titipSnap.exists()) {
      existingProfil = titipSnap.data();
      sumberProfil = existingProfil.sumber_profil === "pengusul"
        ? "Data profil otomatis dimuat dari profil yang sudah dilengkapi Pengusul (tetap bisa Anda edit untuk usulan ini)."
        : "Data profil otomatis dimuat dari riwayat usulan sebelumnya (tetap bisa Anda edit untuk usulan ini).";
    }

    tuVerifiedPegawai = { nip, nama: emp.nama, status_kepegawaian: emp.status_kepegawaian };

    document.getElementById("tu-nama-pegawai").textContent = emp.nama;
    document.getElementById("tu-status-kepeg").textContent = emp.status_kepegawaian;
    document.getElementById("tu-autofill-note").textContent = sumberProfil;
    document.getElementById("tu-pegawai-info").classList.remove("hidden");

    // Auto-fill form jika data profil sudah ada
    if (existingProfil) {
      const jUnit = existingProfil.jenis_unit_kerja || "Unor Induk";
      document.getElementById("tu-jenis-unit").value = jUnit;
      document.getElementById("tu-jenis-unit").dispatchEvent(new Event("change"));
      document.getElementById("tu-nama-unit").value = existingProfil.nama_unit_kerja || "";

      document.getElementById("tu-gol-asal").value = existingProfil.golongan || "";
      document.getElementById("tu-gol-asal").dispatchEvent(new Event("change"));
      document.getElementById("tu-tmt-gol").value = existingProfil.tmt_golongan || "";
      document.getElementById("tu-wa").value = existingProfil.no_wa || "";
      document.getElementById("tu-tempat-lahir").value = existingProfil.tempat_lahir || "";
      document.getElementById("tu-tgl-lahir").value = existingProfil.tanggal_lahir || "";

      document.getElementById("tu-jenis-jab").value = existingProfil.jenis_jabatan || "";
      document.getElementById("tu-jenis-jab").dispatchEvent(new Event("change"));
      document.getElementById("tu-jenjang-jf").value = existingProfil.jenjang_jf || "";
      document.getElementById("tu-nama-jab").value = existingProfil.nama_jabatan || "";
      document.getElementById("tu-tmt-jab").value = existingProfil.tmt_jabatan || "";
    }

    document.getElementById("form-tambah-usul").classList.remove("hidden");
  } catch (err) {
    console.error(err);
    Swal.fire("Gagal Memeriksa NIP", err.message, "error");
  } finally {
    setLoading(false);
  }
});

// Submit Tambah Usul Lengkap + Simpan Jembatan profil_titipan/{nip}
document.getElementById("form-tambah-usul").addEventListener("submit", async (e) => {
  e.preventDefault();
  if (!tuVerifiedPegawai) return;

  const nipAtasan = document.getElementById("tu-nip-atasan").value.trim();
  if (nipAtasan && !/^\d{16,18}$/.test(nipAtasan)) {
    return Swal.fire("NIP Atasan Tidak Valid", "Jika diisi, wajib 18 digit angka tanpa spasi.", "warning");
  }

  const noWa = document.getElementById("tu-wa").value.replace(/\D/g, "").trim();
  if (noWa.length < 9 || noWa.length > 15) {
    return Swal.fire("Nomor WA Tidak Valid", "Masukkan nomor WA berupa angka tanpa spasi (9–15 digit).", "warning");
  }

  const unorInduk = window.CURRENT_USER.unor_induk;
  const jenisUnit = document.getElementById("tu-jenis-unit").value;
  const namaUnit = jenisUnit === "Unor Induk" ? "" : document.getElementById("tu-nama-unit").value.trim();
  const jenisJab = document.getElementById("tu-jenis-jab").value;

  const profilData = {
    jenis_unit_kerja: jenisUnit,
    nama_unit_kerja: namaUnit,
    unor_induk: unorInduk,
    golongan: document.getElementById("tu-gol-asal").value,
    pangkat: document.getElementById("tu-pangkat-asal").value,
    tmt_golongan: document.getElementById("tu-tmt-gol").value,
    tempat_lahir: document.getElementById("tu-tempat-lahir").value.trim(),
    tanggal_lahir: document.getElementById("tu-tgl-lahir").value,
    jenis_jabatan: jenisJab,
    nama_jabatan: document.getElementById("tu-nama-jab").value.trim(),
    jenjang_jf: jenisJab === "Fungsional" ? document.getElementById("tu-jenjang-jf").value : "",
    tmt_jabatan: document.getElementById("tu-tmt-jab").value,
    no_wa: noWa
  };

  const dataSpesifik = {
    periode_kp: document.getElementById("tu-periode").value,
    jenis_kp: document.getElementById("tu-jenis-kp").value,
    golongan_tujuan: document.getElementById("tu-gol-tujuan").value,
    pangkat_tujuan: document.getElementById("tu-pangkat-tujuan").value,
    nama_atasan: document.getElementById("tu-nama-atasan").value.trim(),
    nip_atasan: nipAtasan
  };

  // Validasi Batas Waktu Global BKPSDM
  const pObj = daftarPeriodeObj.find((p) => p.nama === dataSpesifik.periode_kp);
  const now = new Date();
  const gMulai = parseWitaDate(pObj?.mulai_wita);
  const gSelesai = parseWitaDate(pObj?.selesai_wita);
  if (gMulai && now < gMulai) {
    return Swal.fire("Belum Dibuka", `Masa pengusulan periode ${dataSpesifik.periode_kp} baru dibuka pada ${formatWaktuID(gMulai)}.`, "warning");
  }
  if (gSelesai && now > gSelesai) {
    return Swal.fire("Masa Pengusulan Ditutup", `Batas pengusulan global periode ${dataSpesifik.periode_kp} telah berakhir pada ${formatWaktuID(gSelesai)}.`, "warning");
  }

  setLoading(true);
  try {
    let folderUrl = "";
    if (GAS_GDRIVE_URL && !GAS_GDRIVE_URL.includes("GANTI_DENGAN")) {
      const res = await fetch(GAS_GDRIVE_URL, {
        method: "POST",
        body: JSON.stringify({
          tahun: 2027,
          kode_layanan: "kp",
          nama_layanan: "Usul Kenaikan Pangkat",
          nip: tuVerifiedPegawai.nip,
          nama: tuVerifiedPegawai.nama,
          unor_induk: unorInduk
        })
      });
      const json = await res.json();
      if (json.status !== "success") throw new Error(json.message || "Gagal membuat folder GDrive.");
      folderUrl = json.folderUrl;
    }

    // 1. Simpan dokumen usulan lengkap
    await addDoc(collection(db, "usulan"), {
      kode_layanan: "kp",
      nama_layanan: "Usul Kenaikan Pangkat",
      tahun: 2027,
      uid_pengusul: "",
      dibuat_oleh_pengelola: window.CURRENT_USER.nama,
      nip: tuVerifiedPegawai.nip,
      nama: tuVerifiedPegawai.nama,
      unor_induk: unorInduk,
      snapshot_profil: profilData,
      data_spesifik: dataSpesifik,
      folder_gdrive_url: folderUrl,
      sk_url: "",
      status_skpd: "Proses – Verval",
      status_skpd_at: serverTimestamp(),
      status_bkpsdm: "Belum Diproses",
      catatan_pengelola: "",
      catatan_verifikator: "",
      tanggapan_pengusul: "",
      created_at: serverTimestamp(),
      updated_at: serverTimestamp()
    });

    // 2. Simpan jembatan profil_titipan/{nip} agar otomatis terisi saat pegawai mendaftar
    await setDoc(doc(db, "profil_titipan", tuVerifiedPegawai.nip), {
      ...profilData,
      nip: tuVerifiedPegawai.nip,
      nama: tuVerifiedPegawai.nama,
      status_kepegawaian: tuVerifiedPegawai.status_kepegawaian,
      updated_at: serverTimestamp()
    }, { merge: true });

    document.getElementById("modal-tambah-usul").classList.add("hidden");
    await loadSkpdUsulan(window.CURRENT_USER);

    Swal.fire({
      title: "Usulan Berhasil Dibuat!",
      html: `Usulan atas nama <strong>${escapeHtml(tuVerifiedPegawai.nama)}</strong> berhasil disimpan beserta data profilnya.`,
      icon: "success",
      showCancelButton: Boolean(folderUrl),
      reverseButtons: true,
      cancelButtonText: "Tutup",
      cancelButtonColor: "#64748b",
      confirmButtonText: folderUrl ? "Buka Berkas Usul" : "OK",
      confirmButtonColor: "#132F5B"
    }).then((r) => {
      if (r.isConfirmed && folderUrl) window.open(folderUrl, "_blank");
    });
  } catch (err) {
    console.error(err);
    Swal.fire("Gagal Menyimpan", err.message, "error");
  } finally {
    setLoading(false);
  }
});

// Simpan Batas Lokal SKPD (Wajib di dalam rentang Global BKPSDM)
document.getElementById("form-batas-lokal").addEventListener("submit", async (e) => {
  e.preventDefault();
  const user = window.CURRENT_USER;
  if (!user?.unor_induk) return;

  const periode = document.getElementById("batas-periode").value;
  const mulai = document.getElementById("batas-mulai").value;
  const selesai = document.getElementById("batas-selesai").value;

  const dMulai = parseWitaDate(mulai);
  const dSelesai = parseWitaDate(selesai);

  if (!dMulai || !dSelesai || dSelesai <= dMulai) {
    return Swal.fire("Rentang Tidak Valid", "Waktu tutup harus lebih akhir dari waktu mulai.", "warning");
  }

  // Validasi terhadap jadwal global BKPSDM
  const pObj = daftarPeriodeObj.find((p) => p.nama === periode);
  const gMulai = parseWitaDate(pObj?.mulai_wita);
  const gSelesai = parseWitaDate(pObj?.selesai_wita);

  if (gMulai && dMulai < gMulai) {
    return Swal.fire("Di Luar Batas Global", `Waktu mulai lokal tidak boleh lebih awal dari jadwal global BKPSDM (${formatWaktuID(gMulai)}).`, "warning");
  }
  if (gSelesai && dSelesai > gSelesai) {
    return Swal.fire("Di Luar Batas Global", `Waktu tutup lokal tidak boleh melewati batas akhir global BKPSDM (${formatWaktuID(gSelesai)}).`, "warning");
  }

  setLoading(true);
  try {
    const docId = getDocIdLokal(user.unor_induk);
    const entry = { mulai_wita: `${mulai}:00+08:00`, selesai_wita: `${selesai}:00+08:00` };
    await setDoc(doc(db, "settings", docId), {
      unor_induk: user.unor_induk,
      per_periode: { [periode]: entry },
      diubah_oleh: user.nama || "",
      updated_at: serverTimestamp()
    }, { merge: true });

    batasLokalMap[periode] = entry;
    Swal.fire("Tersimpan", `Batas masa pengusulan lokal SKPD untuk periode ${periode} berhasil disimpan.`, "success");
  } finally {
    setLoading(false);
  }
});

// Event Listeners Navigasi & Filter
document.getElementById("btn-peng-beranda").addEventListener("click", () => switchPengelolaTab("beranda"));
document.getElementById("btn-peng-rekap").addEventListener("click", () => switchPengelolaTab("rekap"));
document.getElementById("btn-peng-batas").addEventListener("click", () => switchPengelolaTab("batas"));

document.getElementById("peng-dash-periode").addEventListener("change", (e) => {
  document.getElementById("peng-filter-periode").value = e.target.value;
  pengCurrentPage = 1;
  loadSkpdUsulan(window.CURRENT_USER);
});
document.getElementById("peng-filter-periode").addEventListener("change", (e) => {
  document.getElementById("peng-dash-periode").value = e.target.value;
  pengCurrentPage = 1;
  loadSkpdUsulan(window.CURRENT_USER);
});

document.getElementById("btn-peng-refresh").addEventListener("click", () => loadSkpdUsulan(window.CURRENT_USER));

// Dropdown Unduh
const btnUnduh = document.getElementById("btn-peng-unduh");
const menuUnduh = document.getElementById("menu-peng-unduh");
btnUnduh.addEventListener("click", (e) => {
  e.stopPropagation();
  menuUnduh.classList.toggle("hidden");
});
document.addEventListener("click", () => menuUnduh.classList.add("hidden"));

document.getElementById("btn-peng-export-log").addEventListener("click", () => {
  document.getElementById("menu-peng-unduh").classList.add("hidden");
  if (lastFilteredList.length === 0) return Swal.fire("Data Kosong", "Tidak ada data untuk diekspor.", "info");

  const periode = document.getElementById("peng-filter-periode").value;
  const rows = [];
  let no = 1;

  lastFilteredList.forEach((u) => {
    const logs = Array.isArray(u.riwayat_log) ? u.riwayat_log : [];
    const jalurUsulan = u.dibuat_oleh_pengelola ? "Usul Pengelola" : "Usul Mandiri";
    logs.forEach((log) => {
      rows.push({
        No: no++,
        Waktu: formatWaktuID(log.waktu),
        NIP: u.nip,
        Nama: u.nama,
        "Jalur Usulan": jalurUsulan,
        "Gol. Tujuan": u.data_spesifik?.golongan_tujuan || "-",
        "Jenis KP": u.data_spesifik?.jenis_kp || "-",
        Peran: log.peran || "-",
        Pelaku: log.aktor || "-",
        Status: log.status || "-",
        "Catatan / Alasan": log.catatan || "-"
      });
    });
  });

  if (rows.length === 0) {
    return Swal.fire("Log Masih Kosong", "Belum ada riwayat perubahan status yang tercatat pada periode ini.", "info");
  }

  const ws = XLSX.utils.json_to_sheet(rows);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, "Log Evaluasi SKPD");
  XLSX.writeFile(wb, `Log_Evaluasi_SKPD_${periode.replace(/\s+/g, "_")}.xlsx`);
});

// Tutup Modal Verval
document.getElementById("btn-close-vp").addEventListener("click", () => document.getElementById("modal-verval-pengelola").classList.add("hidden"));
document.getElementById("btn-batal-vp").addEventListener("click", () => document.getElementById("modal-verval-pengelola").classList.add("hidden"));

document.getElementById("batas-periode")?.addEventListener("change", renderInfoBatasGlobal);

document.getElementById("peng-filter-gol").addEventListener("change", () => { pengCurrentPage = 1; renderTablePengelola(); });
document.getElementById("peng-filter-status").addEventListener("change", () => { pengCurrentPage = 1; renderTablePengelola(); });
document.getElementById("peng-search").addEventListener("input", () => { pengCurrentPage = 1; renderTablePengelola(); });
document.getElementById("peng-page-size")?.addEventListener("change", (e) => {
  pengPageSize = e.target.value === "all" ? "all" : Number(e.target.value);
  pengCurrentPage = 1;
  renderTablePengelola();
});
