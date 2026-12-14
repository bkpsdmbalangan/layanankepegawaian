import { db } from "./firebase-config.js";
import {
  collection, addDoc, query, where, getDocs, getDoc, doc, updateDoc, serverTimestamp
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";
import { DEFAULT_LAYANAN, GAS_GDRIVE_URL } from "./layanan-forms.js";
import { REF_GOLONGAN_PNS, getStatusBadgeClass } from "./referensi-statis.js";
import { initProfilView } from "./profil.js";

const loader = document.getElementById("global-loader");
const setLoading = (show) => loader.classList.toggle("hidden", !show);

let activeLayanan = null;
let activeDetailUsulan = null;
let myUsulanList = [];

export async function initBerandaUsulan(userData) {
  await loadUsulanSaya(userData);
  renderMenuLayanan(userData);
}

// Helper format tanggal YYYY-MM-DD -> 01 April 2022
function formatTanggalID(tglStr) {
  if (!tglStr) return "-";
  const d = new Date(tglStr);
  if (isNaN(d)) return tglStr;
  return d.toLocaleDateString("id-ID", { day: "2-digit", month: "long", year: "numeric" });
}

// Helper format Firestore Timestamp -> 12 Des 2026, 19:05 WITA
function formatWaktuID(ts, prefix = "Diperbarui: ") {
  if (!ts) return "";
  const d = typeof ts.toDate === "function" ? ts.toDate() : new Date(ts);
  if (isNaN(d)) return "";
  const tgl = d.toLocaleDateString("id-ID", { day: "2-digit", month: "short", year: "numeric" });
  const jam = d.toLocaleTimeString("id-ID", { hour: "2-digit", minute: "2-digit", hour12: false });
  return `${prefix}${tgl}, ${jam} WITA`;
}

// Helper teks tanggal pengajuan (mandiri vs via Pengelola)
function getInfoAjuan(u) {
  const tgl = formatWaktuID(u.created_at, "");
  if (!tgl) return "";
  return u.dibuat_oleh_pengelola
    ? `Diusulkan oleh Pengelola SKPD • ${tgl}`
    : `Diajukan: ${tgl}`;
}

// Helper cek apakah usulan masih aktif (belum Selesai & belum TMS)
function isUsulanAktif(u) {
  const isTms = u.status_skpd === "TMS – Ditolak/Ditunda/Batal" || u.status_bkpsdm === "TMS – Ditolak/Ditunda/Batal";
  const isSelesai = u.status_bkpsdm === "Selesai – Terbit SK";
  return !isTms && !isSelesai;
}

// Helper cek apakah usulan masih boleh diedit Pengusul (belum ACC BKPSDM, belum Selesai, belum TMS)
function canEditUsulan(u) {
  const stBkpsdm = u.status_bkpsdm || "";
  const isAccOrDone = stBkpsdm.startsWith("ACC") || stBkpsdm === "Selesai – Terbit SK";
  const isTms = u.status_skpd === "TMS – Ditolak/Ditunda/Batal" || stBkpsdm === "TMS – Ditolak/Ditunda/Batal";
  return !isAccOrDone && !isTms;
}

// Helper render HTML Snapshot Profil (dipakai di Modal Buat Usulan & Modal Detail)
function buildSnapshotHTML(p, nip, nama, statusKepeg) {
  const unitKerja = p.jenis_unit_kerja === "Unor Induk"
    ? p.unor_induk
    : `${p.nama_unit_kerja} — ${p.unor_induk}`;

  return `
    <div class="pb-3 mb-3 border-b border-slate-200 flex items-center justify-between gap-2">
      <div>
        <p class="text-sm font-bold text-slate-900 leading-tight">${nama}</p>
        <p class="text-xs text-slate-500 mt-0.5">NIP. ${nip}</p>
      </div>
      ${statusKepeg ? `<span class="px-2.5 py-1 rounded-full text-[11px] font-semibold bg-indigo-100 text-indigo-700 shrink-0">${statusKepeg}</span>` : ""}
    </div>
    <div class="grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-3 text-xs">
      <div class="sm:col-span-2">
        <p class="text-[11px] text-slate-400 font-medium">Unit Kerja / Organisasi</p>
        <p class="font-semibold text-slate-800 mt-0.5">${unitKerja}</p>
      </div>
      <div class="sm:col-span-2">
        <p class="text-[11px] text-slate-400 font-medium">Jabatan Saat Ini</p>
        <p class="font-semibold text-slate-800 mt-0.5">
          ${p.nama_jabatan} <span class="text-slate-500 font-normal">(${p.jenis_jabatan}${p.jenjang_jf ? ` – ${p.jenjang_jf}` : ""})</span>
        </p>
      </div>
      <div>
        <p class="text-[11px] text-slate-400 font-medium">Golongan / Pangkat</p>
        <p class="font-semibold text-slate-800 mt-0.5">${p.golongan}${p.pangkat ? ` (${p.pangkat})` : ""}</p>
      </div>
      <div>
        <p class="text-[11px] text-slate-400 font-medium">TMT Golongan</p>
        <p class="font-semibold text-slate-800 mt-0.5">${formatTanggalID(p.tmt_golongan)}</p>
      </div>
      <div>
        <p class="text-[11px] text-slate-400 font-medium">TMT Jabatan</p>
        <p class="font-semibold text-slate-800 mt-0.5">${formatTanggalID(p.tmt_jabatan)}</p>
      </div>
      <div>
        <p class="text-[11px] text-slate-400 font-medium">Tempat, Tanggal Lahir</p>
        <p class="font-semibold text-slate-800 mt-0.5">${p.tempat_lahir}, ${formatTanggalID(p.tanggal_lahir)}</p>
      </div>
      <div class="sm:col-span-2 pt-2 border-t border-slate-200/70 flex items-center justify-between">
        <span class="text-[11px] text-slate-400 font-medium">Nomor WhatsApp Aktif</span>
        <span class="font-semibold text-emerald-700"><i class="fa-brands fa-whatsapp mr-1"></i>${p.no_wa}</span>
      </div>
    </div>
  `;
}

// Helper render field dinamis (dipakai untuk Buat Usulan & Edit Data Usulan)
async function renderDynamicFields(containerEl, layanan, existingValues = {}) {
  const periodeKPList = layanan.kode === "kp" ? await getPeriodeKPAktif() : [];

  containerEl.innerHTML = layanan.fields.map((f) => {
    const val = existingValues[f.id] || "";
    if (f.type === "periode_kp") {
      // Cek status tiap periode secara cepat (sudah di-cache)
      const optsHtml = periodeKPList.map((p) => {
        const pObj = cachedPeriodeDaftar.find((x) => x.nama === p);
        const lokal = cachedBatasLokal?.[p];
        const now = new Date();
        const gMulai = parseWitaDate(pObj?.mulai_wita);
        const gSelesai = parseWitaDate(pObj?.selesai_wita);
        const lMulai = parseWitaDate(lokal?.mulai_wita);
        const lSelesai = parseWitaDate(lokal?.selesai_wita);

        const tutup = (gMulai && now < gMulai) || (gSelesai && now > gSelesai) ||
                      (lMulai && now < lMulai) || (lSelesai && now > lSelesai);
        return `<option value="${p}" ${p === val ? "selected" : ""} ${tutup && p !== val ? "disabled" : ""}>${p}${tutup ? " (Ditutup / Belum Dibuka)" : ""}</option>`;
      }).join("");

      return `<div>
        <label class="block text-xs font-semibold text-slate-600 mb-1">${f.label}</label>
        <select name="${f.id}" required class="w-full px-3.5 py-2 rounded-xl border border-slate-300 text-sm bg-white">
          <option value="">-- Pilih Periode --</option>
          ${optsHtml}
        </select>
      </div>`;
    }
    if (f.type === "golongan_tujuan") {
      return `<div>
        <label class="block text-xs font-semibold text-slate-600 mb-1">${f.label}</label>
        <select name="${f.id}" data-gol-tujuan required class="w-full px-3.5 py-2 rounded-xl border border-slate-300 text-sm bg-white">
          <option value="">-- Pilih Golongan Tujuan --</option>
          ${REF_GOLONGAN_PNS.map((g) => `<option value="${g.gol}" ${g.gol === val ? "selected" : ""}>${g.gol}</option>`).join("")}
        </select>
      </div>`;
    }
    if (f.type === "readonly") {
      return `<div>
        <label class="block text-xs font-semibold text-slate-600 mb-1">${f.label}</label>
        <input type="text" name="${f.id}" data-pangkat-tujuan value="${val}" readonly placeholder="Terisi otomatis sesuai Golongan Tujuan"
          class="w-full px-3.5 py-2 rounded-xl bg-slate-100 border border-slate-200 text-sm text-slate-700" />
      </div>`;
    }
    if (f.type === "nip_atasan") {
      return `<div>
        <label class="block text-xs font-semibold text-slate-600 mb-1">${f.label}</label>
        <input type="text" name="${f.id}" data-nip-atasan value="${val}" maxlength="18" inputmode="numeric" placeholder="${f.placeholder || ""}"
          class="w-full px-3.5 py-2 rounded-xl border border-slate-300 text-sm" />
        <p class="text-[11px] text-slate-400 mt-1">Hanya angka (16 digit untuk NIK atau 18 digit untuk NIP), tanpa spasi. Boleh dikosongkan.</p>
      </div>`;
    }
    if (f.type === "select") {
      return `<div>
        <label class="block text-xs font-semibold text-slate-600 mb-1">${f.label}</label>
        <select name="${f.id}" ${f.required ? "required" : ""} class="w-full px-3.5 py-2 rounded-xl border border-slate-300 text-sm bg-white">
          <option value="">-- Pilih --</option>
          ${f.options.map((o) => `<option value="${o}" ${o === val ? "selected" : ""}>${o}</option>`).join("")}
        </select>
      </div>`;
    }
    return `<div>
      <label class="block text-xs font-semibold text-slate-600 mb-1">${f.label}</label>
      <input type="${f.type || "text"}" name="${f.id}" value="${val}" ${f.required ? "required" : ""} placeholder="${f.placeholder || ""}"
        class="w-full px-3.5 py-2 rounded-xl border border-slate-300 text-sm" />
    </div>`;
  }).join("");

  // Bind Golongan Tujuan -> Pangkat Tujuan
  const selGol = containerEl.querySelector("[data-gol-tujuan]");
  const inpPangkat = containerEl.querySelector("[data-pangkat-tujuan]");
  if (selGol && inpPangkat) {
    selGol.addEventListener("change", (e) => {
      const found = REF_GOLONGAN_PNS.find((g) => g.gol === e.target.value);
      inpPangkat.value = found ? found.pangkat : "";
    });
  }

  // Bind NIP Atasan hanya angka
  const inpNip = containerEl.querySelector("[data-nip-atasan]");
  if (inpNip) {
    inpNip.addEventListener("input", (e) => {
      e.target.value = e.target.value.replace(/\D/g, "").slice(0, 18);
    });
  }
}

let cachedPeriodeDaftar = [];
let cachedBatasLokal = null;

function parseWitaDate(str) {
  if (!str) return null;
  const iso = /[Z+]\d{2}:\d{2}$/.test(str) ? str : (str.length === 16 ? `${str}:00+08:00` : `${str}+08:00`);
  const d = new Date(iso);
  return isNaN(d) ? null : d;
}

async function cekBatasWaktuUsulan(periodeNama, unorInduk) {
  // Pastikan jadwal global sudah dimuat
  if (cachedPeriodeDaftar.length === 0) await getPeriodeKPAktif();
  const pObj = cachedPeriodeDaftar.find((p) => p.nama === periodeNama);
  const now = new Date();

  // 1. Cek Batas Global BKPSDM
  const gMulai = parseWitaDate(pObj?.mulai_wita);
  const gSelesai = parseWitaDate(pObj?.selesai_wita);
  if (gMulai && now < gMulai) {
    return { ok: false, pesan: `Masa pengusulan periode ${periodeNama} baru dibuka pada ${formatWaktuID(gMulai, "")}.` };
  }
  if (gSelesai && now > gSelesai) {
    return { ok: false, pesan: `Masa pengusulan periode ${periodeNama} telah ditutup pada ${formatWaktuID(gSelesai, "")}.` };
  }

  // 2. Cek Batas Lokal SKPD (cached agar hemat read)
  if (unorInduk) {
    if (cachedBatasLokal === null) {
      try {
        const docId = `lokal_${unorInduk.replace(/[^a-zA-Z0-9]/g, "_").toLowerCase()}`;
        const snap = await getDoc(doc(db, "settings", docId));
        cachedBatasLokal = snap.exists() ? (snap.data().per_periode || {}) : {};
      } catch (e) {
        cachedBatasLokal = {};
      }
    }
    const lokal = cachedBatasLokal[periodeNama];
    const lMulai = parseWitaDate(lokal?.mulai_wita);
    const lSelesai = parseWitaDate(lokal?.selesai_wita);
    if (lMulai && now < lMulai) {
      return { ok: false, pesan: `Masa pengusulan lokal SKPD Anda untuk periode ${periodeNama} baru dibuka pada ${formatWaktuID(lMulai, "")}.` };
    }
    if (lSelesai && now > lSelesai) {
      return { ok: false, pesan: `Masa pengusulan lokal SKPD Anda untuk periode ${periodeNama} telah ditutup pada ${formatWaktuID(lSelesai, "")}.` };
    }
  }

  return { ok: true };
}

async function getPeriodeKPAktif() {
  try {
    const snap = await getDoc(doc(db, "settings", "kp_periode"));
    if (snap.exists() && Array.isArray(snap.data().daftar)) {
      cachedPeriodeDaftar = snap.data().daftar;
      return cachedPeriodeDaftar.filter((p) => p.aktif).map((p) => p.nama);
    }
  } catch (e) {}
  return ["1 Februari 2027", "1 April 2027"];
}

// 1. Render Kartu Layanan (Terfilter Profil + Status Pengembangan + Anti-Duplikasi)
function renderMenuLayanan(user) {
  const container = document.getElementById("grid-layanan");
  const eligible = DEFAULT_LAYANAN.filter(
    (l) => l.aktif && l.allowed_status.includes(user.status_kepegawaian) && l.allowed_jabatan.includes(user.jenis_jabatan)
  );

  if (eligible.length === 0) {
    container.innerHTML = `<div class="col-span-full p-6 bg-white rounded-2xl border text-center text-sm text-slate-500">Belum ada layanan yang tersedia untuk profil Anda saat ini.</div>`;
    return;
  }

  container.innerHTML = eligible.map((l) => {
    const isDev = l.status_dev === "dev";
    const adaAktif = !isDev && myUsulanList.some((u) => u.kode_layanan === l.kode && isUsulanAktif(u));
    const isDisabled = isDev || adaAktif;

    let subInfo = `<p class="text-xs text-slate-500 mt-0.5">Klik untuk membuat usulan baru</p>`;
    if (isDev) {
      subInfo = `<span class="inline-block mt-1 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-amber-100 text-amber-700">Dalam Tahap Pengembangan</span>`;
    } else if (adaAktif) {
      subInfo = `<span class="inline-block mt-1 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-blue-100 text-blue-700">Terdapat usulan yang belum selesai</span>`;
    }

    return `
      <button type="button" data-kode-layanan="${l.kode}"
        class="text-left bg-white border rounded-2xl p-4 transition flex items-start gap-3.5 group ${
          isDisabled ? "border-slate-200 opacity-70 hover:opacity-90" : "border-slate-200 hover:border-indigo-400 hover:shadow-md"
        }">
        <div class="w-11 h-11 rounded-xl flex items-center justify-center shrink-0 transition ${
          isDisabled ? "bg-slate-100 text-slate-400" : "bg-indigo-50 text-indigo-600 group-hover:bg-indigo-600 group-hover:text-white"
        }">
          <i class="fa-solid ${l.ikon} text-lg"></i>
        </div>
        <div class="min-w-0">
          <h3 class="text-sm font-bold ${isDisabled ? "text-slate-600" : "text-slate-800 group-hover:text-indigo-700"}">${l.nama}</h3>
          ${subInfo}
        </div>
      </button>
    `;
  }).join("");

  container.querySelectorAll("[data-kode-layanan]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const layanan = DEFAULT_LAYANAN.find((x) => x.kode === btn.dataset.kodeLayanan);
      if (layanan.status_dev === "dev") {
        return Swal.fire({ title: layanan.nama, text: "Layanan ini sedang dalam tahap pengembangan dan akan segera diaktifkan.", icon: "info", confirmButtonText: "Mengerti", confirmButtonColor: "#4f46e5" });
      }
      if (myUsulanList.some((u) => u.kode_layanan === layanan.kode && isUsulanAktif(u))) {
        return Swal.fire({ title: "Usulan Masih Berjalan", text: `Anda masih memiliki ${layanan.nama} yang belum selesai. Pantau atau perbaiki data melalui Riwayat Usulan Saya di bawah.`, icon: "info", confirmButtonText: "Mengerti", confirmButtonColor: "#4f46e5" });
      }

      // Cek masa pengusulan SEBELUM membuka modal
      if (layanan.kode === "kp") {
        setLoading(true);
        try {
          const periodeAktif = await getPeriodeKPAktif();
          const hasilCek = [];
          for (const p of periodeAktif) {
            const cek = await cekBatasWaktuUsulan(p, user.unor_induk);
            hasilCek.push({ periode: p, ...cek });
          }

          const adaYangBuka = hasilCek.some((h) => h.ok);
          if (!adaYangBuka) {
            const detailHtml = hasilCek
              .map((h) => `<li class="mb-1"><strong>${h.periode}:</strong> ${h.pesan}</li>`)
              .join("");
            return Swal.fire({
              title: "Masa Pengusulan Belum Dibuka / Telah Ditutup",
              html: `<ul class="text-left text-xs text-slate-600 list-disc pl-4 space-y-1">${detailHtml}</ul>`,
              icon: "warning",
              confirmButtonText: "Mengerti",
              confirmButtonColor: "#132F5B"
            });
          }
        } finally {
          setLoading(false);
        }
      }

      activeLayanan = layanan;
      openUsulanModal(user, activeLayanan);
    });
  });
}

