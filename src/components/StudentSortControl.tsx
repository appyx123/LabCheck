import { ArrowDownWideNarrow, ArrowUpDown, ArrowUpNarrowWide } from 'lucide-react';
import {
  nextSortState,
  type SortDirection,
  type StudentSortField,
} from '../lib/sort';

interface StudentSortControlProps {
  field: StudentSortField;
  direction: SortDirection;
  onChange: (nextField: StudentSortField, nextDirection: SortDirection) => void;
  className?: string;
}

const FIELDS: ReadonlyArray<readonly [StudentSortField, string]> = [
  ['seat', 'Meja'],
  ['nim', 'NIM'],
  ['name', 'Nama'],
];

export function StudentSortControl({
  field,
  direction,
  onChange,
  className = '',
}: StudentSortControlProps) {
  const dirLabel =
    field === 'name'
      ? direction === 'asc'
        ? 'A–Z'
        : 'Z–A'
      : direction === 'asc'
        ? '1–9'
        : '9–1';

  return (
    <div
      className={`flex items-center justify-between sm:justify-start gap-2 ${className}`}
      role="group"
      aria-label="Urutkan praktikan"
    >
      <div className="inline-flex items-center bg-slate-100/90 p-1 rounded-xl gap-0.5 flex-1 sm:flex-initial">
        {FIELDS.map(([key, label]) => {
          const active = field === key;
          return (
            <button
              key={key}
              type="button"
              onClick={() => {
                const next = nextSortState({ field, direction }, key);
                onChange(next.field, next.direction);
              }}
              aria-pressed={active}
              className={`flex-1 sm:flex-initial min-h-[34px] px-2.5 sm:px-3 rounded-lg text-xs font-semibold whitespace-nowrap transition ${
                active
                  ? 'bg-white text-slate-900 shadow-2xs'
                  : 'text-slate-500 hover:text-slate-900'
              }`}
            >
              {label}
            </button>
          );
        })}
      </div>

      <button
        type="button"
        onClick={() => onChange(field, direction === 'asc' ? 'desc' : 'asc')}
        title={direction === 'asc' ? 'Urutan naik (Ascending)' : 'Urutan turun (Descending)'}
        aria-label={`Arah urutan: ${direction === 'asc' ? 'Ascending' : 'Descending'}`}
        className="min-h-[42px] px-3 rounded-xl bg-white border border-slate-200/90 hover:border-indigo-300 hover:bg-indigo-50/40 text-slate-700 text-xs font-semibold inline-flex items-center gap-1.5 shrink-0 tabular-nums transition shadow-2xs"
      >
        {direction === 'asc' ? (
          <ArrowUpNarrowWide className="w-3.5 h-3.5 text-indigo-600" />
        ) : (
          <ArrowDownWideNarrow className="w-3.5 h-3.5 text-indigo-600" />
        )}
        <span>{dirLabel}</span>
      </button>
    </div>
  );
}

interface SortableHeaderButtonProps {
  label: string;
  column: StudentSortField;
  activeField: StudentSortField;
  direction: SortDirection;
  onSort: (column: StudentSortField) => void;
  title?: string;
}

export function SortableHeaderButton({
  label,
  column,
  activeField,
  direction,
  onSort,
  title,
}: SortableHeaderButtonProps) {
  const active = activeField === column;
  return (
    <button
      type="button"
      onClick={() => onSort(column)}
      title={title || `Urutkan berdasarkan ${label}`}
      className={`inline-flex items-center gap-1 font-semibold transition select-none ${
        active ? 'text-indigo-700' : 'text-slate-500 hover:text-slate-900'
      }`}
    >
      <span>{label}</span>
      {active ? (
        direction === 'asc' ? (
          <ArrowUpNarrowWide className="w-3.5 h-3.5 shrink-0" />
        ) : (
          <ArrowDownWideNarrow className="w-3.5 h-3.5 shrink-0" />
        )
      ) : (
        <ArrowUpDown className="w-3 h-3 opacity-45 shrink-0" />
      )}
    </button>
  );
}
