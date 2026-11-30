import { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  Calendar,
  CheckCircle2,
  Clock,
  Download,
  FileCheck2,
  FileSpreadsheet,
  Printer,
  TrendingUp,
} from 'lucide-react';
import { api, isAbortError } from '../lib/api';
import { formatModuleDate } from '../lib/date';
import {
  nextSortState,
  sortByStudentField,
  type SortDirection,
  type StudentSortField,
} from '../lib/sort';
import { exportReportRecap } from '../lib/spreadsheet';
import type { ReportRecapData } from '../types';
import { SortableHeaderButton, StudentSortControl } from './StudentSortControl';

interface ReportRecapViewProps {
  reportId: string;
  onBackToBoard: (reportId: string) => void;
  onBackToClass: (classId: string) => void;
}

export function ReportRecapView({
  reportId,
  onBackToBoard,
  onBackToClass,
}: ReportRecapViewProps) {
  const [recap, setRecap] = useState<ReportRecapData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [sortField, setSortField] = useState<StudentSortField>('seat');
  const [sortDir, setSortDir] = useState<SortDirection>('asc');

  const seatNumberById = useMemo(() => {
    const map = new Map<string, number>();
    recap?.students.forEach((st, idx) => map.set(st.studentId, idx + 1));
    return map;
  }, [recap]);

  const sortedStudents = useMemo(() => {
    if (!recap) return [];
    return sortByStudentField(
      recap.students,
      (st) => seatNumberById.get(st.studentId) ?? 0,
      sortField,
      sortDir
    );
  }, [recap, seatNumberById, sortField, sortDir]);

  function handleSortHeader(col: StudentSortField) {
    const next = nextSortState({ field: sortField, direction: sortDir }, col);
    setSortField(next.field);
    setSortDir(next.direction);
  }

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    api
      .getReportRecap(reportId, controller.signal)
      .then((data) => {
        if (!controller.signal.aborted) {
          setRecap(data);
          setError('');
        }
      })
      .catch((err) => {
        if (!isAbortError(err)) {
          setError(err instanceof Error ? err.message : 'Gagal memuat rekap laporan.');
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [reportId]);

  if (loading) {
    return (
      <div className="min-h-dvh bg-[#F6F7F9] flex flex-col">
        <div className="bg-white border-b border-slate-200/80 h-15" />
        <div className="max-w-5xl w-full mx-auto px-4 py-6 space-y-4 animate-pulse">
          <div className="grid grid-cols-3 gap-3">
            {[1, 2, 3].map((i) => (
              <div key={i} className="surface-card rounded-2xl h-20" />
            ))}
          </div>
          <div className="surface-card rounded-2xl h-64" />
        </div>
      </div>
    );
  }

  if (error || !recap) {
    return (
      <div className="min-h-dvh flex flex-col items-center justify-center bg-[#F6F7F9] px-4 gap-3 text-center">
        <p className="text-sm font-medium text-slate-600">{error || 'Data rekap tidak ditemukan.'}</p>
        <button
          type="button"
          onClick={() => onBackToBoard(reportId)}
          className="min-h-[44px] px-5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-sm font-semibold transition"
        >
          Kembali ke Board
        </button>
      </div>
    );
  }

  return (
    <div className="min-h-dvh bg-[#F6F7F9] flex flex-col">
      <header className="sticky top-0 z-30 bg-white/85 backdrop-blur-md border-b border-slate-200/80 safe-top no-print">
        <div className="max-w-5xl mx-auto px-3 sm:px-4 h-15 flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 min-w-0">
            <button
              type="button"
              onClick={() => onBackToClass(recap.class.id)}
              aria-label="Kembali ke kelas"
              className="min-h-[44px] min-w-[44px] -ml-1 inline-flex items-center justify-center rounded-xl text-slate-500 hover:text-slate-900 hover:bg-slate-100 shrink-0 transition"
            >
              <ArrowLeft className="w-4 h-4" />
            </button>
            <div className="min-w-0">
              <p className="text-[11px] font-medium text-slate-500 truncate">{recap.class.title}</p>
              <h1 className="font-bold text-slate-900 truncate text-sm sm:text-base leading-tight">
                Rekap Laporan · {recap.report.title}
              </h1>
            </div>
          </div>

          <button
            type="button"
            onClick={() => onBackToBoard(recap.report.id)}
            className="min-h-[40px] px-3.5 rounded-xl bg-white border border-slate-200 hover:border-indigo-300 hover:bg-indigo-50/40 text-slate-800 text-xs font-semibold inline-flex items-center gap-1.5 shrink-0 transition"
          >
            <FileCheck2 className="w-3.5 h-3.5 text-indigo-600" />
            Buka Board
          </button>
        </div>
      </header>

      <main className="flex-1 max-w-5xl w-full mx-auto px-4 py-6 pb-16 space-y-5">
        {/* Print-Only Header */}
        <div className="hidden print-only mb-4 pb-3 border-b border-slate-800">
          <h1 className="text-base font-bold">REKAP LAPORAN PRAKTIKUM — {recap.report.title}</h1>
          <p className="text-xs text-slate-600 mt-1">
            Kelas: {recap.class.title}
            {recap.report.reportDate
              ? ` · Tanggal: ${formatModuleDate(recap.report.reportDate, 'long')}`
              : ''}{' '}
            · Asisten: {recap.assistantName} · Terkumpul: {recap.summary.submittedCount}/
            {recap.summary.totalStudents} ({recap.summary.percentage}%) ·{' '}
            {new Date(recap.generatedAt).toLocaleDateString('id-ID', {
              day: '2-digit',
              month: 'long',
              year: 'numeric',
            })}
          </p>
        </div>

        {/* Actions Bar */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 no-print">
          <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 tabular-nums">
            <span className="px-2.5 py-1 rounded-lg bg-white border border-slate-200/80 font-medium text-slate-700">
              1 laporan / praktikan
            </span>
            {recap.report.reportDate && (
              <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-indigo-50/70 border border-indigo-200/70 font-medium text-indigo-700">
                <Calendar className="w-3.5 h-3.5 shrink-0" />
                {formatModuleDate(recap.report.reportDate, 'long')}
              </span>
            )}
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => exportReportRecap({ ...recap, students: sortedStudents }, 'xlsx')}
              className="min-h-[42px] px-3.5 rounded-xl bg-white border border-slate-200/90 hover:bg-slate-50 text-slate-800 font-semibold text-xs sm:text-sm inline-flex items-center gap-1.5 shadow-2xs transition"
            >
              <FileSpreadsheet className="w-4 h-4 text-emerald-600" />
              Excel
            </button>
            <button
              type="button"
              onClick={() => exportReportRecap({ ...recap, students: sortedStudents }, 'csv')}
              className="min-h-[42px] px-3.5 rounded-xl bg-white border border-slate-200/90 hover:bg-slate-50 text-slate-800 font-semibold text-xs sm:text-sm inline-flex items-center gap-1.5 shadow-2xs transition"
            >
              <Download className="w-4 h-4 text-slate-500" />
              CSV
            </button>
            <button
              type="button"
              onClick={() => window.print()}
              className="min-h-[42px] px-4 rounded-xl bg-slate-900 hover:bg-slate-800 text-white font-semibold text-xs sm:text-sm inline-flex items-center gap-1.5 shadow-sm shadow-slate-900/15 transition"
            >
              <Printer className="w-4 h-4" />
              Cetak PDF
            </button>
          </div>
        </div>

        {/* KPI Cards */}
        <div className="grid grid-cols-3 gap-2.5 sm:gap-3.5 no-print">
          <div className="surface-card rounded-2xl p-3.5 sm:p-4 flex items-center gap-3">
            <span className="w-10 h-10 rounded-xl bg-indigo-50 text-indigo-600 hidden sm:inline-flex items-center justify-center shrink-0">
              <TrendingUp className="w-5 h-5" />
            </span>
            <div>
              <p className="text-[11px] sm:text-xs font-medium text-slate-500">Terkumpul</p>
              <p className="text-xl sm:text-2xl font-bold text-slate-900 tabular-nums mt-0.5 leading-tight">
                {recap.summary.percentage}%
              </p>
            </div>
          </div>
          <div className="surface-card rounded-2xl p-3.5 sm:p-4 flex items-center gap-3">
            <span className="w-10 h-10 rounded-xl bg-emerald-50 text-emerald-600 hidden sm:inline-flex items-center justify-center shrink-0">
              <CheckCircle2 className="w-5 h-5" />
            </span>
            <div>
              <p className="text-[11px] sm:text-xs font-medium text-slate-500">Sudah Kumpul</p>
              <p className="text-xl sm:text-2xl font-bold text-emerald-700 tabular-nums mt-0.5 leading-tight">
                {recap.summary.submittedCount}
                <span className="text-sm font-medium text-slate-400">
                  /{recap.summary.totalStudents}
                </span>
              </p>
            </div>
          </div>
          <div className="surface-card rounded-2xl p-3.5 sm:p-4 flex items-center gap-3">
            <span className="w-10 h-10 rounded-xl bg-amber-50 text-amber-600 hidden sm:inline-flex items-center justify-center shrink-0">
              <Clock className="w-5 h-5" />
            </span>
            <div>
              <p className="text-[11px] sm:text-xs font-medium text-slate-500">Belum Kumpul</p>
              <p className="text-xl sm:text-2xl font-bold text-slate-900 tabular-nums mt-0.5 leading-tight">
                {recap.summary.pendingCount}
              </p>
            </div>
          </div>
        </div>

        {/* Sort Bar */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 no-print">
          <p className="text-xs font-semibold uppercase tracking-wider text-slate-500">
            Daftar Pengumpulan Laporan
          </p>
          <StudentSortControl
            field={sortField}
            direction={sortDir}
            onChange={(f, d) => {
              setSortField(f);
              setSortDir(d);
            }}
          />
        </div>

        {/* Mobile List */}
        <div className="surface-card rounded-2xl divide-y divide-slate-100 md:hidden no-print overflow-hidden">
          {sortedStudents.map((st, idx) => {
            const seatNo = seatNumberById.get(st.studentId) ?? idx + 1;
            return (
              <div key={st.studentId} className="p-4 flex items-center justify-between gap-2">
                <div className="flex items-start gap-2.5 min-w-0">
                  <span
                    title={`Nomor meja ${seatNo}`}
                    className="min-w-[28px] h-7 px-1.5 rounded-lg bg-slate-100 text-slate-600 text-xs font-mono font-semibold inline-flex items-center justify-center shrink-0 tabular-nums mt-0.5"
                  >
                    {seatNo}
                  </span>
                  <div className="min-w-0">
                    <p className="font-semibold text-sm text-slate-900 truncate">{st.name}</p>
                    <p className="text-xs font-mono text-slate-500 tabular-nums mt-0.5">{st.nim}</p>
                  </div>
                </div>
                <span
                  className={`px-2.5 py-1 rounded-lg text-xs font-bold shrink-0 ${
                    st.submitted
                      ? 'bg-emerald-100 text-emerald-800'
                      : 'bg-slate-100 text-slate-500'
                  }`}
                >
                  {st.submitted ? 'Sudah (100)' : 'Belum (0)'}
                </span>
              </div>
            );
          })}
        </div>

        {/* Desktop + Print Table */}
        <div className="hidden md:block print-only surface-card rounded-2xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-sm print-table">
              <thead>
                <tr className="bg-slate-50/90 border-b border-slate-200/80 text-left text-xs font-semibold text-slate-500">
                  <th className="py-3 px-4 w-14">
                    <SortableHeaderButton
                      label="No"
                      column="seat"
                      activeField={sortField}
                      direction={sortDir}
                      onSort={handleSortHeader}
                      title="Urutkan berdasarkan Nomor Meja"
                    />
                  </th>
                  <th className="py-3 px-3">
                    <SortableHeaderButton
                      label="NIM"
                      column="nim"
                      activeField={sortField}
                      direction={sortDir}
                      onSort={handleSortHeader}
                    />
                  </th>
                  <th className="py-3 px-3">
                    <SortableHeaderButton
                      label="Nama Praktikan"
                      column="name"
                      activeField={sortField}
                      direction={sortDir}
                      onSort={handleSortHeader}
                    />
                  </th>
                  <th className="py-3 px-3 text-center">Status Laporan</th>
                  <th className="py-3 px-4 text-right">Nilai</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 tabular-nums">
                {sortedStudents.map((st, idx) => {
                  const seatNo = seatNumberById.get(st.studentId) ?? idx + 1;
                  return (
                    <tr key={st.studentId} className="hover:bg-slate-50/80 transition">
                      <td className="py-2.5 px-4 text-slate-400 text-xs font-mono">{seatNo}</td>
                      <td className="py-2.5 px-3 font-mono text-xs text-slate-500">{st.nim}</td>
                      <td className="py-2.5 px-3 font-semibold text-slate-900">{st.name}</td>
                      <td className="py-2.5 px-3 text-center">
                        {st.submitted ? (
                          <span className="inline-flex items-center px-2.5 py-0.5 rounded-md bg-emerald-50 text-emerald-700 font-semibold text-xs">
                            ✓ Sudah
                          </span>
                        ) : (
                          <span className="text-slate-400 text-xs">Belum</span>
                        )}
                      </td>
                      <td className="py-2.5 px-4 text-right">
                        <span
                          className={`inline-flex items-center justify-center min-w-[38px] px-2 py-0.5 rounded-lg text-xs font-bold ${
                            st.submitted ? 'bg-emerald-100 text-emerald-800' : 'text-slate-400'
                          }`}
                        >
                          {st.score}
                        </span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      </main>
    </div>
  );
}