// 2. Modal Buat Usulan (Snapshot -> Form Spesifik)
async function openUsulanModal(user, layanan) {
  wrapGridLayanan.classList.add("hidden");
  iconToggleLayanan.classList.remove("rotate-180");

  document.getElementById("modal-usulan-title").textContent = layanan.nama;
  document.getElementById("step-snapshot").classList.remove("hidden");
  document.getElementById("form-usulan-spesifik").classList.add("hidden");

  document.getElementById("snapshot-content").innerHTML = buildSnapshotHTML(user, user.nip, user.nama, user.status_kepegawaian);
  await renderDynamicFields(document.getElementById("dynamic-fields-box"), layanan);
  document.getElementById("modal-usulan").classList.remove("hidden");
}

document.getElementById("btn-close-usulan").addEventListener("click", () => document.getElementById("modal-usulan").classList.add("hidden"));
document.getElementById("btn-edit-profil-dulu").addEventListener("click", () => {
  document.getElementById("modal-usulan").classList.add("hidden");
  initProfilView(window.CURRENT_USER, false);
});
document.getElementById("btn-lanjut-form").addEventListener("click", () => {
  document.getElementById("step-snapshot").classList.add("hidden");
  document.getElementById("form-usulan-spesifik").classList.remove("hidden");
});

