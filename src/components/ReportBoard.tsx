import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  BarChart3,
  Check,
  FileCheck2,
  Search,
  Sun,
  WifiOff,
  X,
} from 'lucide-react';
import { api, isAbortError } from '../lib/api';
import { formatModuleDate } from '../lib/date';
import {
  nextSortState,
  sortByStudentField,
  type SortDirection,
  type StudentSortField,
} from '../lib/sort';
import type { ReportBoardData, StudentItem } from '../types';
import { SortableHeaderButton, StudentSortControl } from './StudentSortControl';

type FilterMode = 'all' | 'incomplete' | 'complete';

interface StudentQueue {
  running: boolean;
  pendingTarget: boolean | null;
}

interface ReportBoardProps {
  reportId: string;
  onBackToClass: (classId: string) => void;
  onOpenRecap: (reportId: string) => void;
}

function vibrateLight() {
  try {
    if (typeof navigator !== 'undefined' && 'vibrate' in navigator) {
      navigator.vibrate(15);
    }
  } catch {
    // ignore
  }
}

function useIsDesktop(): boolean {
  const [isDesktop, setIsDesktop] = useState(() =>
    typeof window !== 'undefined' ? window.matchMedia('(min-width: 1024px)').matches : false
  );

  useEffect(() => {
    const mq = window.matchMedia('(min-width: 1024px)');
    const onChange = (e: MediaQueryListEvent) => setIsDesktop(e.matches);
    setIsDesktop(mq.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  return isDesktop;
}

interface ReportStudentItemProps {
  student: StudentItem;
  seatNo: number;
  submitted: boolean;
  onToggle: (studentId: string) => void;
}

const ReportStudentCard = memo(function ReportStudentCard({
  student: st,
  seatNo,
  submitted,
  onToggle,
}: ReportStudentItemProps) {
  return (
    <div
      className={`rounded-2xl p-3.5 sm:p-4 transition border flex items-center justify-between gap-3 ${
        submitted ? 'bg-emerald-50/40 border-emerald-200/90 shadow-2xs' : 'surface-card'
      }`}
    >
      <div className="flex items-center gap-2.5 min-w-0">
        <span
          title={`Nomor meja ${seatNo}`}
          aria-label={`Nomor meja ${seatNo}`}
          className={`min-w-[34px] h-8.5 px-1.5 rounded-xl text-xs font-mono font-bold inline-flex items-center justify-center shrink-0 tabular-nums ${
            submitted ? 'bg-emerald-100 text-emerald-800' : 'bg-slate-100 text-slate-700'
          }`}
        >
          {seatNo}
        </span>
        <div className="min-w-0">
          <h3 className="font-semibold text-[15px] text-slate-900 leading-snug truncate">
            {st.name}
          </h3>
          <p className="text-xs font-mono text-slate-500 tabular-nums mt-0.5">{st.nim}</p>
        </div>
      </div>

      <button
        type="button"
        onClick={() => onToggle(st.id)}
        aria-pressed={submitted}
        aria-label={`Laporan praktikum ${st.name}: ${submitted ? 'Sudah kumpul' : 'Belum kumpul'}`}
        className={`min-h-[48px] min-w-[112px] px-3.5 rounded-xl font-semibold text-sm inline-flex items-center justify-center gap-1.5 select-none active:scale-[0.95] transition shrink-0 border ${
          submitted
            ? 'bg-emerald-600 border-emerald-600 text-white shadow-xs shadow-emerald-600/25'
            : 'bg-slate-50/90 text-slate-700 border-slate-200/90 hover:border-indigo-300 hover:bg-indigo-50/40'
        }`}
      >
        {submitted ? (
          <>
            <Check className="w-4 h-4 stroke-[2.75]" />
            <span>Sudah</span>
          </>
        ) : (
          <span>Belum</span>
        )}
      </button>
    </div>
  );
});

const ReportStudentRow = memo(function ReportStudentRow({
  student: st,
  seatNo,
  submitted,
  onToggle,
}: ReportStudentItemProps) {
  return (
    <tr
      className={`transition ${
        submitted ? 'bg-emerald-50/30 hover:bg-emerald-50/55' : 'hover:bg-slate-50/80'
      }`}
    >
      <td
        className="py-2.5 px-4 font-mono font-semibold text-slate-600 text-xs"
        title={`Nomor meja ${seatNo}`}
      >
        {seatNo}
      </td>
      <td className="py-2.5 px-3 font-mono text-xs text-slate-500">{st.nim}</td>
      <td className="py-2.5 px-3 font-semibold text-slate-900">{st.name}</td>
      <td className="py-2 px-3 text-center">
        <button
          type="button"
          onClick={() => onToggle(st.id)}
          aria-pressed={submitted}
          aria-label={`Laporan praktikum ${st.name}`}
          className={`min-h-[38px] min-w-[110px] px-3 rounded-xl text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition active:scale-[0.95] border ${
            submitted
              ? 'bg-emerald-600 border-emerald-600 text-white shadow-2xs shadow-emerald-600/20'
              : 'bg-slate-50 text-slate-600 border-slate-200/90 hover:border-indigo-300 hover:bg-indigo-50/40 hover:text-indigo-700'
          }`}
        >
          {submitted ? (
            <>
              <Check className="w-3.5 h-3.5 stroke-[2.75]" />
              <span>Sudah</span>
            </>
          ) : (
            <span>Belum</span>
          )}
        </button>
      </td>
      <td className="py-2.5 px-4 text-right">
        <span
          className={`inline-flex items-center justify-center min-w-[40px] px-2 py-0.5 rounded-lg text-xs font-bold ${
            submitted ? 'bg-emerald-100 text-emerald-800' : 'text-slate-400'
          }`}
        >
          {submitted ? 100 : 0}
        </span>
      </td>
    </tr>
  );
});

export function ReportBoard({ reportId, onBackToClass, onOpenRecap }: ReportBoardProps) {
  const isDesktop = useIsDesktop();
  const [board, setBoard] = useState<ReportBoardData | null>(null);
  const [submittedIds, setSubmittedIds] = useState<Set<string>>(() => new Set());
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');

  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<FilterMode>('all');
  const [sortField, setSortField] = useState<StudentSortField>('seat');
  const [sortDir, setSortDir] = useState<SortDirection>('asc');
  const searchInputRef = useRef<HTMLInputElement>(null);

  const [pendingCount, setPendingCount] = useState(0);
  const [syncError, setSyncError] = useState('');
  const [isOnline, setIsOnline] = useState(() =>
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );

  const submittedRef = useRef<Set<string>>(new Set());
  const queuesRef = useRef<Map<string, StudentQueue>>(new Map());
  const activeOpsRef = useRef(0);
  const mutationEpochRef = useRef(0);
  const etagRef = useRef<string | null>(null);
  const mountedRef = useRef(true);
  const reportIdRef = useRef(reportId);

  const [wakeLockActive, setWakeLockActive] = useState(false);
  const wakeLockRef = useRef<{ release: () => Promise<void> } | null>(null);
  const wakeLockSupported = typeof navigator !== 'undefined' && 'wakeLock' in navigator;

  useEffect(() => {
    submittedRef.current = submittedIds;
  }, [submittedIds]);

  useEffect(() => {
    reportIdRef.current = reportId;
  }, [reportId]);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const applyBoardData = useCallback((data: ReportBoardData, etag: string | null) => {
    etagRef.current = etag;
    setBoard(data);
    const nextSet = new Set(data.submittedStudentIds);
    submittedRef.current = nextSet;
    setSubmittedIds(nextSet);
  }, []);

  const loadBoard = useCallback(
    async (opts?: { silent?: boolean; signal?: AbortSignal }) => {
      if (!opts?.silent) setLoadError('');
      try {
        const res = await api.getReportBoard(reportId, {
          etag: opts?.silent ? etagRef.current : null,
          signal: opts?.signal,
        });
        if (!mountedRef.current || reportIdRef.current !== reportId) return;
        if (!res.notModified) {
          applyBoardData(res.data, res.etag);
        }
      } catch (err) {
        if (isAbortError(err)) return;
        if (!opts?.silent) {
          setLoadError(err instanceof Error ? err.message : 'Gagal memuat board laporan.');
        }
      } finally {
        if (!opts?.silent && mountedRef.current && reportIdRef.current === reportId) {
          setLoading(false);
        }
      }
    },
    [reportId, applyBoardData]
  );

  useEffect(() => {
    const controller = new AbortController();
    etagRef.current = null;
    queuesRef.current.clear();
    activeOpsRef.current = 0;
    setPendingCount(0);
    setSyncError('');
    setLoading(true);
    void loadBoard({ signal: controller.signal });
    return () => controller.abort();
  }, [reportId, loadBoard]);

  useEffect(() => {
    const onOnline = () => {
      setIsOnline(true);
      if (activeOpsRef.current === 0 && queuesRef.current.size === 0) {
        void loadBoard({ silent: true });
      }
    };
    const onOffline = () => setIsOnline(false);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, [loadBoard]);

  const memberCount = board?.class.memberCount ?? 1;
  useEffect(() => {
    let active = true;
    let timerId: number | null = null;
    let controller: AbortController | null = null;
    let unchangedStreak = 0;
    let lastFocusPollAt = 0;

    async function pollOnce() {
      if (!active || activeOpsRef.current > 0 || queuesRef.current.size > 0) return;
      if (typeof navigator !== 'undefined' && !navigator.onLine) return;
      if (typeof document !== 'undefined' && document.visibilityState !== 'visible') return;

      controller?.abort();
      controller = new AbortController();
      const epochBefore = mutationEpochRef.current;

      try {
        const res = await api.getReportBoard(reportId, {
          etag: etagRef.current,
          signal: controller.signal,
        });
        if (
          !active ||
          activeOpsRef.current > 0 ||
          queuesRef.current.size > 0 ||
          mutationEpochRef.current !== epochBefore
        ) {
          return;
        }
        if (res.notModified) {
          unchangedStreak += 1;
        } else {
          unchangedStreak = 0;
          applyBoardData(res.data, res.etag);
        }
      } catch {
        // Silent retry on next tick
      }
    }

    function scheduleNext() {
      if (!active || memberCount <= 1) return;
      const delayMs = unchangedStreak >= 12 ? 15_000 : 5_000;
      timerId = window.setTimeout(async () => {
        await pollOnce();
        scheduleNext();
      }, delayMs);
    }

    if (memberCount > 1) {
      scheduleNext();
    }

    const onVisible = () => {
      if (document.visibilityState !== 'visible') return;
      const now = Date.now();
      const minGap = memberCount > 1 ? 3_000 : 5_000;
      if (now - lastFocusPollAt < minGap) return;
      lastFocusPollAt = now;
      unchangedStreak = 0;
      void pollOnce();
    };
    const onFocus = () => {
      if (memberCount <= 1) return;
      onVisible();
    };
    window.addEventListener('focus', onFocus);
    document.addEventListener('visibilitychange', onVisible);

    return () => {
      active = false;
      if (timerId !== null) window.clearTimeout(timerId);
      controller?.abort();
      window.removeEventListener('focus', onFocus);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [reportId, memberCount, applyBoardData]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isInput =
        target?.tagName === 'INPUT' ||
        target?.tagName === 'TEXTAREA' ||
        target?.isContentEditable;

      if (e.key === '/' && !isInput) {
        e.preventDefault();
        searchInputRef.current?.focus();
      } else if (e.key === 'Escape' && query) {
        setQuery('');
        searchInputRef.current?.blur();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [query]);

  useEffect(() => {
    return () => {
      wakeLockRef.current?.release().catch(() => undefined);
    };
  }, []);

  async function toggleWakeLock() {
    if (!wakeLockSupported) return;
    if (wakeLockActive && wakeLockRef.current) {
      await wakeLockRef.current.release().catch(() => undefined);
      wakeLockRef.current = null;
      setWakeLockActive(false);
      return;
    }
    try {
      const nav = navigator as Navigator & {
        wakeLock?: {
          request: (
            type: 'screen'
          ) => Promise<{
            release: () => Promise<void>;
            addEventListener?: (e: string, cb: () => void) => void;
          }>;
        };
      };
      const sentinel = await nav.wakeLock?.request('screen');
      if (sentinel) {
        wakeLockRef.current = sentinel;
        setWakeLockActive(true);
        sentinel.addEventListener?.('release', () => setWakeLockActive(false));
      }
    } catch {
      setWakeLockActive(false);
    }
  }

  const updatePendingBadge = useCallback(() => {
    let queued = 0;
    for (const q of queuesRef.current.values()) {
      if (q.pendingTarget !== null) queued += 1;
    }
    setPendingCount(activeOpsRef.current + queued);
  }, []);

  const drainStudentQueue = useCallback(
    async (studentId: string, targetReportId: string) => {
      const queue = queuesRef.current.get(studentId);
      if (!queue || queue.running) return;
      queue.running = true;

      try {
        while (queue.pendingTarget !== null) {
          const target = queue.pendingTarget;
          queue.pendingTarget = null;
          activeOpsRef.current += 1;
          updatePendingBadge();

          try {
            await api.toggleReport(targetReportId, { studentId, completed: target });
            if (reportIdRef.current === targetReportId) {
              etagRef.current = null;
            }
          } catch (err) {
            queue.pendingTarget = null;
            if (mountedRef.current && reportIdRef.current === targetReportId) {
              setSyncError(err instanceof Error ? err.message : 'Gagal menyimpan perubahan.');
              etagRef.current = null;
              void loadBoard({ silent: true });
            }
          } finally {
            activeOpsRef.current = Math.max(0, activeOpsRef.current - 1);
            updatePendingBadge();
          }
        }
      } finally {
        queue.running = false;
        if (queue.pendingTarget === null) {
          queuesRef.current.delete(studentId);
        }
        updatePendingBadge();
      }
    },
    [loadBoard, updatePendingBadge]
  );

  const handleToggle = useCallback(
    (studentId: string) => {
      const nextCompleted = !submittedRef.current.has(studentId);
      mutationEpochRef.current += 1;
      vibrateLight();
      setSyncError('');

      setSubmittedIds((prev) => {
        const next = new Set(prev);
        if (nextCompleted) next.add(studentId);
        else next.delete(studentId);
        submittedRef.current = next;
        return next;
      });

      let queue = queuesRef.current.get(studentId);
      if (!queue) {
        queue = { running: false, pendingTarget: null };
        queuesRef.current.set(studentId, queue);
      }
      queue.pendingTarget = nextCompleted;
      updatePendingBadge();
      void drainStudentQueue(studentId, reportIdRef.current);
    },
    [drainStudentQueue, updatePendingBadge]
  );

  const seatNumberById = useMemo(() => {
    const map = new Map<string, number>();
    if (!board) return map;
    board.students.forEach((st, idx) => {
      map.set(st.id, idx + 1);
    });
    return map;
  }, [board]);

  const counts = useMemo(() => {
    if (!board) return { all: 0, incomplete: 0, complete: 0, pct: 0 };
    let complete = 0;
    for (const st of board.students) {
      if (submittedIds.has(st.id)) complete += 1;
    }
    const all = board.students.length;
    return {
      all,
      complete,
      incomplete: all - complete,
      pct: all > 0 ? Math.min(100, Math.ceil((complete * 100) / all - 1e-9)) : 0,
    };
  }, [board, submittedIds]);

  const visibleStudents = useMemo(() => {
    if (!board) return [];
    const q = query.trim().toLowerCase();
    return board.students.filter((st) => {
      const isDone = submittedIds.has(st.id);
      if (filter === 'complete' && !isDone) return false;
      if (filter === 'incomplete' && isDone) return false;
      const seatNo = String(seatNumberById.get(st.id) ?? '');
      if (
        q &&
        seatNo !== q &&
        !st.nim.toLowerCase().includes(q) &&
        !st.name.toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [board, submittedIds, filter, query, seatNumberById]);

  const sortedVisibleStudents = useMemo(
    () =>
      sortByStudentField(
        visibleStudents,
        (st) => seatNumberById.get(st.id) ?? 0,
        sortField,
        sortDir
      ),
    [visibleStudents, seatNumberById, sortField, sortDir]
  );

  function handleSortHeader(col: StudentSortField) {
    const next = nextSortState({ field: sortField, direction: sortDir }, col);
    setSortField(next.field);
    setSortDir(next.direction);
  }

  if (loading) {
    return (
      <div className="min-h-dvh bg-[#F6F7F9] flex flex-col">
        <div className="bg-white border-b border-slate-200/80 px-4 py-4">
          <div className="max-w-5xl mx-auto space-y-3 animate-pulse">
            <div className="h-5 w-48 rounded-lg bg-slate-100" />
            <div className="h-11 w-full rounded-xl bg-slate-100" />
          </div>
        </div>
        <div className="max-w-5xl w-full mx-auto px-4 py-5 grid grid-cols-1 md:grid-cols-2 gap-3">
          {[1, 2, 3, 4, 5, 6].map((i) => (
            <div
              key={i}
              className="surface-card rounded-2xl p-4 animate-pulse flex items-center justify-between gap-3"
            >
              <div className="flex items-center gap-2.5 flex-1">
                <div className="w-8 h-8 rounded-xl bg-slate-100" />
                <div className="space-y-1.5 flex-1">
                  <div className="h-4 w-2/3 rounded bg-slate-100" />
                  <div className="h-3 w-1/3 rounded bg-slate-100" />
                </div>
              </div>
              <div className="h-12 w-28 rounded-xl bg-slate-100" />
            </div>
          ))}
        </div>
      </div>
    );
  }

  if (loadError || !board) {
    return (
      <div className="min-h-dvh flex flex-col items-center justify-center bg-[#F6F7F9] px-4 gap-3 text-center">
        <p className="text-sm font-medium text-slate-600">
          {loadError || 'Board laporan tidak ditemukan.'}
        </p>
        <button
          type="button"
          onClick={() => void loadBoard()}
          className="min-h-[44px] px-5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-sm font-semibold transition"
        >
          Coba Lagi
        </button>
      </div>
    );
  }

  return (
    <div className="min-h-dvh bg-[#F6F7F9] flex flex-col">
      {/* Sticky Board Header + Progress Ribbon + Search/Filter */}
      <div className="sticky top-0 z-30 bg-white/90 backdrop-blur-md border-b border-slate-200/80 safe-top">
        <div className="max-w-5xl mx-auto px-3 sm:px-4 pt-2 pb-3 space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 min-w-0">
              <button
                type="button"
                onClick={() => onBackToClass(board.class.id)}
                aria-label="Kembali ke kelas"
                className="min-h-[44px] min-w-[44px] -ml-1 inline-flex items-center justify-center rounded-xl text-slate-500 hover:text-slate-900 hover:bg-slate-100 shrink-0 transition"
              >
                <ArrowLeft className="w-4 h-4" />
              </button>
              <div className="min-w-0">
                <p className="text-[11px] font-medium text-slate-500 truncate">
                  {board.class.title}
                  {board.report.reportDate ? ` · ${formatModuleDate(board.report.reportDate)}` : ''}
                </p>
                <div className="flex items-center gap-2 min-w-0">
                  <h1 className="font-bold text-sm sm:text-base text-slate-900 truncate leading-tight">
                    {board.report.title}
                  </h1>
                  <span className="hidden sm:inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-indigo-50 text-[11px] font-medium text-indigo-700 shrink-0">
                    <FileCheck2 className="w-3 h-3" />
                    Laporan
                  </span>
                </div>
              </div>
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              <span
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-medium border ${
                  !isOnline
                    ? 'bg-slate-100 text-slate-600 border-slate-200'
                    : syncError
                      ? 'bg-rose-50 text-rose-700 border-rose-200'
                      : pendingCount > 0
                        ? 'bg-amber-50 text-amber-700 border-amber-200'
                        : 'bg-emerald-50/80 text-emerald-700 border-emerald-200/70'
                }`}
                title={
                  !isOnline
                    ? 'Koneksi offline'
                    : syncError || (pendingCount > 0 ? 'Menyimpan...' : 'Semua perubahan tersimpan')
                }
              >
                {!isOnline ? (
                  <WifiOff className="w-3 h-3" />
                ) : (
                  <span
                    className={`w-1.5 h-1.5 rounded-full ${
                      syncError
                        ? 'bg-rose-500'
                        : pendingCount > 0
                          ? 'bg-amber-500 animate-pulse'
                          : 'bg-emerald-500'
                    }`}
                  />
                )}
                <span className="hidden sm:inline">
                  {!isOnline
                    ? 'Offline'
                    : syncError
                      ? 'Gagal'
                      : pendingCount > 0
                        ? 'Menyimpan'
                        : 'Tersimpan'}
                </span>
              </span>

              {wakeLockSupported && (
                <button
                  type="button"
                  onClick={toggleWakeLock}
                  title={wakeLockActive ? 'Layar dijaga tetap menyala' : 'Jaga layar tetap menyala'}
                  aria-label="Toggle layar tetap menyala"
                  aria-pressed={wakeLockActive}
                  className={`min-h-[40px] px-2.5 inline-flex items-center justify-center gap-1.5 rounded-xl border text-xs font-semibold transition ${
                    wakeLockActive
                      ? 'bg-amber-50 border-amber-300 text-amber-800 shadow-2xs'
                      : 'bg-white border-slate-200 text-slate-500 hover:text-slate-900 hover:bg-slate-50'
                  }`}
                >
                  <Sun className="w-4 h-4" />
                  <span className="hidden md:inline">
                    {wakeLockActive ? 'Layar Aktif' : 'Wake Lock'}
                  </span>
                </button>
              )}

              <button
                type="button"
                onClick={() => onOpenRecap(board.report.id)}
                className="min-h-[40px] px-3 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold inline-flex items-center gap-1.5 transition"
              >
                <BarChart3 className="w-3.5 h-3.5" />
                Rekap
              </button>
            </div>
          </div>

          {counts.all > 0 && (
            <div className="flex items-center gap-3 text-[11px] text-slate-500 tabular-nums">
              <div className="flex-1 h-1.5 rounded-full bg-slate-100 overflow-hidden">
                <div
                  className="h-full bg-gradient-to-r from-emerald-500 to-emerald-600 rounded-full transition-all duration-300"
                  style={{ width: `${counts.pct}%` }}
                />
              </div>
              <span className="shrink-0 font-medium">
                <strong className="text-emerald-700">{counts.complete}</strong>/{counts.all} sudah
                kumpul
                <span className="text-slate-300 mx-1.5">·</span>
                <strong className="text-slate-800">{counts.pct}%</strong>
              </span>
            </div>
          )}

          {/* Search + Filter Segmented Control */}
          <div className="flex flex-col sm:flex-row gap-2">
            <div className="relative flex-1">
              <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                ref={searchInputRef}
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Cari no. meja, NIM, atau nama praktikan..."
                className="w-full min-h-[44px] pl-10 pr-11 rounded-xl border border-slate-200/90 bg-slate-50/70 focus:bg-white text-base text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-indigo-500 focus:ring-4 focus:ring-indigo-500/10 transition"
              />
              {query ? (
                <button
                  type="button"
                  onClick={() => setQuery('')}
                  aria-label="Hapus pencarian"
                  className="min-h-[44px] min-w-[44px] absolute right-0 top-1/2 -translate-y-1/2 inline-flex items-center justify-center text-slate-400 hover:text-slate-800"
                >
                  <X className="w-4 h-4" />
                </button>
              ) : (
                <kbd className="hidden lg:inline-flex items-center justify-center px-1.5 h-5 text-[11px] font-mono text-slate-400 bg-white border border-slate-200 rounded absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none">
                  /
                </kbd>
              )}
            </div>

            <div className="grid grid-cols-3 sm:flex items-center bg-slate-100/90 p-1 rounded-xl gap-1 shrink-0">
              {(
                [
                  ['all', 'Semua', counts.all],
                  ['incomplete', 'Belum', counts.incomplete],
                  ['complete', 'Sudah', counts.complete],
                ] as const
              ).map(([key, label, count]) => {
                const active = filter === key;
                return (
                  <button
                    key={key}
                    type="button"
                    onClick={() => setFilter(key)}
                    className={`min-h-[36px] px-2.5 sm:px-3 rounded-lg text-xs font-semibold tabular-nums whitespace-nowrap inline-flex items-center justify-center gap-1.5 transition ${
                      active
                        ? 'bg-white text-slate-900 shadow-2xs'
                        : 'text-slate-500 hover:text-slate-900'
                    }`}
                  >
                    <span>{label}</span>
                    <span
                      className={`text-[11px] px-1.5 py-0.5 rounded-full ${
                        active
                          ? key === 'complete'
                            ? 'bg-emerald-50 text-emerald-700'
                            : 'bg-slate-100 text-slate-700'
                          : 'text-slate-400'
                      }`}
                    >
                      {count}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Sort Control (Meja / NIM / Nama · Asc / Desc) */}
          <div className="flex items-center justify-between gap-2">
            <span className="hidden sm:inline text-[11px] font-medium text-slate-400">
              Urutkan:
            </span>
            <StudentSortControl
              field={sortField}
              direction={sortDir}
              onChange={(f, d) => {
                setSortField(f);
                setSortDir(d);
              }}
              className="w-full sm:w-auto"
            />
          </div>

          {syncError && (
            <div className="px-3.5 py-2.5 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-700 flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-2">
                <AlertCircle className="w-4 h-4 shrink-0 text-rose-500" />
                {syncError}
              </span>
              <button
                type="button"
                onClick={() => {
                  setSyncError('');
                  void loadBoard();
                }}
                className="font-semibold underline shrink-0"
              >
                Muat ulang
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Board Content */}
      <main className="flex-1 max-w-5xl w-full mx-auto px-3 sm:px-4 py-4 pb-16">
        {board.students.length === 0 ? (
          <div className="surface-card rounded-2xl p-10 text-center">
            <p className="text-sm font-semibold text-slate-900">Belum ada praktikan di kelas ini</p>
            <p className="text-xs text-slate-500 mt-1">
              Tambahkan atau impor daftar praktikan dari halaman kelas terlebih dahulu.
            </p>
            <button
              type="button"
              onClick={() => onBackToClass(board.class.id)}
              className="mt-4 min-h-[42px] px-4 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold transition"
            >
              Kembali ke Kelas
            </button>
          </div>
        ) : visibleStudents.length === 0 ? (
          <div className="surface-card rounded-2xl p-10 text-center space-y-2">
            <p className="text-sm font-medium text-slate-700">
              Tidak ada praktikan pada filter ini.
            </p>
            {(query || filter !== 'all') && (
              <button
                type="button"
                onClick={() => {
                  setQuery('');
                  setFilter('all');
                }}
                className="text-xs font-semibold text-indigo-600 hover:text-indigo-700"
              >
                Tampilkan semua praktikan
              </button>
            )}
          </div>
        ) : !isDesktop ? (
          /* MOBILE (1-col) & TABLET (2-col) */
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {sortedVisibleStudents.map((st, idx) => (
              <ReportStudentCard
                key={st.id}
                student={st}
                seatNo={seatNumberById.get(st.id) ?? idx + 1}
                submitted={submittedIds.has(st.id)}
                onToggle={handleToggle}
              />
            ))}
          </div>
        ) : (
          /* DESKTOP (>= 1024px) High-Density Table */
          <div className="surface-card rounded-2xl overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-sm border-collapse">
                <thead>
                  <tr className="bg-slate-50/90 border-b border-slate-200/80 text-left text-xs font-semibold text-slate-500">
                    <th className="py-3 px-4 w-16" title="Nomor Meja">
                      <SortableHeaderButton
                        label="No"
                        column="seat"
                        activeField={sortField}
                        direction={sortDir}
                        onSort={handleSortHeader}
                        title="Urutkan berdasarkan Nomor Meja"
                      />
                    </th>
                    <th className="py-3 px-3 w-36">
                      <SortableHeaderButton
                        label="NIM"
                        column="nim"
                        activeField={sortField}
                        direction={sortDir}
                        onSort={handleSortHeader}
                      />
                    </th>
                    <th className="py-3 px-3 min-w-[200px]">
                      <SortableHeaderButton
                        label="Nama Praktikan"
                        column="name"
                        activeField={sortField}
                        direction={sortDir}
                        onSort={handleSortHeader}
                      />
                    </th>
                    <th className="py-3 px-3 text-center w-40">Laporan Praktikum</th>
                    <th className="py-3 px-4 text-right w-24">Nilai</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 tabular-nums">
                  {sortedVisibleStudents.map((st, idx) => (
                    <ReportStudentRow
                      key={st.id}
                      student={st}
                      seatNo={seatNumberById.get(st.id) ?? idx + 1}
                      submitted={submittedIds.has(st.id)}
                      onToggle={handleToggle}
                    />
                  ))}
                </tbody>
              </table>
            </div>
            <div className="px-4 py-2.5 bg-slate-50/70 border-t border-slate-100 flex items-center justify-between text-xs text-slate-500 tabular-nums">
              <span>
                Menampilkan <strong className="text-slate-700">{visibleStudents.length}</strong>{' '}
                dari {board.students.length} praktikan
              </span>
              <span>Tekan `/` untuk mencari · `Esc` untuk reset</span>
            </div>
          </div>
        )}
      </main>
    </div>
  );
}
