import { isSupabaseConfigured, supabase } from '../../lib/supabaseClient';
import { WORKS_DATA } from '../../constants';
import { Work } from '../../types';

export const OUR_WORKS_CACHE_KEY = 'phdy_works_cache';

export interface WorkRecord extends Work {
  supabaseId?: string;
  project_code?: string;
  work_date?: string | null;
  status?: 'planned' | 'ongoing' | 'completed';
  is_published?: boolean;
  youtubeLink?: string;
  created_at?: string;
  updated_at?: string;
}

export interface CreateWorkInput {
  title: string;
  date: string;
  description: string;
  youtubeLink?: string;
  photos: string[];
  documents: Array<{ name: string; url: string }>;
}

const isSafeHttpUrl = (raw?: string): boolean => {
  const s = String(raw || '').trim();
  if (!s) return false;
  try {
    const parsed = new URL(s);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
};

const safeParseArray = (val: unknown): any[] => {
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

const extractYouTubeIdOrUrl = (raw?: string): string => {
  const trimmed = String(raw || '').trim();
  if (!trimmed) return '';
  if (/^[A-Za-z0-9_-]{6,20}$/.test(trimmed)) return trimmed;
  if (isSafeHttpUrl(trimmed)) {
    try {
      const u = new URL(trimmed);
      if (u.hostname.includes('youtu.be')) {
        const id = u.pathname.replace(/^\/+/, '').split('/')[0];
        return id || trimmed;
      }
      if (u.hostname.includes('youtube.com')) {
        const v = u.searchParams.get('v');
        if (v) return v;
        const embedMatch = u.pathname.match(/\/embed\/([^/?]+)/);
        if (embedMatch?.[1]) return embedMatch[1];
      }
    } catch {
      return trimmed;
    }
    return trimmed;
  }
  return '';
};

const formatISOToDisplayDate = (iso?: string | null): string => {
  const s = String(iso || '').trim();
  if (!s) return '';
  const m = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!m) return s;
  return `${m[3]}/${m[2]}/${m[1]}`;
};

export const parseWorkDateForDb = (
  raw?: string | null
): { work_date: string | null; display_date: string } => {
  const s = String(raw || '').trim();
  if (!s) return { work_date: null, display_date: '' };

  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) {
    const [y, m, d] = s.split('-');
    return { work_date: s, display_date: `${d}/${m}/${y}` };
  }

  const parts = s.split('/');
  if (parts.length === 3) {
    const [dd, mm, yyyy] = parts.map((p) => p.trim());
    if (/^\d{1,2}$/.test(dd) && /^\d{1,2}$/.test(mm) && /^\d{4}$/.test(yyyy)) {
      const iso = `${yyyy}-${mm.padStart(2, '0')}-${dd.padStart(2, '0')}`;
      return { work_date: iso, display_date: s };
    }
  }

  return { work_date: null, display_date: s };
};

export const formatProjectCode = (legacyWorkId: number): string => {
  if (legacyWorkId > 0 && legacyWorkId < 100000) {
    return `PRJ-${String(legacyWorkId).padStart(3, '0')}`;
  }
  return `PRJ-${legacyWorkId}`;
};

export const isMissingOurWorksTableError = (error: any): boolean => {
  const code = String(error?.code || '').toUpperCase();
  const msg = String(error?.message || '').toLowerCase();
  return (
    code === '42P01' ||
    code === 'PGRST205' ||
    msg.includes('our_works') && (msg.includes('does not exist') || msg.includes('schema cache') || msg.includes('could not find'))
  );
};

const toWorkRecord = (row: any, fallbackIndex = 0): WorkRecord => {
  const photos = safeParseArray(row?.photos)
    .map((p) => String(p || '').trim())
    .filter((p) => isSafeHttpUrl(p));

  const rawVideos =
    row?.videos !== undefined
      ? safeParseArray(row.videos)
      : row?.youtubeLink || row?.youtube_link
      ? [row.youtubeLink || row.youtube_link]
      : [];

  const videos = rawVideos
    .map((v) => extractYouTubeIdOrUrl(String(v || '')))
    .filter(Boolean);

  const documents = safeParseArray(row?.documents)
    .filter((d) => d && isSafeHttpUrl(d.url))
    .map((d) => ({
      name: String(d.name || 'Document').trim(),
      url: String(d.url).trim(),
    }));

  const legacyId = Number(row?.legacy_work_id ?? row?.id);
  const resolvedId = Number.isFinite(legacyId) && legacyId > 0 ? legacyId : fallbackIndex + 1;
  const displayDate =
    String(row?.display_date || row?.date || '').trim() ||
    formatISOToDisplayDate(row?.work_date);

  return {
    id: resolvedId,
    supabaseId: typeof row?.id === 'string' && row.id.includes('-') ? row.id : row?.supabaseId,
    project_code: row?.project_code || formatProjectCode(resolvedId),
    title: String(row?.title || '').trim(),
    description: String(row?.description || '').trim(),
    date: displayDate,
    work_date: row?.work_date || parseWorkDateForDb(displayDate).work_date,
    photos,
    videos,
    documents,
    status: row?.status === 'planned' || row?.status === 'ongoing' ? row.status : 'completed',
    is_published: typeof row?.is_published === 'boolean' ? row.is_published : true,
    youtubeLink: videos[0] || '',
    created_at: row?.created_at,
    updated_at: row?.updated_at,
  };
};