// 3. Submit Usulan & Buat Folder GAS
document.getElementById("form-usulan-spesifik").addEventListener("submit", async (e) => {
  e.preventDefault();
  const user = window.CURRENT_USER;
  if (!user || !activeLayanan) return;

  const dataSpesifik = Object.fromEntries(new FormData(e.target).entries());
  if (dataSpesifik.nip_atasan && !/^\d{16,18}$/.test(dataSpesifik.nip_atasan)) {
    return Swal.fire("NIP/NIK Atasan Tidak Valid", "Jika diisi, wajib 16 sampai 18 digit angka tanpa spasi.", "warning");
  }

  if (activeLayanan.kode === "kp" && dataSpesifik.periode_kp) {
    const cek = await cekBatasWaktuUsulan(dataSpesifik.periode_kp, user.unor_induk);
    if (!cek.ok) {
      return Swal.fire("Di Luar Masa Pengusulan", cek.pesan, "warning");
    }
  }

  setLoading(true);
  try {
    let folderUrl = "";
    if (GAS_GDRIVE_URL && !GAS_GDRIVE_URL.includes("GANTI_DENGAN")) {
      const res = await fetch(GAS_GDRIVE_URL, {
        method: "POST",
        body: JSON.stringify({
          tahun: 2027,
          kode_layanan: activeLayanan.kode,
          nama_layanan: activeLayanan.nama,
          nip: user.nip,
          nama: user.nama,
          unor_induk: user.unor_induk
        })
      });
      const json = await res.json();
      if (json.status !== "success") throw new Error(json.message || "Gagal membuat folder GDrive.");
      folderUrl = json.folderUrl;
    }

    await addDoc(collection(db, "usulan"), {
      kode_layanan: activeLayanan.kode,
      nama_layanan: activeLayanan.nama,
      tahun: 2027,
      uid_pengusul: user.uid,
      nip: user.nip,
      nama: user.nama,
      unor_induk: user.unor_induk,
      snapshot_profil: {
        jenis_unit_kerja: user.jenis_unit_kerja,
        nama_unit_kerja: user.nama_unit_kerja || "",
        unor_induk: user.unor_induk,
        golongan: user.golongan,
        pangkat: user.pangkat || "",
        tmt_golongan: user.tmt_golongan,
        tempat_lahir: user.tempat_lahir,
        tanggal_lahir: user.tanggal_lahir,
        jenis_jabatan: user.jenis_jabatan,
        nama_jabatan: user.nama_jabatan,
        jenjang_jf: user.jenjang_jf || "",
        tmt_jabatan: user.tmt_jabatan,
        no_wa: user.no_wa
      },
      data_spesifik: dataSpesifik,
      folder_gdrive_url: folderUrl,
      sk_url: "",
      status_skpd: "Menunggu",
      status_bkpsdm: "Belum Diproses",
      catatan_pengelola: "",
      catatan_verifikator: "",
      tanggapan_pengusul: "",
      created_at: serverTimestamp(),
      updated_at: serverTimestamp()
    });

    document.getElementById("modal-usulan").classList.add("hidden");
    await loadUsulanSaya(user);
    renderMenuLayanan(user);

    Swal.fire({
      title: "Usulan Terkirim!",
      html: `Data usulan berhasil dikirim. <strong>Segera unggah berkas persyaratan</strong> ke folder Google Drive Anda.`,
      icon: "success",
      showCancelButton: Boolean(folderUrl),
      reverseButtons: true,
      cancelButtonText: "Nanti Saja",
      cancelButtonColor: "#64748b",
      confirmButtonText: folderUrl ? "Buka Folder Berkas Sekarang" : "OK",
      confirmButtonColor: "#4f46e5"
    }).then((r) => {
      if (r.isConfirmed && folderUrl) window.open(folderUrl, "_blank");
    });
  } catch (err) {
    console.error(err);
    Swal.fire("Gagal Mengirim", err.message, "error");
  } finally {
    setLoading(false);
  }
});

