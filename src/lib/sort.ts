export type StudentSortField = 'seat' | 'nim' | 'name';
export type SortDirection = 'asc' | 'desc';

export interface SortState {
  field: StudentSortField;
  direction: SortDirection;
}

export function nextSortState(current: SortState, clickedField: StudentSortField): SortState {
  if (current.field === clickedField) {
    return {
      field: clickedField,
      direction: current.direction === 'asc' ? 'desc' : 'asc',
    };
  }
  return { field: clickedField, direction: 'asc' };
}

export function sortByStudentField<T extends { nim: string; name: string }>(
  items: readonly T[],
  getSeatNo: (item: T) => number,
  field: StudentSortField,
  direction: SortDirection
): T[] {
  const dir = direction === 'asc' ? 1 : -1;
  return [...items].sort((a, b) => {
    let cmp = 0;
    if (field === 'seat') {
      cmp = getSeatNo(a) - getSeatNo(b);
    } else if (field === 'nim') {
      cmp = a.nim.localeCompare(b.nim, 'id', { numeric: true, sensitivity: 'base' });
    } else {
      cmp = a.name.localeCompare(b.name, 'id', { sensitivity: 'base' });
    }
    if (cmp !== 0) return cmp * dir;
    return (getSeatNo(a) - getSeatNo(b)) * dir;
  });
}
