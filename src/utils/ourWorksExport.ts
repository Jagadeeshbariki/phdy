import * as XLSX from 'xlsx';
import { Work } from '../../types';

export interface NormalizedWorkRow {
  id: number;
  project_code?: string;
  title: string;
  description: string;
  display_date: string;
  work_date: string;
  photos: string[];
  videos: string[];
  documents: Array<{ name: string; url: string }>;
  status: string;
  is_published: boolean;
}

export interface SupabaseWorkExportRow {
  legacy_work_id: number;
  project_code: string;
  title: string;
  description: string;
  work_date: string;
  display_date: string;
  photos: string;
  videos: string;
  documents: string;
  status: string;
  is_published: boolean;
}

const parseWorkDateToISO = (raw?: string): string => {
  const s = String(raw || '').trim();
  if (!s) return '';
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
  const parts = s.split('/');
  if (parts.length === 3) {
    const [dd, mm, yyyy] = parts;
    if (/^\d{1,2}$/.test(dd) && /^\d{1,2}$/.test(mm) && /^\d{4}$/.test(yyyy)) {
      return `${yyyy}-${mm.padStart(2, '0')}-${dd.padStart(2, '0')}`;
    }
  }
  return '';
};

const safeParseArray = (val: any): any[] => {
  if (Array.isArray(val)) return val;
  if (typeof val === 'string' && val.trim() !== '') {
    try {
      const parsed = JSON.parse(val);
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [val.trim()];
    }
  }
  return [];
};

const csvEscape = (val: string | number | boolean): string => {
  const s = String(val ?? '');
  const safe = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
  return `"${safe.replace(/"/g, '""')}"`;
};

const buildProjectCode = (id: number, existing?: string): string => {
  if (existing && existing.trim()) return existing.trim();
  if (id > 0 && id < 100000) return `PRJ-${String(id).padStart(3, '0')}`;
  return `PRJ-${id}`;
};

export function normalizeWorksList(
  rawWorks: Array<
    Partial<Work> & {
      youtubeLink?: string;
      project_code?: string;
      work_date?: string | null;
      status?: string;
      is_published?: boolean;
    }
  >
): NormalizedWorkRow[] {
  return (rawWorks || []).map((w, idx) => {
    const photos = safeParseArray(w.photos)
      .map((p) => String(p || '').trim())
      .filter(Boolean);
    const rawVideos =
      w.videos !== undefined
        ? safeParseArray(w.videos)
        : w.youtubeLink
        ? [w.youtubeLink]
        : [];
    const videos = rawVideos.map((v) => String(v || '').trim()).filter(Boolean);
    const documents = safeParseArray(w.documents)
      .filter((d) => d && d.url)
      .map((d) => ({
        name: String(d.name || 'Document').trim(),
        url: String(d.url).trim(),
      }));
    const displayDate = String(w.date || '').trim();
    const id = Number(w.id) || idx + 1;
    const isoDate = w.work_date ? String(w.work_date).slice(0, 10) : parseWorkDateToISO(displayDate);
    return {
      id,
      project_code: buildProjectCode(id, w.project_code),
      title: String(w.title || '').trim(),
      description: String(w.description || '').trim(),
      display_date: displayDate,
      work_date: isoDate,
      photos,
      videos,
      documents,
      status: w.status || 'completed',
      is_published: typeof w.is_published === 'boolean' ? w.is_published : true,
    };
  });
}

export function toSupabaseWorkExportRows(
  rows: NormalizedWorkRow[]
): SupabaseWorkExportRow[] {
  return rows.map((w) => ({
    legacy_work_id: w.id,
    project_code: buildProjectCode(w.id, w.project_code),
    title: w.title,
    description: w.description,
    work_date: w.work_date,
    display_date: w.display_date,
    photos: JSON.stringify(w.photos),
    videos: JSON.stringify(w.videos),
    documents: JSON.stringify(w.documents),
    status: w.status,
    is_published: w.is_published,
  }));
}

export function downloadWorksSupabaseCSV(
  rows: SupabaseWorkExportRow[],
  filename = 'phdy_our_works_supabase.csv'
): void {
  const headers: Array<keyof SupabaseWorkExportRow> = [
    'legacy_work_id',
    'project_code',
    'title',
    'description',
    'work_date',
    'display_date',
    'photos',
    'videos',
    'documents',
    'status',
    'is_published',
  ];
  const lines = [
    headers.join(','),
    ...rows.map((row) => headers.map((h) => csvEscape(row[h])).join(',')),
  ];
  const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}

export function downloadWorksSupabaseExcel(
  rows: SupabaseWorkExportRow[],
  filename = 'phdy_our_works_supabase.xlsx'
): void {
  const worksheet = XLSX.utils.json_to_sheet(rows);
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, worksheet, 'our_works');
  XLSX.writeFile(workbook, filename);
}