// 4. Muat Daftar Usulan Saya
async function loadUsulanSaya(user) {
  const listEl = document.getElementById("list-usulan-saya");
  const q = query(collection(db, "usulan"), where("nip", "==", user.nip));
  const snap = await getDocs(q);
  myUsulanList = snap.docs.map((d) => ({ id: d.id, ...d.data() }));

  if (myUsulanList.length === 0) {
    listEl.innerHTML = `<p class="text-sm text-slate-500 text-center py-6">Belum ada usulan yang dibuat.</p>`;
    return;
  }

  listEl.innerHTML = myUsulanList.map((u) => {
    const layanan = DEFAULT_LAYANAN.find((l) => l.kode === u.kode_layanan);
    const ikon = layanan?.ikon || "fa-file-lines";
    const infoAjuan = getInfoAjuan(u);

    return `
      <div class="p-4 rounded-xl border border-slate-200 bg-slate-50/50 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <!-- Sisi Kiri: Ikon Layanan (tinggi mengikuti teks atas-bawah) + Info Usulan -->
        <div class="flex items-stretch gap-3.5 min-w-0">
          <div class="w-14 sm:w-16 rounded-xl bg-indigo-50 border border-indigo-100 text-indigo-600 flex items-center justify-center shrink-0">
            <i class="fa-solid ${ikon} text-2xl"></i>
          </div>
          <div class="min-w-0 flex flex-col justify-center">
            <h4 class="text-sm font-bold text-slate-800 leading-snug">
              ${u.nama_layanan}${u.data_spesifik?.periode_kp ? ` <span class="text-slate-300 mx-1">•</span> <span class="text-xs font-medium text-slate-500">Periode ${u.data_spesifik.periode_kp}</span>` : ""}
            </h4>
            <div class="flex flex-wrap gap-1.5 mt-1.5 text-[11px] font-semibold">
              <span class="px-2 py-0.5 rounded-full ${getStatusBadgeClass(u.status_skpd)}">SKPD: ${u.status_skpd}</span>
              <span class="px-2 py-0.5 rounded-full ${getStatusBadgeClass(u.status_bkpsdm)}">BKPSDM: ${u.status_bkpsdm}</span>
            </div>
            ${infoAjuan ? `<p class="text-[11px] text-slate-400 mt-1.5"><i class="fa-regular fa-calendar-plus mr-1"></i>${infoAjuan}</p>` : ""}
          </div>
        </div>

        <!-- Sisi Kanan: Tombol Aksi -->
        <div class="flex flex-wrap gap-2 shrink-0">
          ${u.folder_gdrive_url ? `<a href="${u.folder_gdrive_url}" target="_blank" class="px-3 py-1.5 rounded-lg bg-amber-100 hover:bg-amber-200 text-amber-800 text-xs font-semibold"><i class="fa-brands fa-google-drive mr-1"></i>Folder Berkas</a>` : ""}
          ${u.status_bkpsdm === "Selesai – Terbit SK" && u.sk_url ? `<a href="${u.sk_url}" target="_blank" class="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold"><i class="fa-solid fa-download mr-1"></i>Unduh SK</a>` : ""}
          <button type="button" data-detail-id="${u.id}" class="px-3 py-1.5 rounded-lg bg-white border border-slate-300 hover:bg-slate-100 text-slate-700 text-xs font-semibold">Detail / Tanggapan</button>
        </div>
      </div>
    `;
  }).join("");

  listEl.querySelectorAll("[data-detail-id]").forEach((btn) => {
    btn.addEventListener("click", () => openDetailModal(btn.dataset.detailId));
  });
}

