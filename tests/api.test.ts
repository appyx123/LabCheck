import { describe, it, expect, beforeEach } from 'vitest';
import { createApp } from '../server/app';
import { createNodeDb } from '../server/db/node';
import { calcAverage, calcModuleScore, pointsPerTask } from '../server/lib/scoring';
import { nextSortState, sortByStudentField } from '../src/lib/sort';
import { buildClassTasksDetailCsv } from '../src/lib/spreadsheet';

function extractCookie(res: Response): string {
  const raw = res.headers.get('set-cookie') || '';
  return raw.split(';')[0] || '';
}

describe('Scoring helpers (PRD FR-MOD-02 — Ceiling / Integer Only)', () => {
  it('calculates rounded-up integer weights and scores without decimals', () => {
    expect(pointsPerTask(4)).toBe(25);
    expect(pointsPerTask(6)).toBe(17);
    expect(pointsPerTask(8)).toBe(13);

    expect(calcModuleScore(0, 4)).toBe(0);
    expect(calcModuleScore(3, 4)).toBe(75);
    expect(calcModuleScore(1, 6)).toBe(17);
    expect(calcModuleScore(4, 6)).toBe(67);
    expect(calcModuleScore(6, 6)).toBe(100);
    expect(calcAverage([75, 100])).toBe(88);
    expect(calcAverage([25, 0])).toBe(13);
  });
});

describe('Student sort helpers (Meja / NIM / Nama · Asc / Desc)', () => {
  const sample = [
    { id: 's1', seat: 1, nim: '13020230002', name: 'Citra' },
    { id: 's2', seat: 2, nim: '13020230010', name: 'Alya' },
    { id: 's3', seat: 3, nim: '13020230001', name: 'Budi' },
  ];

  it('sorts by seat, nim (numeric-aware), and name in asc and desc order', () => {
    expect(sortByStudentField(sample, (s) => s.seat, 'seat', 'asc').map((s) => s.seat)).toEqual([
      1, 2, 3,
    ]);
    expect(sortByStudentField(sample, (s) => s.seat, 'seat', 'desc').map((s) => s.seat)).toEqual([
      3, 2, 1,
    ]);

    expect(sortByStudentField(sample, (s) => s.seat, 'nim', 'asc').map((s) => s.nim)).toEqual([
      '13020230001',
      '13020230002',
      '13020230010',
    ]);
    expect(sortByStudentField(sample, (s) => s.seat, 'nim', 'desc').map((s) => s.nim)).toEqual([
      '13020230010',
      '13020230002',
      '13020230001',
    ]);

    expect(sortByStudentField(sample, (s) => s.seat, 'name', 'asc').map((s) => s.name)).toEqual([
      'Alya',
      'Budi',
      'Citra',
    ]);
    expect(sortByStudentField(sample, (s) => s.seat, 'name', 'desc').map((s) => s.name)).toEqual([
      'Citra',
      'Budi',
      'Alya',
    ]);

    expect(nextSortState({ field: 'seat', direction: 'asc' }, 'seat')).toEqual({
      field: 'seat',
      direction: 'desc',
    });
    expect(nextSortState({ field: 'seat', direction: 'desc' }, 'name')).toEqual({
      field: 'name',
      direction: 'asc',
    });
  });
});