export const readWorksCache = (): WorkRecord[] => {
  if (typeof window === 'undefined') return WORKS_DATA.map((w, i) => toWorkRecord(w, i));
  try {
    const cached = sessionStorage.getItem(OUR_WORKS_CACHE_KEY);
    if (cached) {
      const parsed = JSON.parse(cached);
      if (Array.isArray(parsed) && parsed.length > 0) {
        return parsed.map((w, i) => toWorkRecord(w, i));
      }
    }
  } catch {
    // Ignore malformed cache
  }
  return WORKS_DATA.map((w, i) => toWorkRecord(w, i));
};

export const writeWorksCache = (works: WorkRecord[]): void => {
  if (typeof window === 'undefined') return;
  try {
    sessionStorage.setItem(OUR_WORKS_CACHE_KEY, JSON.stringify(works));
  } catch {
    // Ignore storage quota errors
  }
};

export const mergeLocalWorks = (extraWorks: Array<Partial<Work> & { youtubeLink?: string }> = []): WorkRecord[] => {
  const byKey = new Map<string, WorkRecord>();

  const add = (item: Partial<Work> & { youtubeLink?: string }, idx: number) => {
    const rec = toWorkRecord(item, idx);
    if (!rec.title) return;
    const key = String(rec.id || rec.title.toLowerCase());
    if (!byKey.has(key)) {
      byKey.set(key, rec);
    }
  };

  WORKS_DATA.forEach((w, idx) => add(w, idx));
  extraWorks.forEach((w, idx) => add(w, WORKS_DATA.length + idx));
  return Array.from(byKey.values());
};