// 5. Modal Detail Lengkap (Catatan Terpisah, Tanggapan, Snapshot, & Edit)
function openDetailModal(id) {
  const u = myUsulanList.find((x) => x.id === id);
  if (!u) return;
  activeDetailUsulan = u;

  const editable = canEditUsulan(u);
  const layanan = DEFAULT_LAYANAN.find((l) => l.kode === u.kode_layanan);

  document.getElementById("det-title").innerHTML =
    `<span class="text-white font-bold">${u.nama_layanan}</span>${u.data_spesifik?.periode_kp ? ` <span class="text-white/30 mx-1">•</span> <span class="text-sm font-medium text-amber-300">Periode ${u.data_spesifik.periode_kp}</span>` : ""}`;
  const infoAjuan = getInfoAjuan(u);
  document.getElementById("det-status-badges").innerHTML = `
    <span class="px-2.5 py-0.5 rounded-full ${getStatusBadgeClass(u.status_skpd)}">SKPD: ${u.status_skpd}</span>
    <span class="px-2.5 py-0.5 rounded-full ${getStatusBadgeClass(u.status_bkpsdm)}">BKPSDM: ${u.status_bkpsdm}</span>
    ${infoAjuan ? `<p class="w-full text-[11px] text-slate-300 font-normal mt-1"><i class="fa-regular fa-calendar-plus mr-1"></i>${infoAjuan}</p>` : ""}
  `;

  // Catatan Pengelola (Atas) & Verifikator (Bawah)
  document.getElementById("det-catatan-pengelola").textContent = u.catatan_pengelola || "Belum ada catatan.";
  document.getElementById("det-catatan-pengelola-time").textContent = u.catatan_pengelola ? formatWaktuID(u.catatan_pengelola_at) : "";
  document.getElementById("det-catatan-verifikator").textContent = u.catatan_verifikator || "Belum ada catatan.";
  document.getElementById("det-catatan-verifikator-time").textContent = u.catatan_verifikator ? formatWaktuID(u.catatan_verifikator_at) : "";
  document.getElementById("det-tanggapan").value = u.tanggapan_pengusul || "";

  // Snapshot Profil
  document.getElementById("det-snapshot-box").innerHTML = buildSnapshotHTML(
    u.snapshot_profil || {}, u.nip, u.nama, window.CURRENT_USER?.status_kepegawaian
  );

  // Data Spesifik (Mode Baca)
  const dataSpec = u.data_spesifik || {};
  const viewBox = document.getElementById("det-data-view");
  if (layanan && layanan.fields.length > 0) {
    viewBox.innerHTML = layanan.fields.map((f) => `
      <div>
        <p class="text-[11px] text-slate-400 font-medium">${f.label}</p>
        <p class="font-semibold text-slate-800 mt-0.5">${dataSpec[f.id] || "-"}</p>
      </div>
    `).join("");
  } else {
    viewBox.innerHTML = `<p class="text-slate-400 col-span-full">Tidak ada data spesifik.</p>`;
  }

  // Kontrol Tombol Edit (Aktif hanya jika belum ACC BKPSDM)
  document.getElementById("det-aksi-profil").classList.toggle("hidden", !editable);
  document.getElementById("btn-det-edit-data").classList.toggle("hidden", !editable || !layanan?.fields?.length);
  document.getElementById("det-lock-info").classList.toggle("hidden", editable);

  // Reset mode edit data usulan
  document.getElementById("det-data-view").classList.remove("hidden");
  document.getElementById("det-data-edit-form").classList.add("hidden");

  document.getElementById("modal-detail-usulan").classList.remove("hidden");
}