describe('LabCheck Full API (Auth, Isolation, Manual + ICLabs Sync, Board, Recap)', () => {
  let app: ReturnType<typeof createApp>;
  let mockFetch: typeof fetch;

  beforeEach(async () => {
    const { db } = await createNodeDb(':memory:');

    // Mock backend ICLabs API matching rekap-peserta.mjs endpoints
    mockFetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.endsWith('/auth/login') && init?.method === 'POST') {
        const body = JSON.parse(String(init.body || '{}'));
        if (body.identitas === 'asisten@umi.ac.id' && body.password === 'rahasia') {
          return new Response(JSON.stringify({ data: { token: 'iclabs-token-xyz' } }), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          });
        }
        return new Response(JSON.stringify({ message: 'Kredensial ICLabs salah' }), {
          status: 401,
          headers: { 'Content-Type': 'application/json' },
        });
      }

      if (url.includes('/praktikum/kelas?') && init?.headers) {
        return new Response(
          JSON.stringify({
            data: [
              {
                id_kelas_kuliah: 101,
                mata_kuliah: { kode: 'IF201', nama: 'Jaringan Komputer' },
                kelompok: { kode: 'A' },
                jumlah_peserta: 2,
              },
              {
                id_kelas_kuliah: 102,
                mata_kuliah: { kode: 'IF201', nama: 'Jaringan Komputer' },
                kelompok: { kode: 'B' },
                jumlah_peserta: 1,
              },
            ],
            meta: { last_page: 1 },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }

      if (url.endsWith('/praktikum/kelas/101')) {
        return new Response(
          JSON.stringify({
            data: {
              peserta: [
                { nim: '13020230001', nama: 'Ahmad Fauzi', status: 'AKTIF' },
                { nim: '13020230002', nama: 'Budi Santoso', status: 'AKTIF' },
              ],
            },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }

      return new Response(JSON.stringify({ message: 'Not found' }), { status: 404 });
    }) as typeof fetch;

    app = createApp({
      dbFactory: () => db,
      fetchFn: mockFetch,
      defaultJwtSecret: 'test-secret-key-for-labcheck-unit-tests-123456',
      defaultIclabsBaseUrl: 'https://iclabs.mock/api/v1',
    });
  });

  async function registerUser(name: string, email: string, password = 'password123') {
    const res = await app.request('/api/auth/register', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name, email, password }),
    });
    expect(res.status).toBe(201);
    return {
      cookie: extractCookie(res),
      body: (await res.json()) as { user: { id: string; name: string; email: string } },
    };
  }

  it('registers, logs in, checks /me, and isolates workspaces between assistants', async () => {
    const u1 = await registerUser('Asisten Satu', 'satu@lab.ac.id');
    const u2 = await registerUser('Asisten Dua', 'dua@lab.ac.id');

    const meRes = await app.request('/api/auth/me', { headers: { Cookie: u1.cookie } });
    expect(meRes.status).toBe(200);
    expect((await meRes.json()).user.email).toBe('satu@lab.ac.id');

    // User 1 creates a manual class
    const clsRes = await app.request('/api/classes', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: u1.cookie },
      body: JSON.stringify({ title: 'Pemrograman Web — Kelas A' }),
    });
    expect(clsRes.status).toBe(201);
    const createdClass = (await clsRes.json()).class;

    // User 2 cannot access User 1's class
    const forbiddenRes = await app.request(`/api/classes/${createdClass.id}`, {
      headers: { Cookie: u2.cookie },
    });
    expect(forbiddenRes.status).toBe(404);
  });

  it('syncs classes & participants directly from ICLabs and preserves completions on re-sync', async () => {
    const u1 = await registerUser('Asisten ICLabs', 'rafli@lab.ac.id');

    // 1. Preview ICLabs classes
    const prevRes = await app.request('/api/iclabs/preview', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: u1.cookie },
      body: JSON.stringify({ identitas: 'asisten@umi.ac.id', password: 'rahasia' }),
    });
    expect(prevRes.status).toBe(200);
    const preview = await prevRes.json();
    expect(preview.classes).toHaveLength(2);
    expect(preview.classes[0].externalClassId).toBe('101');
    expect(preview.classes[0].alreadySynced).toBe(false);

    // 2. Sync class 101
    const syncRes = await app.request('/api/iclabs/sync', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: u1.cookie },
      body: JSON.stringify({
        iclabsToken: preview.iclabsToken,
        classes: [
          {
            externalClassId: '101',
            title: preview.classes[0].suggestedTitle,
            courseCode: 'IF201',
            groupName: 'A',
          },
        ],
      }),
    });
    expect(syncRes.status).toBe(200);
    const syncData = await syncRes.json();
    expect(syncData.summary.classesCreated).toBe(1);
    expect(syncData.summary.studentsInserted).toBe(2);
    const classId = syncData.syncedClasses[0].id;

    // 3. Create module & check a task for student 1
    const modRes = await app.request(`/api/classes/${classId}/modules`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: u1.cookie },
      body: JSON.stringify({ title: 'Modul 1: Subnetting', taskCount: 4 }),
    });
    const modId = (await modRes.json()).module.id;

    const boardRes1 = await app.request(`/api/modules/${modId}/board`, {
      headers: { Cookie: u1.cookie },
    });
    const board1 = await boardRes1.json();
    expect(board1.students).toHaveLength(2);
    const stu1 = board1.students[0];

    await app.request(`/api/modules/${modId}/toggle`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: u1.cookie },
      body: JSON.stringify({ studentId: stu1.id, taskNumber: 1, completed: true }),
    });

    // 4. Re-sync class 101 -> should update class, NOT delete completions
    const resyncRes = await app.request('/api/iclabs/sync', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: u1.cookie },
      body: JSON.stringify({
        identitas: 'asisten@umi.ac.id',
        password: 'rahasia',
        classes: [{ externalClassId: '101', title: 'IF201 — Jaringan Komputer (A)' }],
      }),
    });
    expect(resyncRes.status).toBe(200);
    const resyncData = await resyncRes.json();
    expect(resyncData.summary.classesUpdated).toBe(1);
    expect(resyncData.summary.studentsInserted).toBe(0);

    const boardRes2 = await app.request(`/api/modules/${modId}/board`, {
      headers: { Cookie: u1.cookie },
    });
    const board2 = await boardRes2.json();
    expect(board2.completions[stu1.id]).toEqual([1]);
  });

  it('handles manual import, idempotent toggle, taskCount shrink pruning, and recaps', async () => {
    const u = await registerUser('Asisten Manual', 'manual@lab.ac.id');

    const clsRes = await app.request('/api/classes', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: u.cookie },
      body: JSON.stringify({ title: 'Basis Data — Kelas B' }),
    });
    const classId = (await clsRes.json()).class.id;

    // Import students with a duplicate NIM
    const impRes = await app.request(`/api/classes/${classId}/students/import`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: u.cookie },
      body: JSON.stringify({
        students: [
          { nim: '001', name: 'Alya' },
          { nim: '002', name: 'Bima' },
          { nim: '001', name: 'Alya Rahma' },
        ],
      }),
    });
    expect(impRes.status).toBe(200);
    const impData = await impRes.json();
    expect(impData.inserted).toBe(2);

    // Module 1 (6 tasks, with date) & Module 2 (4 tasks)
    const m1 = (
      await (
        await app.request(`/api/classes/${classId}/modules`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Cookie: u.cookie },
          body: JSON.stringify({ title: 'Modul 1', taskCount: 6, moduleDate: '2026-11-23' }),
        })
      ).json()
    ).module;
    expect(m1.moduleDate).toBe('2026-11-23');

    const m2 = (
      await (
        await app.request(`/api/classes/${classId}/modules`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Cookie: u.cookie },
          body: JSON.stringify({ title: 'Modul 2', taskCount: 4 }),
        })
      ).json()
    ).module;
    expect(m2.moduleDate).toBeNull();

    const stuList = (
      await (
        await app.request(`/api/classes/${classId}/students`, { headers: { Cookie: u.cookie } })
      ).json()
    ).students;
    const alya = stuList.find((s: { nim: string }) => s.nim === '001');
    const bima = stuList.find((s: { nim: string }) => s.nim === '002');

    // Complete all 6 tasks for Alya in Modul 1, then shrink Modul 1 to 4 tasks
    await app.request(`/api/modules/${m1.id}/complete-all`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: u.cookie },
      body: JSON.stringify({ studentId: alya.id, completed: true }),
    });

    // Idempotent duplicate toggle for Bima task 1 & task 5
    await app.request(`/api/modules/${m1.id}/toggle`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: u.cookie },
      body: JSON.stringify({ studentId: bima.id, taskNumber: 1, completed: true }),
    });
    await app.request(`/api/modules/${m1.id}/toggle`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: u.cookie },
      body: JSON.stringify({ studentId: bima.id, taskNumber: 1, completed: true }),
    });
    await app.request(`/api/modules/${m1.id}/toggle`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: u.cookie },
      body: JSON.stringify({ studentId: bima.id, taskNumber: 5, completed: true }),
    });

    // Shrink Modul 1 from 6 tasks to 4 tasks -> task 5 & 6 pruned, update moduleDate!
    const patchRes = await app.request(`/api/modules/${m1.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Cookie: u.cookie },
      body: JSON.stringify({ taskCount: 4, moduleDate: '2026-11-24' }),
    });
    expect(patchRes.status).toBe(200);
    expect((await patchRes.json()).module.moduleDate).toBe('2026-11-24');

    // Module 1 recap: Alya 4/4 (100), Bima 1/4 (25) -> avg ceil(62.5) = 63
    const modRecap = await (
      await app.request(`/api/modules/${m1.id}/recap`, { headers: { Cookie: u.cookie } })
    ).json();
    expect(modRecap.module.moduleDate).toBe('2026-11-24');
    expect(modRecap.summary.completedAllCount).toBe(1);
    expect(modRecap.summary.averageScore).toBe(63);
    expect(modRecap.students.find((s: { nim: string }) => s.nim === '002').score).toBe(25);

    // Module 2: Alya 2/4 (50)
    await app.request(`/api/modules/${m2.id}/toggle`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: u.cookie },
      body: JSON.stringify({ studentId: alya.id, taskNumber: 1, completed: true }),
    });
    await app.request(`/api/modules/${m2.id}/toggle`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: u.cookie },
      body: JSON.stringify({ studentId: alya.id, taskNumber: 2, completed: true }),
    });

    // Class recap: Alya avg(100, 50) = 75, Bima avg(25, 0) = ceil(12.5) = 13 -> class avg ceil(44) = 44
    const clsRecap = await (
      await app.request(`/api/classes/${classId}/recap`, { headers: { Cookie: u.cookie } })
    ).json();
    const alyaRecap = clsRecap.students.find((s: { nim: string }) => s.nim === '001');
    const bimaRecap = clsRecap.students.find((s: { nim: string }) => s.nim === '002');
    expect(alyaRecap.finalScore).toBe(75);
    expect(bimaRecap.finalScore).toBe(13);
    expect(clsRecap.summary.classAverage).toBe(44);

    // completedTasksByModule includes exact per-task arrays (pruned after taskCount shrink)
    expect(alyaRecap.completedTasksByModule[m1.id]).toEqual([1, 2, 3, 4]);
    expect(alyaRecap.completedTasksByModule[m2.id]).toEqual([1, 2]);
    expect(bimaRecap.completedTasksByModule[m1.id]).toEqual([1]);
    expect(bimaRecap.completedTasksByModule[m2.id]).toEqual([]);

    // Detailed per-course tasks CSV export (Selesai / Tidak per T1..Tn across all modules)
    const detailCsvLines = buildClassTasksDetailCsv(clsRecap).trim().split('\r\n');
    expect(detailCsvLines[0]).toBe(
      'No;NIM;Nama;Modul 1 - T1;Modul 1 - T2;Modul 1 - T3;Modul 1 - T4;Modul 1 - Nilai;Modul 2 - T1;Modul 2 - T2;Modul 2 - T3;Modul 2 - T4;Modul 2 - Nilai;Total Selesai;Nilai Akhir'
    );
    expect(detailCsvLines[1]).toBe(
      '1;001;Alya Rahma;Selesai;Selesai;Selesai;Selesai;100;Selesai;Selesai;Tidak;Tidak;50;6/8;75'
    );
    expect(detailCsvLines[2]).toBe(
      '2;002;Bima;Selesai;Tidak;Tidak;Tidak;25;Tidak;Tidak;Tidak;Tidak;0;1/8;13'
    );
  });

  it('handles large bulk student insert (>80) and batch update (>50) cleanly', async () => {
    const u = await registerUser('Asisten Bulk', 'bulk@lab.ac.id');
    const clsRes = await app.request('/api/classes', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: u.cookie },
      body: JSON.stringify({ title: 'Algoritma — Kelas Besar' }),
    });
    const classId = (await clsRes.json()).class.id;

    // Insert 120 students (crosses 80-row insert chunk boundary)
    const initialBatch = Array.from({ length: 120 }, (_, i) => ({
      nim: `1302024${String(i + 1).padStart(4, '0')}`,
      name: `Mahasiswa ${i + 1}`,
      status: 'AKTIF',
    }));
    const imp1 = await app.request(`/api/classes/${classId}/students/import`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: u.cookie },
      body: JSON.stringify({ students: initialBatch }),
    });
    expect(imp1.status).toBe(200);
    expect(await imp1.json()).toEqual({ inserted: 120, updated: 0, total: 120 });

    // Update 60 existing students (crosses 50-statement batch boundary) + insert 10 new
    const secondBatch = [
      ...Array.from({ length: 60 }, (_, i) => ({
        nim: `1302024${String(i + 1).padStart(4, '0')}`,
        name: `Mahasiswa Baru ${i + 1}`,
        status: 'AKTIF',
      })),
      ...Array.from({ length: 10 }, (_, i) => ({
        nim: `1302024${String(121 + i).padStart(4, '0')}`,
        name: `Mahasiswa ${121 + i}`,
        status: 'AKTIF',
      })),
    ];
    const imp2 = await app.request(`/api/classes/${classId}/students/import`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: u.cookie },
      body: JSON.stringify({ students: secondBatch }),
    });
    expect(imp2.status).toBe(200);
    expect(await imp2.json()).toEqual({ inserted: 10, updated: 60, total: 70 });

    const listRes = await app.request(`/api/classes/${classId}/students`, {
      headers: { Cookie: u.cookie },
    });
    const listData = await listRes.json();
    expect(listData.students).toHaveLength(130);
    expect(listData.students[0].name).toBe('Mahasiswa Baru 1');
  });

  it('auto-shares ICLabs class by externalClassId across assistants and syncs modules & completions', async () => {
    const u1 = await registerUser('Asisten Satu', 'asisten1@lab.ac.id');
    const u2 = await registerUser('Asisten Dua', 'asisten2@lab.ac.id');

    // User 1 syncs ICLabs class #101
    const sync1Res = await app.request('/api/iclabs/sync', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: u1.cookie },
      body: JSON.stringify({
        identitas: 'asisten@umi.ac.id',
        password: 'rahasia',
        classes: [
          {
            externalClassId: '101',
            title: 'IF201 — Jaringan Komputer (A)',
            courseCode: 'IF201',
            groupName: 'A',
          },
        ],
      }),
    });
    expect(sync1Res.status).toBe(200);
    const sync1 = await sync1Res.json();
    expect(sync1.summary.classesCreated).toBe(1);
    expect(sync1.summary.classesJoined).toBe(0);
    const sharedClassId = sync1.syncedClasses[0].id;
    const sharedSyncCode = sync1.syncedClasses[0].syncCode;
    expect(sharedSyncCode).toMatch(/^LC-[A-Z0-9]{6}$/);

    // User 1 creates Modul 1 & checks task 1 for student 1
    const mod1 = (
      await (
        await app.request(`/api/classes/${sharedClassId}/modules`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Cookie: u1.cookie },
          body: JSON.stringify({ title: 'Modul 1: Routing', taskCount: 4 }),
        })
      ).json()
    ).module;

    const board1 = await (
      await app.request(`/api/modules/${mod1.id}/board`, { headers: { Cookie: u1.cookie } })
    ).json();
    const stu1 = board1.students[0];

    await app.request(`/api/modules/${mod1.id}/toggle`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: u1.cookie },
      body: JSON.stringify({ studentId: stu1.id, taskNumber: 1, completed: true }),
    });

    // User 2 previews ICLabs -> sees class 101 marked sharedExisting=true
    const prev2 = await (
      await app.request('/api/iclabs/preview', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: u2.cookie },
        body: JSON.stringify({ identitas: 'asisten@umi.ac.id', password: 'rahasia' }),
      })
    ).json();
    expect(prev2.classes[0].alreadySynced).toBe(false);
    expect(prev2.classes[0].sharedExisting).toBe(true);

    // User 2 syncs class #101 -> automatically joins the same shared class
    const sync2Res = await app.request('/api/iclabs/sync', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: u2.cookie },
      body: JSON.stringify({
        iclabsToken: prev2.iclabsToken,
        classes: [
          {
            externalClassId: '101',
            title: 'IF201 — Jaringan Komputer (A)',
            courseCode: 'IF201',
            groupName: 'A',
          },
        ],
      }),
    });
    expect(sync2Res.status).toBe(200);
    const sync2 = await sync2Res.json();
    expect(sync2.summary.classesCreated).toBe(0);
    expect(sync2.summary.classesJoined).toBe(1);
    expect(sync2.syncedClasses[0].id).toBe(sharedClassId);
    expect(sync2.syncedClasses[0].syncCode).toBe(sharedSyncCode);
    expect(sync2.syncedClasses[0].joined).toBe(true);

    // Both assistants see memberCount = 2 and the same task completions
    const cls2Res = await app.request(`/api/classes/${sharedClassId}`, {
      headers: { Cookie: u2.cookie },
    });
    expect(cls2Res.status).toBe(200);
    const cls2 = await cls2Res.json();
    expect(cls2.class.role).toBe('member');
    expect(cls2.class.memberCount).toBe(2);

    // User 2 toggles task 2 -> User 1 sees [1, 2]
    const toggle2Res = await app.request(`/api/modules/${mod1.id}/toggle`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: u2.cookie },
      body: JSON.stringify({ studentId: stu1.id, taskNumber: 2, completed: true }),
    });
    expect(toggle2Res.status).toBe(200);

    const boardU1 = await (
      await app.request(`/api/modules/${mod1.id}/board`, { headers: { Cookie: u1.cookie } })
    ).json();
    expect(boardU1.completions[stu1.id]).toEqual([1, 2]);
  });

  it('supports joining classes by syncCode, idempotency, and owner vs member delete/leave rules', async () => {
    const owner = await registerUser('Owner Kelas', 'owner@lab.ac.id');
    const member = await registerUser('Member Kelas', 'member@lab.ac.id');
    const outsider = await registerUser('Outsider', 'outsider@lab.ac.id');

    const createRes = await app.request('/api/classes', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: owner.cookie },
      body: JSON.stringify({ title: 'Struktur Data — Kelas C' }),
    });
    expect(createRes.status).toBe(201);
    const created = (await createRes.json()).class;
    expect(created.syncCode).toMatch(/^LC-[A-Z0-9]{6}$/);
    expect(created.role).toBe('owner');
    expect(created.memberCount).toBe(1);

    // Invalid code returns 404
    const badJoin = await app.request('/api/classes/join', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: member.cookie },
      body: JSON.stringify({ code: 'LC-000000' }),
    });
    expect(badJoin.status).toBe(404);

    // Join using lowercase 6-char suffix without LC- prefix
    const rawSuffix = created.syncCode.replace(/^LC-/, '').toLowerCase();
    const joinRes = await app.request('/api/classes/join', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: member.cookie },
      body: JSON.stringify({ code: rawSuffix }),
    });
    expect(joinRes.status).toBe(200);
    const joinData = await joinRes.json();
    expect(joinData.joined).toBe(true);
    expect(joinData.alreadyMember).toBe(false);
    expect(joinData.class.id).toBe(created.id);
    expect(joinData.class.role).toBe('member');
    expect(joinData.class.memberCount).toBe(2);

    // Re-joining is idempotent
    const rejoinRes = await app.request('/api/classes/join', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: member.cookie },
      body: JSON.stringify({ code: created.syncCode }),
    });
    expect(rejoinRes.status).toBe(200);
    expect((await rejoinRes.json()).alreadyMember).toBe(true);

    // Outsider is still isolated
    const outsiderRes = await app.request(`/api/classes/${created.id}`, {
      headers: { Cookie: outsider.cookie },
    });
    expect(outsiderRes.status).toBe(404);

    // Member cannot permanently delete owner's class
    const memberDelRes = await app.request(`/api/classes/${created.id}`, {
      method: 'DELETE',
      headers: { Cookie: member.cookie },
    });
    expect(memberDelRes.status).toBe(403);

    // Owner cannot leave without deleting
    const ownerLeaveRes = await app.request(`/api/classes/${created.id}/leave`, {
      method: 'POST',
      headers: { Cookie: owner.cookie },
    });
    expect(ownerLeaveRes.status).toBe(400);

    // Member leaves -> loses access, but owner's class stays intact
    const memberLeaveRes = await app.request(`/api/classes/${created.id}/leave`, {
      method: 'POST',
      headers: { Cookie: member.cookie },
    });
    expect(memberLeaveRes.status).toBe(200);

    const afterLeaveMember = await app.request(`/api/classes/${created.id}`, {
      headers: { Cookie: member.cookie },
    });
    expect(afterLeaveMember.status).toBe(404);

    const afterLeaveOwner = await app.request(`/api/classes/${created.id}`, {
      headers: { Cookie: owner.cookie },
    });
    expect(afterLeaveOwner.status).toBe(200);
    expect((await afterLeaveOwner.json()).class.memberCount).toBe(1);

    // Owner deletes permanently
    const ownerDelRes = await app.request(`/api/classes/${created.id}`, {
      method: 'DELETE',
      headers: { Cookie: owner.cookie },
    });
    expect(ownerDelRes.status).toBe(200);
  });

  it('migrates legacy database without sync_code or class_members while preserving all data', async () => {
    const { createClient } = await import('@libsql/client');
    const { ensureSchema, wrapClient } = await import('../server/db/client');
    const { hashPassword } = await import('../server/lib/crypto');

    const client = createClient({ url: ':memory:' });
    const now = Date.now();
    const passHash = await hashPassword('password123');

    // Simulate legacy schema before shared classes
    await client.execute(`CREATE TABLE users (
      id TEXT PRIMARY KEY NOT NULL,
      name TEXT NOT NULL,
      email TEXT NOT NULL UNIQUE,
      password_hash TEXT NOT NULL,
      created_at INTEGER NOT NULL
    )`);
    await client.execute(`CREATE TABLE classes (
      id TEXT PRIMARY KEY NOT NULL,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      title TEXT NOT NULL,
      description TEXT,
      source TEXT NOT NULL DEFAULT 'manual',
      external_class_id TEXT,
      course_code TEXT,
      group_name TEXT,
      last_synced_at INTEGER,
      created_at INTEGER NOT NULL
    )`);
    await client.execute(`CREATE TABLE students (
      id TEXT PRIMARY KEY NOT NULL,
      class_id TEXT NOT NULL REFERENCES classes(id) ON DELETE CASCADE,
      nim TEXT NOT NULL,
      name TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'AKTIF',
      created_at INTEGER NOT NULL
    )`);
    await client.execute(`CREATE TABLE modules (
      id TEXT PRIMARY KEY NOT NULL,
      class_id TEXT NOT NULL REFERENCES classes(id) ON DELETE CASCADE,
      title TEXT NOT NULL,
      task_count INTEGER NOT NULL,
      order_index INTEGER NOT NULL DEFAULT 1,
      created_at INTEGER NOT NULL
    )`);
    await client.execute(`CREATE TABLE task_completions (
      id TEXT PRIMARY KEY NOT NULL,
      module_id TEXT NOT NULL REFERENCES modules(id) ON DELETE CASCADE,
      student_id TEXT NOT NULL REFERENCES students(id) ON DELETE CASCADE,
      task_number INTEGER NOT NULL,
      completed_at INTEGER NOT NULL
    )`);

    await client.execute({
      sql: `INSERT INTO users (id, name, email, password_hash, created_at) VALUES (?, ?, ?, ?, ?)`,
      args: ['u-legacy', 'Legacy Asisten', 'legacy@lab.ac.id', passHash, now],
    });
    await client.execute({
      sql: `INSERT INTO classes (id, user_id, title, source, external_class_id, created_at) VALUES (?, ?, ?, 'iclabs', '241', ?)`,
      args: ['c-legacy', 'u-legacy', '130304RP4 — Jaringan Komputer (TI_JARKOM-1)', now],
    });
    await client.execute({
      sql: `INSERT INTO students (id, class_id, nim, name, status, created_at) VALUES (?, ?, '13020230099', 'Praktikan Lama', 'AKTIF', ?)`,
      args: ['s-legacy', 'c-legacy', now],
    });
    await client.execute({
      sql: `INSERT INTO modules (id, class_id, title, task_count, order_index, created_at) VALUES (?, ?, 'Modul Lama', 4, 1, ?)`,
      args: ['m-legacy', 'c-legacy', now],
    });
    await client.execute({
      sql: `INSERT INTO task_completions (id, module_id, student_id, task_number, completed_at) VALUES (?, ?, ?, 1, ?)`,
      args: ['tc-legacy', 'm-legacy', 's-legacy', now],
    });

    const report = await ensureSchema(client);
    expect(report.addedSyncCode).toBe(true);
    expect(report.backfilledSyncCodes).toBe(1);
    expect(report.backfilledMembers).toBe(1);

    // Running migration a second time is completely idempotent
    const report2 = await ensureSchema(client);
    expect(report2.addedSyncCode).toBe(false);
    expect(report2.backfilledSyncCodes).toBe(0);
    expect(report2.backfilledMembers).toBe(0);

    const legacyApp = createApp({
      dbFactory: () => wrapClient(client),
      defaultJwtSecret: 'test-secret-key-for-labcheck-unit-tests-123456',
    });

    const loginRes = await legacyApp.request('/api/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'legacy@lab.ac.id', password: 'password123' }),
    });
    expect(loginRes.status).toBe(200);
    const cookie = extractCookie(loginRes);

    const classesRes = await legacyApp.request('/api/classes', { headers: { Cookie: cookie } });
    expect(classesRes.status).toBe(200);
    const list = (await classesRes.json()).classes;
    expect(list).toHaveLength(1);
    expect(list[0].id).toBe('c-legacy');
    expect(list[0].syncCode).toMatch(/^LC-[A-Z0-9]{6}$/);
    expect(list[0].role).toBe('owner');
    expect(list[0].studentCount).toBe(1);
    expect(list[0].moduleCount).toBe(1);

    const boardRes = await legacyApp.request('/api/modules/m-legacy/board', {
      headers: { Cookie: cookie },
    });
    expect(boardRes.status).toBe(200);
    expect((await boardRes.json()).completions['s-legacy']).toEqual([1]);
  });

  it('prevents duplicate ICLabs classes on concurrent sync, returns 409 on parallel NIM insert, and supports board ETag 304', async () => {
    const u1 = await registerUser('Concurrent Satu', 'conc1@lab.ac.id');
    const u2 = await registerUser('Concurrent Dua', 'conc2@lab.ac.id');

    const syncPayload = JSON.stringify({
      identitas: 'asisten@umi.ac.id',
      password: 'rahasia',
      classes: [
        {
          externalClassId: '101',
          title: 'IF201 — Jaringan Komputer (A)',
          courseCode: 'IF201',
          groupName: 'A',
        },
      ],
    });

    // Fire two ICLabs syncs for the exact same externalClassId concurrently
    const [r1, r2] = await Promise.all([
      app.request('/api/iclabs/sync', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: u1.cookie },
        body: syncPayload,
      }),
      app.request('/api/iclabs/sync', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: u2.cookie },
        body: syncPayload,
      }),
    ]);

    expect(r1.status).toBe(200);
    expect(r2.status).toBe(200);
    const d1 = await r1.json();
    const d2 = await r2.json();
    expect(d1.syncedClasses[0].id).toBe(d2.syncedClasses[0].id);
    const classId = d1.syncedClasses[0].id;

    // Parallel duplicate student creation returns one 201 and one 409 (never 500)
    const stuPayload = JSON.stringify({ nim: '13020239999', name: 'Concurrent Student' });
    const [s1, s2] = await Promise.all([
      app.request(`/api/classes/${classId}/students`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: u1.cookie },
        body: stuPayload,
      }),
      app.request(`/api/classes/${classId}/students`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: u2.cookie },
        body: stuPayload,
      }),
    ]);
    expect([s1.status, s2.status].sort()).toEqual([201, 409]);

    // Create module & verify GET /api/classes/:id returns module stats directly
    const modRes = await app.request(`/api/classes/${classId}/modules`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: u1.cookie },
      body: JSON.stringify({ title: 'Modul ETag', taskCount: 4 }),
    });
    const modId = (await modRes.json()).module.id;

    // First board fetch returns 200 + ETag + memberCount = 2
    const b1 = await app.request(`/api/modules/${modId}/board`, {
      headers: { Cookie: u1.cookie },
    });
    expect(b1.status).toBe(200);
    const etag1 = b1.headers.get('etag');
    expect(etag1).toBeTruthy();
    const b1Data = await b1.json();
    expect(b1Data.class.memberCount).toBe(2);

    // Conditional fetch with matching ETag returns 304 Not Modified
    const b304 = await app.request(`/api/modules/${modId}/board`, {
      headers: { Cookie: u1.cookie, 'If-None-Match': etag1! },
    });
    expect(b304.status).toBe(304);

    // Toggle task -> ETag changes -> conditional fetch with old ETag returns 200
    const studentId = b1Data.students[0].id;
    const toggleRes = await app.request(`/api/modules/${modId}/toggle`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: u2.cookie },
      body: JSON.stringify({ studentId, taskNumber: 1, completed: true }),
    });
    expect(toggleRes.status).toBe(200);

    const b2 = await app.request(`/api/modules/${modId}/board`, {
      headers: { Cookie: u1.cookie, 'If-None-Match': etag1! },
    });
    expect(b2.status).toBe(200);
    expect(b2.headers.get('etag')).not.toBe(etag1);
    expect((await b2.json()).completions[studentId]).toEqual([1]);

    // GET /api/classes/:id returns module averageScore & studentCount directly
    const clsDetail = await (
      await app.request(`/api/classes/${classId}`, { headers: { Cookie: u1.cookie } })
    ).json();
    expect(clsDetail.modules[0].studentCount).toBe(3);
    expect(clsDetail.modules[0].averageScore).toBeGreaterThan(0);
  });

  it('supports Laporan Praktikum CRUD, idempotent 1-tap toggle, ETag 304, shared access, and recaps', async () => {
    const owner = await registerUser('Owner Laporan', 'rep-owner@lab.ac.id');
    const member = await registerUser('Member Laporan', 'rep-member@lab.ac.id');
    const outsider = await registerUser('Outsider Laporan', 'rep-out@lab.ac.id');

    // Sync class 101 from ICLabs (2 students)
    const syncRes = await app.request('/api/iclabs/sync', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: owner.cookie },
      body: JSON.stringify({
        identitas: 'asisten@umi.ac.id',
        password: 'rahasia',
        classes: [{ externalClassId: '101', title: 'IF201 — Jaringan Komputer (A)' }],
      }),
    });
    const synced = await syncRes.json();
    const classId = synced.syncedClasses[0].id;
    const syncCode = synced.syncedClasses[0].syncCode;

    // Member joins class
    await app.request('/api/classes/join', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: member.cookie },
      body: JSON.stringify({ code: syncCode }),
    });

    // Create 2 reports
    const r1Res = await app.request(`/api/classes/${classId}/reports`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: owner.cookie },
      body: JSON.stringify({ title: 'Laporan 1: Subnetting', reportDate: '2026-11-30' }),
    });
    expect(r1Res.status).toBe(201);
    const r1 = (await r1Res.json()).report;
    expect(r1.reportDate).toBe('2026-11-30');

    const r2Res = await app.request(`/api/classes/${classId}/reports`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: member.cookie },
      body: JSON.stringify({ title: 'Laporan 2: Routing' }),
    });
    expect(r2Res.status).toBe(201);
    const r2 = (await r2Res.json()).report;
    expect(r2.reportDate).toBeNull();

    // Outsider cannot access report board
    const outBoard = await app.request(`/api/reports/${r1.id}/board`, {
      headers: { Cookie: outsider.cookie },
    });
    expect(outBoard.status).toBe(404);

    // Fetch board + ETag 304
    const b1 = await app.request(`/api/reports/${r1.id}/board`, {
      headers: { Cookie: owner.cookie },
    });
    expect(b1.status).toBe(200);
    const etag1 = b1.headers.get('etag');
    expect(etag1).toBeTruthy();
    const b1Data = await b1.json();
    expect(b1Data.students).toHaveLength(2);
    expect(b1Data.submittedStudentIds).toEqual([]);

    const b304 = await app.request(`/api/reports/${r1.id}/board`, {
      headers: { Cookie: owner.cookie, 'If-None-Match': etag1! },
    });
    expect(b304.status).toBe(304);

    // Member toggles student 1 ON twice (idempotent)
    const stu1 = b1Data.students[0];
    const stu2 = b1Data.students[1];
    for (let i = 0; i < 2; i += 1) {
      const tRes = await app.request(`/api/reports/${r1.id}/toggle`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: member.cookie },
        body: JSON.stringify({ studentId: stu1.id, completed: true }),
      });
      expect(tRes.status).toBe(200);
    }

    // ETag changed and owner sees submittedStudentIds = [stu1.id]
    const b2 = await app.request(`/api/reports/${r1.id}/board`, {
      headers: { Cookie: owner.cookie, 'If-None-Match': etag1! },
    });
    expect(b2.status).toBe(200);
    expect(b2.headers.get('etag')).not.toBe(etag1);
    expect((await b2.json()).submittedStudentIds).toEqual([stu1.id]);

    // Update report 1 title & date
    const patchRes = await app.request(`/api/reports/${r1.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Cookie: owner.cookie },
      body: JSON.stringify({ title: 'Laporan 1: Subnetting Revisi', reportDate: '2026-12-01' }),
    });
    expect(patchRes.status).toBe(200);
    expect((await patchRes.json()).report.reportDate).toBe('2026-12-01');

    // Toggle stu1 ON for report 2 as well -> stu1 has 2/2 (100), stu2 has 0/2 (0)
    await app.request(`/api/reports/${r2.id}/toggle`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: owner.cookie },
      body: JSON.stringify({ studentId: stu1.id, completed: true }),
    });

    // Single report recap
    const repRecap = await (
      await app.request(`/api/reports/${r1.id}/recap`, { headers: { Cookie: owner.cookie } })
    ).json();
    expect(repRecap.summary).toEqual({
      totalStudents: 2,
      submittedCount: 1,
      pendingCount: 1,
      percentage: 50,
    });
    expect(repRecap.students.find((s: { studentId: string }) => s.studentId === stu1.id).score).toBe(
      100
    );
    expect(repRecap.students.find((s: { studentId: string }) => s.studentId === stu2.id).score).toBe(
      0
    );

    // Class-wide reports recap
    const clsRepRecap = await (
      await app.request(`/api/classes/${classId}/reports-recap`, {
        headers: { Cookie: owner.cookie },
      })
    ).json();
    expect(clsRepRecap.summary).toEqual({
      totalStudents: 2,
      totalReports: 2,
      classAverage: 50,
    });
    expect(
      clsRepRecap.students.find((s: { studentId: string }) => s.studentId === stu1.id).finalScore
    ).toBe(100);
    expect(
      clsRepRecap.students.find((s: { studentId: string }) => s.studentId === stu2.id).finalScore
    ).toBe(0);

    // Re-sync ICLabs preserves report submissions
    await app.request('/api/iclabs/sync', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: owner.cookie },
      body: JSON.stringify({
        identitas: 'asisten@umi.ac.id',
        password: 'rahasia',
        classes: [{ externalClassId: '101', title: 'IF201 — Jaringan Komputer (A)' }],
      }),
    });
    const afterResync = await (
      await app.request(`/api/reports/${r1.id}/board`, { headers: { Cookie: owner.cookie } })
    ).json();
    expect(afterResync.submittedStudentIds).toEqual([stu1.id]);

    // Toggle OFF + delete report 2
    await app.request(`/api/reports/${r1.id}/toggle`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: owner.cookie },
      body: JSON.stringify({ studentId: stu1.id, completed: false }),
    });
    const afterOff = await (
      await app.request(`/api/reports/${r1.id}/board`, { headers: { Cookie: owner.cookie } })
    ).json();
    expect(afterOff.submittedStudentIds).toEqual([]);

    const delRes = await app.request(`/api/reports/${r2.id}`, {
      method: 'DELETE',
      headers: { Cookie: owner.cookie },
    });
    expect(delRes.status).toBe(200);

    const listRes = await (
      await app.request(`/api/classes/${classId}/reports`, { headers: { Cookie: owner.cookie } })
    ).json();
    expect(listRes.reports).toHaveLength(1);
  });

  it('orders modules and reports by most recently updated or opened while keeping recap order chronological', async () => {
    const u = await registerUser('Asisten Urut', 'recent@lab.ac.id');
    const cls = (
      await (
        await app.request('/api/classes', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Cookie: u.cookie },
          body: JSON.stringify({ title: 'Pemrograman Lanjut' }),
        })
      ).json()
    ).class;

    await app.request(`/api/classes/${cls.id}/students`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: u.cookie },
      body: JSON.stringify({ nim: '13020240001', name: 'Dina' }),
    });

    const waitTick = () => new Promise((r) => setTimeout(r, 15));

    // Create Modul 1 then Modul 2 -> Modul 2 is newest so appears first
    const m1 = (
      await (
        await app.request(`/api/classes/${cls.id}/modules`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Cookie: u.cookie },
          body: JSON.stringify({ title: 'Modul 1', taskCount: 4 }),
        })
      ).json()
    ).module;
    await waitTick();
    const m2 = (
      await (
        await app.request(`/api/classes/${cls.id}/modules`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Cookie: u.cookie },
          body: JSON.stringify({ title: 'Modul 2', taskCount: 4 }),
        })
      ).json()
    ).module;

    const modsBefore = (
      await (
        await app.request(`/api/classes/${cls.id}/modules`, { headers: { Cookie: u.cookie } })
      ).json()
    ).modules;
    expect(modsBefore.map((m: { id: string }) => m.id)).toEqual([m2.id, m1.id]);

    // Opening Modul 1 board bumps Modul 1 to the top
    await waitTick();
    await app.request(`/api/modules/${m1.id}/board`, { headers: { Cookie: u.cookie } });
    const modsAfterOpen = (
      await (
        await app.request(`/api/classes/${cls.id}/modules`, { headers: { Cookie: u.cookie } })
      ).json()
    ).modules;
    expect(modsAfterOpen.map((m: { id: string }) => m.id)).toEqual([m1.id, m2.id]);

    // Recap still keeps chronological order [m1, m2]
    const taskRecap = await (
      await app.request(`/api/classes/${cls.id}/recap`, { headers: { Cookie: u.cookie } })
    ).json();
    expect(taskRecap.modules.map((m: { id: string }) => m.id)).toEqual([m1.id, m2.id]);

    // Create Laporan 1 then Laporan 2 -> Laporan 2 is newest so appears first
    const r1 = (
      await (
        await app.request(`/api/classes/${cls.id}/reports`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Cookie: u.cookie },
          body: JSON.stringify({ title: 'Laporan 1' }),
        })
      ).json()
    ).report;
    await waitTick();
    const r2 = (
      await (
        await app.request(`/api/classes/${cls.id}/reports`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Cookie: u.cookie },
          body: JSON.stringify({ title: 'Laporan 2' }),
        })
      ).json()
    ).report;

    const repsBefore = (
      await (
        await app.request(`/api/classes/${cls.id}/reports`, { headers: { Cookie: u.cookie } })
      ).json()
    ).reports;
    expect(repsBefore.map((r: { id: string }) => r.id)).toEqual([r2.id, r1.id]);

    // Opening Laporan 1 board bumps Laporan 1 to the top
    await waitTick();
    await app.request(`/api/reports/${r1.id}/board`, { headers: { Cookie: u.cookie } });
    const repsAfterOpen = (
      await (
        await app.request(`/api/classes/${cls.id}/reports`, { headers: { Cookie: u.cookie } })
      ).json()
    ).reports;
    expect(repsAfterOpen.map((r: { id: string }) => r.id)).toEqual([r1.id, r2.id]);

    // Reports recap still keeps chronological order [r1, r2]
    const repRecap = await (
      await app.request(`/api/classes/${cls.id}/reports-recap`, { headers: { Cookie: u.cookie } })
    ).json();
    expect(repRecap.reports.map((r: { id: string }) => r.id)).toEqual([r1.id, r2.id]);

    // Concurrent bulk student imports with identical NIMs do not fail with UNIQUE errors
    const dupPayload = JSON.stringify({
      students: [
        { nim: '13020240010', name: 'Eka' },
        { nim: '13020240011', name: 'Fajar' },
      ],
    });
    const [impA, impB] = await Promise.all([
      app.request(`/api/classes/${cls.id}/students/import`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: u.cookie },
        body: dupPayload,
      }),
      app.request(`/api/classes/${cls.id}/students/import`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: u.cookie },
        body: dupPayload,
      }),
    ]);
    expect(impA.status).toBe(200);
    expect(impB.status).toBe(200);
  });
});