export const ourWorksService = {
  async getWorks(): Promise<{
    works: WorkRecord[];
    source: 'supabase' | 'fallback';
    tableMissing?: boolean;
    error?: string;
  }> {
    if (!isSupabaseConfigured()) {
      return { works: readWorksCache(), source: 'fallback', error: 'Supabase is not configured.' };
    }

    try {
      const { data, error } = await supabase
        .from('our_works')
        .select('*')
        .order('work_date', { ascending: false, nullsFirst: false })
        .order('legacy_work_id', { ascending: false, nullsFirst: false });

      if (error) {
        if (isMissingOurWorksTableError(error)) {
          return {
            works: readWorksCache(),
            source: 'fallback',
            tableMissing: true,
            error: 'Table public.our_works not found in Supabase. Run scripts/phdy_our_works_schema.sql in Supabase SQL Editor.',
          };
        }
        return {
          works: readWorksCache(),
          source: 'fallback',
          error: error.message || 'Unable to load Our Works from Supabase.',
        };
      }

      if (Array.isArray(data) && data.length > 0) {
        const mapped = data.map((row, idx) => toWorkRecord(row, idx));
        writeWorksCache(mapped);
        return { works: mapped, source: 'supabase' };
      }

      return { works: readWorksCache(), source: 'supabase' };
    } catch (err: any) {
      return {
        works: readWorksCache(),
        source: 'fallback',
        error: err?.message || 'Unable to load Our Works from Supabase.',
      };
    }
  },

  async createWork(input: CreateWorkInput): Promise<{
    work: WorkRecord | null;
    savedToSupabase: boolean;
    tableMissing?: boolean;
    error?: string;
  }> {
    const cleanTitle = input.title.trim();
    const cleanDesc = input.description.trim();
    if (!cleanTitle) {
      return { work: null, savedToSupabase: false, error: 'Work title is required.' };
    }

    const legacyWorkId = Date.now();
    const { work_date, display_date } = parseWorkDateForDb(input.date);
    const cleanVideo = extractYouTubeIdOrUrl(input.youtubeLink);
    const photos = (input.photos || []).map((u) => String(u || '').trim()).filter((u) => isSafeHttpUrl(u));
    const videos = cleanVideo ? [cleanVideo] : [];
    const documents = (input.documents || [])
      .filter((d) => d && isSafeHttpUrl(d.url))
      .map((d) => ({ name: String(d.name || 'Document').trim(), url: String(d.url).trim() }));

    const localRecord = toWorkRecord({
      id: legacyWorkId,
      project_code: formatProjectCode(legacyWorkId),
      title: cleanTitle,
      description: cleanDesc,
      work_date,
      display_date,
      photos,
      videos,
      documents,
      status: 'completed',
      is_published: true,
    });

    if (!isSupabaseConfigured()) {
      const updated = [localRecord, ...readWorksCache()];
      writeWorksCache(updated);
      return {
        work: localRecord,
        savedToSupabase: false,
        error: 'Supabase is not configured. Saved in this session only.',
      };
    }

    try {
      const { data: sessionData } = await supabase.auth.getSession();
      const userId = sessionData?.session?.user?.id || null;

      const payload = {
        legacy_work_id: legacyWorkId,
        project_code: formatProjectCode(legacyWorkId),
        title: cleanTitle,
        description: cleanDesc,
        work_date,
        display_date,
        photos,
        videos,
        documents,
        status: 'completed',
        is_published: true,
        ...(userId ? { created_by: userId } : {}),
      };

      const { data, error } = await supabase
        .from('our_works')
        .insert([payload])
        .select('*')
        .single();

      if (error) {
        const tableMissing = isMissingOurWorksTableError(error);
        return {
          work: null,
          savedToSupabase: false,
          tableMissing,
          error: tableMissing
            ? 'Supabase table public.our_works does not exist yet. Run scripts/phdy_our_works_schema.sql in Supabase SQL Editor first.'
            : error.message || 'Failed to save work record to Supabase.',
        };
      }

      const saved = toWorkRecord(data);
      const existing = readWorksCache().filter((w) => w.id !== saved.id);
      writeWorksCache([saved, ...existing]);
      return { work: saved, savedToSupabase: true };
    } catch (err: any) {
      return {
        work: null,
        savedToSupabase: false,
        error: err?.message || 'Failed to save work record to Supabase.',
      };
    }
  },

  async deleteWork(target: Partial<WorkRecord> | string): Promise<{
    success: boolean;
    deletedFromSupabase: boolean;
    error?: string;
  }> {
    const title = typeof target === 'string' ? target : target.title;
    const supabaseId = typeof target === 'string' ? undefined : target.supabaseId;
    const legacyId = typeof target === 'string' ? undefined : target.id;

    if (!isSupabaseConfigured()) {
      const filtered = readWorksCache().filter((w) =>
        legacyId ? w.id !== legacyId : w.title !== title
      );
      writeWorksCache(filtered);
      return { success: true, deletedFromSupabase: false };
    }

    try {
      let query = supabase.from('our_works').delete();
      if (supabaseId) {
        query = query.eq('id', supabaseId);
      } else if (legacyId) {
        query = query.eq('legacy_work_id', legacyId);
      } else if (title) {
        query = query.eq('title', title);
      } else {
        return { success: false, deletedFromSupabase: false, error: 'Missing work identifier.' };
      }

      const { error } = await query;
      if (error) {
        return {
          success: false,
          deletedFromSupabase: false,
          error: isMissingOurWorksTableError(error)
            ? 'Table public.our_works not found in Supabase. Run scripts/phdy_our_works_schema.sql first.'
            : error.message || 'Failed to delete work record from Supabase.',
        };
      }

      const filtered = readWorksCache().filter((w) =>
        supabaseId
          ? w.supabaseId !== supabaseId
          : legacyId
          ? w.id !== legacyId
          : w.title !== title
      );
      writeWorksCache(filtered);
      return { success: true, deletedFromSupabase: true };
    } catch (err: any) {
      return {
        success: false,
        deletedFromSupabase: false,
        error: err?.message || 'Failed to delete work record from Supabase.',
      };
    }
  },

  async syncWorksToSupabase(
    rawWorks?: Array<Partial<Work> & { youtubeLink?: string }>
  ): Promise<{
    syncedCount: number;
    tableMissing?: boolean;
    error?: string;
  }> {
    if (!isSupabaseConfigured()) {
      return { syncedCount: 0, error: 'Supabase is not configured.' };
    }

    const worksToSync = mergeLocalWorks(rawWorks && rawWorks.length > 0 ? rawWorks : readWorksCache());
    if (worksToSync.length === 0) {
      return { syncedCount: 0 };
    }

    try {
      const { data: sessionData } = await supabase.auth.getSession();
      const userId = sessionData?.session?.user?.id || null;

      const payload = worksToSync.map((w) => {
        const { work_date, display_date } = parseWorkDateForDb(w.date || w.work_date);
        return {
          legacy_work_id: w.id,
          project_code: w.project_code || formatProjectCode(w.id),
          title: w.title,
          description: w.description || '',
          work_date,
          display_date,
          photos: w.photos || [],
          videos: w.videos || [],
          documents: w.documents || [],
          status: w.status || 'completed',
          is_published: typeof w.is_published === 'boolean' ? w.is_published : true,
          ...(userId ? { created_by: userId } : {}),
        };
      });

      const { data, error } = await supabase
        .from('our_works')
        .upsert(payload, { onConflict: 'legacy_work_id' })
        .select('*');

      if (error) {
        const tableMissing = isMissingOurWorksTableError(error);
        return {
          syncedCount: 0,
          tableMissing,
          error: tableMissing
            ? 'Supabase table public.our_works does not exist yet. Run scripts/phdy_our_works_schema.sql in Supabase SQL Editor first.'
            : error.message || 'Failed to sync Our Works to Supabase.',
        };
      }

      if (Array.isArray(data) && data.length > 0) {
        const mapped = data.map((row, idx) => toWorkRecord(row, idx));
        writeWorksCache(mapped);
      }

      return { syncedCount: Array.isArray(data) ? data.length : payload.length };
    } catch (err: any) {
      return {
        syncedCount: 0,
        error: err?.message || 'Failed to sync Our Works to Supabase.',
      };
    }
  },
};