document.getElementById("btn-close-detail").addEventListener("click", () => {
  document.getElementById("modal-detail-usulan").classList.add("hidden");
});

// Simpan Tanggapan
document.getElementById("btn-simpan-tanggapan").addEventListener("click", async () => {
  if (!activeDetailUsulan) return;
  const tanggapan = document.getElementById("det-tanggapan").value.trim();
  setLoading(true);
  try {
    await updateDoc(doc(db, "usulan", activeDetailUsulan.id), {
      tanggapan_pengusul: tanggapan,
      tanggapan_pengusul_at: serverTimestamp(), // <-- TAMBAHKAN DI SINI
      updated_at: serverTimestamp()
    });
    await loadUsulanSaya(window.CURRENT_USER);
    activeDetailUsulan = myUsulanList.find((x) => x.id === activeDetailUsulan.id);
    Swal.fire("Tersimpan", "Tanggapan Anda berhasil disimpan.", "success");
  } finally {
    setLoading(false);
  }
});

// Edit Profil dari Modal Detail
document.getElementById("btn-det-edit-profil").addEventListener("click", () => {
  document.getElementById("modal-detail-usulan").classList.add("hidden");
  initProfilView(window.CURRENT_USER, false);
});

// Sinkronkan Snapshot Usulan dari Profil Terbaru
document.getElementById("btn-det-sync-profil").addEventListener("click", async () => {
  if (!activeDetailUsulan || !window.CURRENT_USER) return;
  const u = window.CURRENT_USER;
  const res = await Swal.fire({
    title: "Sinkronkan Profil Terbaru?",
    text: "Data snapshot pada usulan ini akan diperbarui mengikuti data Profil Anda saat ini.",
    icon: "question",
    showCancelButton: true,
    reverseButtons: true,
    cancelButtonText: "Batal",
    cancelButtonColor: "#64748b",
    confirmButtonText: "Ya, Sinkronkan",
    confirmButtonColor: "#2563eb"
  });
  if (!res.isConfirmed) return;

  setLoading(true);
  try {
    await updateDoc(doc(db, "usulan", activeDetailUsulan.id), {
      nama: u.nama,
      unor_induk: u.unor_induk,
      snapshot_profil: {
        jenis_unit_kerja: u.jenis_unit_kerja,
        nama_unit_kerja: u.nama_unit_kerja || "",
        unor_induk: u.unor_induk,
        golongan: u.golongan,
        pangkat: u.pangkat || "",
        tmt_golongan: u.tmt_golongan,
        tempat_lahir: u.tempat_lahir,
        tanggal_lahir: u.tanggal_lahir,
        jenis_jabatan: u.jenis_jabatan,
        nama_jabatan: u.nama_jabatan,
        jenjang_jf: u.jenjang_jf || "",
        tmt_jabatan: u.tmt_jabatan,
        no_wa: u.no_wa
      },
      updated_at: serverTimestamp()
    });
    await loadUsulanSaya(u);
    openDetailModal(activeDetailUsulan.id);
    Swal.fire("Berhasil", "Snapshot profil pada usulan telah diperbarui.", "success");
  } finally {
    setLoading(false);
  }
});

