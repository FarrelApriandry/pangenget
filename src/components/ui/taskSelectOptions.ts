import type { CustomSelectOption } from "./CustomSelect";

export const PRIORITY_OPTIONS: CustomSelectOption[] = [
  { value: "urgent", label: "🔴 Urgent (!urgent)" },
  { value: "high", label: "🟠 Tinggi (!tinggi)" },
  { value: "medium", label: "🔵 Sedang (!sedang)" },
  { value: "low", label: "⚪ Rendah (!rendah)" },
];

export const COMPACT_PRIORITY_OPTIONS: CustomSelectOption[] = [
  { value: "urgent", label: "🔴 Urgent" },
  { value: "high", label: "🟠 Tinggi" },
  { value: "medium", label: "🔵 Sedang" },
  { value: "low", label: "⚪ Rendah" },
];

export const REPEAT_OPTIONS: CustomSelectOption[] = [
  { value: "none", label: "Tidak Berulang" },
  { value: "daily", label: "🔁 Setiap Hari (Harian)" },
  { value: "weekdays", label: "💼 Hari Kerja (Senin–Jumat)" },
  { value: "weekly", label: "📅 Setiap Minggu (Mingguan)" },
  { value: "monthly", label: "🗓️ Setiap Bulan (Bulanan)" },
];
