export const REF_JENIS_UNIT_KERJA = [
  "Sekolah/Satuan Pendidikan",
  "UPT/UPTD",
  "Seksi/Subbagian",
  "Bidang/Bagian/Sekretariat",
  "Unor Induk"
];

export const REF_GOLONGAN_PNS = [
  { gol: "I/a", pangkat: "Juru Muda" },
  { gol: "I/b", pangkat: "Juru Muda Tk. I" },
  { gol: "I/c", pangkat: "Juru" },
  { gol: "I/d", pangkat: "Juru Tk. I" },
  { gol: "II/a", pangkat: "Pengatur Muda" },
  { gol: "II/b", pangkat: "Pengatur Muda Tk. I" },
  { gol: "II/c", pangkat: "Pengatur" },
  { gol: "II/d", pangkat: "Pengatur Tk. I" },
  { gol: "III/a", pangkat: "Penata Muda" },
  { gol: "III/b", pangkat: "Penata Muda Tk. I" },
  { gol: "III/c", pangkat: "Penata" },
  { gol: "III/d", pangkat: "Penata Tk. I" },
  { gol: "IV/a", pangkat: "Pembina" },
  { gol: "IV/b", pangkat: "Pembina Tk. I" },
  { gol: "IV/c", pangkat: "Pembina Utama Muda" },
  { gol: "IV/d", pangkat: "Pembina Utama Madya" },
  { gol: "IV/e", pangkat: "Pembina Utama" }
];

export const REF_GOLONGAN_PPPK = ["III", "V", "VI", "VII", "VIII", "IX"];

export const REF_JENJANG_JF = [
  "Calon", "Pemula", "Pelaksana", "Mahir", "Penyelia",
  "Ahli Pertama", "Ahli Muda", "Ahli Madya", "Ahli Utama"
];

export const REF_JENIS_JABATAN = ["Pelaksana", "Struktural", "Fungsional"];

// Helper Warna Badge Status Seragam (Pengusul, Pengelola, Verifikator, Pemantau)
export function getStatusBadgeClass(status = "") {
  if (status === "Selesai – Terbit SK") return "bg-emerald-100 text-emerald-800 border border-emerald-200";
  if (status.startsWith("Pertek BKN Terbit")) return "bg-violet-100 text-violet-800 border border-violet-200";
  if (status === "ACC – Diinput ke SIASN" || status === "ACC – Dikirim ke BKN") return "bg-indigo-100 text-indigo-800 border border-indigo-200";
  if (status.startsWith("ACC")) return "bg-cyan-100 text-cyan-800 border border-cyan-200";
  if (status.startsWith("BTS")) return "bg-amber-100 text-amber-800 border border-amber-200";
  if (status.startsWith("TMS")) return "bg-rose-100 text-rose-800 border border-rose-200";
  if (status.startsWith("Proses")) return "bg-blue-100 text-blue-800 border border-blue-200";
  return "bg-slate-100 text-slate-700 border border-slate-200";
}