// Buka Form Edit Data Usulan
document.getElementById("btn-det-edit-data").addEventListener("click", async () => {
  if (!activeDetailUsulan) return;
  const layanan = DEFAULT_LAYANAN.find((l) => l.kode === activeDetailUsulan.kode_layanan);
  if (!layanan) return;

  await renderDynamicFields(document.getElementById("det-edit-fields-box"), layanan, activeDetailUsulan.data_spesifik || {});
  document.getElementById("det-data-view").classList.add("hidden");
  document.getElementById("det-data-edit-form").classList.remove("hidden");
});

document.getElementById("btn-batal-edit-data").addEventListener("click", () => {
  document.getElementById("det-data-edit-form").classList.add("hidden");
  document.getElementById("det-data-view").classList.remove("hidden");
});

// Simpan Perubahan Data Spesifik Usulan
document.getElementById("det-data-edit-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  if (!activeDetailUsulan) return;

  const dataSpesifik = Object.fromEntries(new FormData(e.target).entries());
  if (dataSpesifik.nip_atasan && !/^\d{16,18}$/.test(dataSpesifik.nip_atasan)) {
    return Swal.fire("NIP/NIK Atasan Tidak Valid", "Jika diisi, wajib 16 sampai 18 digit angka tanpa spasi.", "warning");
  }

  setLoading(true);
  try {
    await updateDoc(doc(db, "usulan", activeDetailUsulan.id), {
      data_spesifik: dataSpesifik,
      updated_at: serverTimestamp()
    });
    await loadUsulanSaya(window.CURRENT_USER);
    openDetailModal(activeDetailUsulan.id);
    Swal.fire("Tersimpan", "Data usulan berhasil diperbarui.", "success");
  } finally {
    setLoading(false);
  }
});

// Toggle Akordion Buat Usulan Baru
const btnToggleLayanan = document.getElementById("btn-toggle-layanan");
const wrapGridLayanan = document.getElementById("wrap-grid-layanan");
const iconToggleLayanan = document.getElementById("icon-toggle-layanan");

btnToggleLayanan.addEventListener("click", () => {
  const isHidden = wrapGridLayanan.classList.toggle("hidden");
  iconToggleLayanan.classList.toggle("rotate-180", !isHidden);
});