export const GAS_GDRIVE_URL = "https://script.google.com/macros/s/AKfycbx1gRtwQY5tUIRAgD9N-BpKeueYwM0QVd9C1yoYC7_VeybpoUAri_NfsSvnrTq6rGdg/exec";

export const DEFAULT_LAYANAN = [
  {
    kode: "kp",
    nama: "Usul Kenaikan Pangkat",
    ikon: "fa-angles-up",
    aktif: true,
    status_dev: "ready", // Siap pakai
    allowed_status: ["PNS"],
    allowed_jabatan: ["Pelaksana", "Struktural", "Fungsional"],
    fields: [
      { id: "periode_kp", label: "Periode Kenaikan Pangkat", type: "periode_kp", required: true },
      {
        id: "jenis_kp",
        label: "Jenis Kenaikan Pangkat",
        type: "select",
        options: [
          "Reguler – Pelaksana",
          "Pilihan – Struktural",
          "Pilihan – Fungsional",
          "Pilihan – Penyesuaian Ijazah",
          "Pilihan – Kenaikan Pangkat Luar Biasa"
        ],
        required: true
      },
      { id: "golongan_tujuan", label: "Golongan Tujuan", type: "golongan_tujuan", required: true },
      { id: "pangkat_tujuan", label: "Pangkat Tujuan (Otomatis)", type: "readonly", required: true },
      { id: "nama_atasan", label: "Nama Atasan Langsung Saat Ini", type: "text", placeholder: "Masukkan nama lengkap beserta gelar", required: true },
      { id: "nip_atasan", label: "NIP / NIK Atasan Langsung (Opsional)", type: "nip_atasan", placeholder: "16–18 digit angka tanpa spasi", required: false }
    ]
  },
  {
    kode: "jenjang_jf",
    nama: "Usul Kenaikan Jenjang JF",
    ikon: "fa-stairs",
    aktif: true,
    status_dev: "dev",
    allowed_status: ["PNS"],
    allowed_jabatan: ["Fungsional"],
    fields: []
  },
  {
    kode: "angkat_jf",
    nama: "Usul Pengangkatan JF",
    ikon: "fa-user-plus",
    aktif: true,
    status_dev: "dev",
    allowed_status: ["PNS"],
    allowed_jabatan: ["Pelaksana", "Struktural", "Fungsional"],
    fields: []
  },
  {
    kode: "henti_jf",
    nama: "Usul Pemberhentian JF",
    ikon: "fa-user-minus",
    aktif: true,
    status_dev: "dev",
    allowed_status: ["PNS"],
    allowed_jabatan: ["Fungsional"],
    fields: []
  },
  {
    kode: "angkat_kembali_jf",
    nama: "Usul Pengangkatan Kembali JF",
    ikon: "fa-rotate-left",
    aktif: true,
    status_dev: "dev",
    allowed_status: ["PNS"],
    allowed_jabatan: ["Pelaksana", "Struktural", "Fungsional"],
    fields: []
  },
  {
    kode: "mutasi_unor",
    nama: "Usul Mutasi Unit Organisasi",
    ikon: "fa-right-left",
    aktif: true,
    status_dev: "dev",
    allowed_status: ["PNS"],
    allowed_jabatan: ["Pelaksana", "Struktural", "Fungsional"],
    fields: []
  },
  {
    kode: "kelas_pelaksana",
    nama: "Usul Kenaikan Kelas Pelaksana",
    ikon: "fa-arrow-up-right-dots",
    aktif: true,
    status_dev: "dev",
    allowed_status: ["PNS"],
    allowed_jabatan: ["Pelaksana"],
    fields: []
  },
  {
    kode: "pmk",
    nama: "Usul Peninjauan Masa Kerja",
    ikon: "fa-clock-rotate-left",
    aktif: true,
    status_dev: "dev",
    allowed_status: ["PNS"],
    allowed_jabatan: ["Pelaksana", "Struktural", "Fungsional"],
    fields: []
  }
];