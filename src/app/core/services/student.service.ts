import { Injectable } from '@angular/core';
import { BehaviorSubject, Observable, of } from 'rxjs';
import { SupabaseService } from '../supabase/supabase.service';
import { Student, Branch, Batch, Mentor, HOD, QueryOptions, StudentImportRow, ImportResult } from '../../models';

@Injectable({
  providedIn: 'root'
})
export class StudentService {
  private STORAGE_KEY_STUDENTS = 'techwing_students_v4';
  private STORAGE_KEY_MENTORS = 'techwing_mentors_v4';
  private STORAGE_KEY_HODS = 'techwing_hods_v4';

  private _students$ = new BehaviorSubject<Student[]>([]);
  public students$ = this._students$.asObservable();

  private _branches$ = new BehaviorSubject<Branch[]>([]);
  public branches$ = this._branches$.asObservable();

  private _batches$ = new BehaviorSubject<Batch[]>([]);
  public batches$ = this._batches$.asObservable();

  private _mentors$ = new BehaviorSubject<Mentor[]>([]);
  public mentors$ = this._mentors$.asObservable();

  private _hods$ = new BehaviorSubject<HOD[]>([]);
  public hods$ = this._hods$.asObservable();

  constructor(
    private supabase: SupabaseService
  ) {
    this.initInitialData();
  }

  private saveToLocalStorage(): void {
    try {
      localStorage.setItem(this.STORAGE_KEY_STUDENTS, JSON.stringify(this._students$.value));
      localStorage.setItem(this.STORAGE_KEY_MENTORS, JSON.stringify(this._mentors$.value));
      localStorage.setItem(this.STORAGE_KEY_HODS, JSON.stringify(this._hods$.value));
    } catch (e) {
      console.warn('LocalStorage save error:', e);
    }
  }

  private registerUserAccount(acc: { email: string; pass: string; full_name: string; role: any }): void {
    try {
      const raw = localStorage.getItem('techwing_user_accounts');
      const arr: [string, any][] = raw ? JSON.parse(raw) : [];
      const emailKey = acc.email.toLowerCase().trim();
      const existingIdx = arr.findIndex(([k]) => k === emailKey);
      const userObj = {
        pass: acc.pass,
        user: {
          id: `u-${Date.now()}`,
          email: emailKey,
          role: acc.role,
          full_name: acc.full_name,
          must_change_password: true
        }
      };
      if (existingIdx >= 0) {
        arr[existingIdx] = [emailKey, userObj];
      } else {
        arr.push([emailKey, userObj]);
      }
      localStorage.setItem('techwing_user_accounts', JSON.stringify(arr));
    } catch (e) {
      console.warn('Account register storage warning:', e);
    }
  }

  private loadFromLocalStorage(): void {
    try {
      const rawStuds = localStorage.getItem(this.STORAGE_KEY_STUDENTS);
      if (rawStuds) {
        const parsed: Student[] = JSON.parse(rawStuds);
        if (Array.isArray(parsed) && parsed.length > 0) {
          this._students$.next(parsed);
        }
      }

      const rawMentors = localStorage.getItem(this.STORAGE_KEY_MENTORS);
      if (rawMentors) {
        const parsed: Mentor[] = JSON.parse(rawMentors);
        if (Array.isArray(parsed) && parsed.length > 0) {
          this._mentors$.next(parsed);
        }
      }

      const rawHods = localStorage.getItem(this.STORAGE_KEY_HODS);
      if (rawHods) {
        const parsed: HOD[] = JSON.parse(rawHods);
        if (Array.isArray(parsed) && parsed.length > 0) {
          this._hods$.next(parsed);
        }
      }
    } catch (e) {
      console.warn('LocalStorage load error:', e);
    }
  }

  private async initInitialData() {
    this.initBranchesAndBatches();
    this.loadFromLocalStorage();
    if (this.supabase.isConfigured) {
      await this.loadAllFromSupabase();
    }
  }

  public async loadAllFromSupabase(): Promise<void> {
    try {
      const [bRes, btRes, mRes, hRes, sRes, qRes] = await Promise.all([
        this.supabase.from('branches').select('*'),
        this.supabase.from('batches').select('*'),
        this.supabase.from('mentors').select('*'),
        this.supabase.from('hods').select('*'),
        this.supabase.from('students').select('*'),
        this.supabase.from('qr_codes').select('*')
      ]);

      const branchOrder = ['CSC', 'ECE', 'EEE', 'CSE', 'CSE(SPE)', 'CSM', 'CDS'];
      let branches: Branch[] = this._branches$.value;
      if (bRes.data && bRes.data.length > 0) {
        const supaBranches = bRes.data as Branch[];
        const branchMap = new Map<string, Branch>();
        // Add defaults first
        branches.forEach(b => branchMap.set(b.code.toUpperCase(), b));
        // Merge Supabase branches
        supaBranches.forEach(sb => {
          const upperCode = (sb.code || '').toUpperCase().trim();
          if (!['MECH', 'CIVIL', 'IT'].includes(upperCode)) {
            const existing = branchMap.get(upperCode);
            branchMap.set(upperCode, { ...(existing || {}), ...sb });
          }
        });
        branches = Array.from(branchMap.values());
      }

      // Sort by defined order
      branches.sort((a, b) => {
        const idxA = branchOrder.indexOf((a.code || '').toUpperCase().trim());
        const idxB = branchOrder.indexOf((b.code || '').toUpperCase().trim());
        if (idxA !== -1 && idxB !== -1) return idxA - idxB;
        if (idxA !== -1) return -1;
        if (idxB !== -1) return 1;
        return (a.code || '').localeCompare(b.code || '');
      });

      this._branches$.next(branches);

      // Auto-sync any missing institutional branches to Supabase
      if (this.supabase.isConfigured && bRes.data) {
        const existingCodes = new Set((bRes.data as any[]).map(b => (b.code || '').toUpperCase().trim()));
        const missing = branches.filter(b => !existingCodes.has(b.code.toUpperCase().trim()));
        if (missing.length > 0) {
          this.supabase.from('branches').upsert(
            missing.map(b => ({ id: b.id, name: b.name, code: b.code, is_active: b.is_active })),
            { onConflict: 'id' }
          ).then(() => {});
        }
      }

      const branchMap = new Map<string, Branch>();
      branches.forEach(b => branchMap.set(b.id, b));

      const batches: Batch[] = (btRes.data && btRes.data.length > 0) ? (btRes.data as any[]).map(bt => ({
        ...bt,
        branch: branchMap.get(bt.branch_id) || branches[0]
      })) : this._batches$.value;
      this._batches$.next(batches);

      const batchMap = new Map<string, Batch>();
      batches.forEach(bt => batchMap.set(bt.id, bt));

      const mentors: Mentor[] = (mRes.data && mRes.data.length > 0) ? (mRes.data as any[]).map(m => ({
        ...m,
        branch: branchMap.get(m.branch_id) || branches[0]
      })) : [];
      this._mentors$.next(mentors);

      const mentorMap = new Map<string, Mentor>();
      mentors.forEach(m => mentorMap.set(m.id, m));

      const hods: HOD[] = (hRes.data && hRes.data.length > 0) ? (hRes.data as any[]).map(h => ({
        ...h,
        branch: branchMap.get(h.branch_id) || branches[0]
      })) : [];
      this._hods$.next(hods);

      const hodMap = new Map<string, HOD>();
      hods.forEach(h => hodMap.set(h.id, h));

      const qrMap = new Map<string, any>();
      if (qRes.data) {
        qRes.data.forEach((q: any) => qrMap.set(q.student_id, q));
      }

      if (sRes.data && sRes.data.length > 0) {
        const supaStudents: Student[] = (sRes.data as any[]).map(s => {
          const qr = qrMap.get(s.id) || {
            id: `qr-${s.id}`,
            student_id: s.id,
            token: `token-uuid-${s.roll_number || s.id}`,
            is_active: true,
            generated_at: s.created_at || new Date().toISOString(),
            created_at: s.created_at || new Date().toISOString()
          };
          return {
            ...s,
            branch: branchMap.get(s.branch_id) || branches[0],
            batch: batchMap.get(s.batch_id) || batches[0],
            mentor: s.mentor_id ? mentorMap.get(s.mentor_id) : undefined,
            hod: s.hod_id ? hodMap.get(s.hod_id) : undefined,
            qr_code: qr
          } as Student;
        });

        this._students$.next(supaStudents);
        this.saveToLocalStorage();
      } else {
        this._students$.next([]);
        this.saveToLocalStorage();
      }
    } catch (e) {
      console.warn('Supabase fetch error:', e);
    }
  }

  public async syncAllToSupabase(): Promise<{ success: boolean; syncedCount: number; error?: string }> {
    if (!this.supabase.isConfigured) {
      return { success: false, syncedCount: 0, error: 'Supabase credentials not configured' };
    }

    try {
      // 1. Sync Branches
      const branches = this._branches$.value;
      if (branches.length > 0) {
        const { error: brErr } = await this.supabase
          .from('branches')
          .upsert(branches.map(b => ({ id: b.id, name: b.name, code: b.code, is_active: b.is_active })), { onConflict: 'id' });
        if (brErr && brErr.code === '42501') {
          return { success: false, syncedCount: 0, error: 'Supabase Row-Level Security (RLS) is blocking access. Please disable RLS in your Supabase Dashboard SQL Editor.' };
        }
      }

      // 2. Sync Batches
      const batches = this._batches$.value;
      if (batches.length > 0) {
        await this.supabase
          .from('batches')
          .upsert(batches.map(bt => ({ id: bt.id, name: bt.name, branch_id: bt.branch_id, academic_year: bt.academic_year, semester: bt.semester, year: bt.year, is_active: bt.is_active })), { onConflict: 'id' });
      }

      // 3. Sync Mentors
      const mentors = this._mentors$.value;
      if (mentors.length > 0) {
        await this.supabase
          .from('mentors')
          .upsert(mentors.map(m => ({ id: m.id, employee_id: m.employee_id, full_name: m.full_name, email: m.email, branch_id: m.branch_id, is_active: m.is_active })), { onConflict: 'id' });
      }

      // 4. Sync HODs
      const hods = this._hods$.value;
      if (hods.length > 0) {
        await this.supabase
          .from('hods')
          .upsert(hods.map(h => ({ id: h.id, employee_id: h.employee_id, full_name: h.full_name, email: h.email, branch_id: h.branch_id, is_active: h.is_active })), { onConflict: 'id' });
      }

      // 5. Sync Students
      const allStudents = this._students$.value;
      if (allStudents.length === 0) {
        return { success: true, syncedCount: 0 };
      }

      // Deduplicate students by roll_number / email to avoid internal batch conflict
      const uniqueMap = new Map<string, Student>();
      allStudents.forEach(s => {
        const cleanRoll = (s.roll_number || s.id).trim().toUpperCase();
        if (!s.student_id || s.student_id.startsWith('STU-2026-')) {
          s.student_id = `STU-${cleanRoll}`;
        }
        const key = (s.roll_number || s.email || s.id).toLowerCase().trim();
        uniqueMap.set(key, s);
      });
      const uniqueStudents = Array.from(uniqueMap.values());

      const dbStudents = uniqueStudents.map(s => {
        const { branch: _b, batch: _bt, mentor: _m, hod: _h, qr_code: _qr, ...dbStud } = s;
        return dbStud;
      });

      const dbQrs = uniqueStudents.filter(s => s.qr_code).map(s => ({
        id: s.qr_code!.id,
        student_id: s.id,
        token: s.qr_code!.token,
        is_active: true,
        generated_at: s.qr_code!.generated_at,
        created_at: s.qr_code!.created_at
      }));

      // Upsert students with onConflict resolution on roll_number
      const { error: sErr } = await this.supabase
        .from('students')
        .upsert(dbStudents, { onConflict: 'roll_number' });

      if (sErr) {
        console.error('Supabase students upsert error:', sErr);
        if (sErr.code === '42501') {
          return { success: false, syncedCount: 0, error: 'Supabase Row-Level Security (RLS) is blocking access. Please disable RLS in your Supabase Dashboard SQL Editor.' };
        }
        throw new Error(sErr.message || sErr.details || 'Students table constraint conflict');
      }

      if (dbQrs.length > 0) {
        // Upsert QR codes with onConflict resolution on student_id
        const { error: qErr } = await this.supabase
          .from('qr_codes')
          .upsert(dbQrs, { onConflict: 'student_id' });

        if (qErr) {
          console.error('Supabase QR codes upsert error:', qErr);
          if (qErr.code === '42501') {
            return { success: false, syncedCount: 0, error: 'Supabase Row-Level Security (RLS) is blocking access. Please disable RLS in your Supabase Dashboard SQL Editor.' };
          }
          throw new Error(qErr.message || qErr.details || 'QR codes table constraint conflict');
        }
      }

      return { success: true, syncedCount: uniqueStudents.length };
    } catch (e: any) {
      console.error('Manual Supabase sync error:', e);
      const errMsg = e?.message || e?.details || (typeof e === 'string' ? e : 'Conflict or schema error');
      return { success: false, syncedCount: 0, error: errMsg };
    }
  }

  private initBranchesAndBatches() {
    const branches: Branch[] = [
      { id: 'br-csc', name: 'Computer Science & Engineering (Cyber Security)', code: 'CSC', is_active: true, created_at: new Date().toISOString(), updated_at: new Date().toISOString() },
      { id: 'br-2', name: 'Electronics & Communication Eng.', code: 'ECE', is_active: true, created_at: new Date().toISOString(), updated_at: new Date().toISOString() },
      { id: 'br-3', name: 'Electrical & Electronics Eng.', code: 'EEE', is_active: true, created_at: new Date().toISOString(), updated_at: new Date().toISOString() },
      { id: 'br-1', name: 'Computer Science & Engineering', code: 'CSE', is_active: true, created_at: new Date().toISOString(), updated_at: new Date().toISOString() },
      { id: 'br-csespe', name: 'Computer Science & Engineering (Specialization)', code: 'CSE(SPE)', is_active: true, created_at: new Date().toISOString(), updated_at: new Date().toISOString() },
      { id: 'br-csm', name: 'Computer Science & Engineering (AI & ML)', code: 'CSM', is_active: true, created_at: new Date().toISOString(), updated_at: new Date().toISOString() },
      { id: 'br-cds', name: 'Computer Science & Engineering (Data Science)', code: 'CDS', is_active: true, created_at: new Date().toISOString(), updated_at: new Date().toISOString() }
    ];

    const defaultBatches: Batch[] = [
      { id: 'bt-csc-1', name: 'CSC - Batch 01', branch_id: 'br-csc', academic_year: '2026-27', semester: 1, year: 1, is_active: true, created_at: new Date().toISOString(), updated_at: new Date().toISOString(), branch: branches[0] },
      { id: 'bt-ece-1', name: 'ECE - Batch 01', branch_id: 'br-2', academic_year: '2026-27', semester: 1, year: 1, is_active: true, created_at: new Date().toISOString(), updated_at: new Date().toISOString(), branch: branches[1] },
      { id: 'bt-eee-1', name: 'EEE - Batch 01', branch_id: 'br-3', academic_year: '2026-27', semester: 1, year: 1, is_active: true, created_at: new Date().toISOString(), updated_at: new Date().toISOString(), branch: branches[2] },
      { id: 'bt-1', name: 'CSE - Batch 01', branch_id: 'br-1', academic_year: '2026-27', semester: 1, year: 1, is_active: true, created_at: new Date().toISOString(), updated_at: new Date().toISOString(), branch: branches[3] },
      { id: 'bt-2', name: 'CSE - Batch 02', branch_id: 'br-1', academic_year: '2026-27', semester: 3, year: 2, is_active: true, created_at: new Date().toISOString(), updated_at: new Date().toISOString(), branch: branches[3] },
      { id: 'bt-csespe-1', name: 'CSE(SPE) - Batch 01', branch_id: 'br-csespe', academic_year: '2026-27', semester: 1, year: 1, is_active: true, created_at: new Date().toISOString(), updated_at: new Date().toISOString(), branch: branches[4] },
      { id: 'bt-csm-1', name: 'CSM - Batch 01', branch_id: 'br-csm', academic_year: '2026-27', semester: 1, year: 1, is_active: true, created_at: new Date().toISOString(), updated_at: new Date().toISOString(), branch: branches[5] },
      { id: 'bt-cds-1', name: 'CDS - Batch 01', branch_id: 'br-cds', academic_year: '2026-27', semester: 1, year: 1, is_active: true, created_at: new Date().toISOString(), updated_at: new Date().toISOString(), branch: branches[6] }
    ];

    this._branches$.next(branches);
    this._batches$.next(defaultBatches);
  }

  async fetchStudentFromSupabase(identifier: string): Promise<Student | null> {
    if (!this.supabase.isConfigured || !identifier) return null;
    const clean = identifier.trim();
    try {
      const { data, error } = await this.supabase
        .from('students')
        .select('*')
        .or(`roll_number.ilike.${clean},student_id.ilike.${clean},email.ilike.${clean}`)
        .maybeSingle();

      if (error || !data) return null;

      const { data: qData } = await this.supabase
        .from('qr_codes')
        .select('*')
        .eq('student_id', data.id)
        .maybeSingle();

      const qr = qData || {
        id: `qr-${data.id}`,
        student_id: data.id,
        token: `token-uuid-${data.roll_number || data.id}`,
        is_active: true,
        generated_at: data.created_at || new Date().toISOString(),
        created_at: data.created_at || new Date().toISOString()
      };

      const branches = this._branches$.value;
      const batches = this._batches$.value;
      const mentors = this._mentors$.value;
      const hods = this._hods$.value;

      const student: Student = {
        ...data,
        branch: branches.find(b => b.id === data.branch_id) || branches[0],
        batch: batches.find(bt => bt.id === data.batch_id) || batches[0],
        mentor: data.mentor_id ? mentors.find(m => m.id === data.mentor_id) : undefined,
        hod: data.hod_id ? hods.find(h => h.id === data.hod_id) : undefined,
        qr_code: qr
      };

      const curr = this._students$.value;
      if (!curr.some(s => s.id === student.id)) {
        this._students$.next([student, ...curr]);
      }
      return student;
    } catch {
      return null;
    }
  }

  getBranches(): Branch[] {
    return [...this._branches$.value];
  }

  getBatches(): Batch[] {
    return [...this._batches$.value];
  }

  getStudents(options?: QueryOptions): Student[] {
    let list = [...this._students$.value];

    if (!options) return list;

    if (options.search) {
      const q = options.search.toLowerCase();
      list = list.filter(s =>
        s.full_name.toLowerCase().includes(q) ||
        s.roll_number.toLowerCase().includes(q) ||
        s.student_id.toLowerCase().includes(q) ||
        s.email.toLowerCase().includes(q) ||
        (s.combo_name || '').toLowerCase().includes(q)
      );
    }

    if (options.branch_id) {
      list = list.filter(s => s.branch_id === options.branch_id);
    }
    if (options.batch_id) {
      list = list.filter(s => s.batch_id === options.batch_id);
    }
    if (options.mentor_id) {
      list = list.filter(s => s.mentor_id === options.mentor_id);
    }
    if (options.programme) {
      const p = options.programme.toLowerCase().trim();
      if (p === 'devgrid') {
        list = list.filter(s => {
          const c = (s.combo_name || '').toLowerCase().replace(/\s+/g, '');
          return c.includes('devgrid') || c.includes('dev-grid');
        });
      } else if (p === 'skillsync') {
        list = list.filter(s => {
          const c = (s.combo_name || '').toLowerCase().replace(/\s+/g, '');
          return !c.includes('devgrid') && !c.includes('dev-grid');
        });
      }
    }

    return list;
  }

  getStudentById(id: string): Student | undefined {
    return this._students$.value.find(s => s.id === id || s.student_id === id);
  }

  getStudentByRollNumber(rollNumber: string): Student | undefined {
    return this._students$.value.find(s => s.roll_number.toLowerCase() === rollNumber.toLowerCase());
  }

  getStudentByQRToken(rawInput: string): Student | undefined {
    if (!rawInput) return undefined;
    const cleanInput = rawInput.trim();

    if (cleanInput.includes('TWSEC-OFFICIAL-2026::')) {
      const parts = cleanInput.split('::');
      const token = parts[1];
      const roll = parts[2];
      return this._students$.value.find(s =>
        s.qr_code?.token === token ||
        (roll && s.roll_number.toLowerCase() === roll.toLowerCase()) ||
        s.student_id === token ||
        s.id === token
      );
    }

    return this._students$.value.find(s => s.qr_code?.token === cleanInput);
  }

  async addStudent(studentData: Partial<Student>): Promise<{ student?: Student; error?: string }> {
    const existing = this._students$.value.find(s =>
      s.roll_number.toLowerCase() === studentData.roll_number?.toLowerCase() ||
      s.email.toLowerCase() === studentData.email?.toLowerCase()
    );

    if (existing) {
      return { error: `Student with roll number ${studentData.roll_number} or email ${studentData.email} already exists.` };
    }

    const newId = `stu-${Date.now()}`;
    const autoStudId = studentData.student_id || `STU-${studentData.roll_number!.trim().toUpperCase()}`;
    const branch = this._branches$.value.find(b => b.id === studentData.branch_id);
    const batch = this._batches$.value.find(b => b.id === studentData.batch_id);
    const mentor = this._mentors$.value.find(m => m.id === studentData.mentor_id);
    const hod = this._hods$.value.find(h => h.id === studentData.hod_id);

    const newStudent: Student = {
      id: newId,
      student_id: studentData.student_id || autoStudId,
      roll_number: studentData.roll_number!,
      full_name: studentData.full_name!,
      email: studentData.email!,
      phone: studentData.phone,
      gender: studentData.gender || 'male',
      branch_id: studentData.branch_id!,
      batch_id: studentData.batch_id!,
      combo_name: studentData.combo_name || 'AWS + AGENTIC-AI',
      year: studentData.year || 1,
      semester: studentData.semester || 1,
      mentor_id: studentData.mentor_id,
      hod_id: studentData.hod_id,
      is_active: true,
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
      branch,
      batch,
      mentor,
      hod,
      qr_code: {
        id: `qr-${Date.now()}`,
        student_id: newId,
        token: `token-uuid-${Math.floor(100000 + Math.random() * 900000)}`,
        is_active: true,
        generated_at: new Date().toISOString(),
        created_at: new Date().toISOString()
      }
    };

    const current = this._students$.value;
    this._students$.next([newStudent, ...current]);
    this.saveToLocalStorage();

    // Register user account in AuthService for student login
    const initialPass = studentData.phone || 'techwing@123';
    this.registerUserAccount({
      email: studentData.email!,
      pass: initialPass,
      full_name: studentData.full_name!,
      role: 'student'
    });

    await this.syncAllToSupabase();

    return { student: newStudent };
  }

  async addMentor(mentorData: Partial<Mentor>, password?: string): Promise<{ mentor?: Mentor; error?: string }> {
    const existing = this._mentors$.value.find(m => m.email.toLowerCase() === mentorData.email?.toLowerCase());
    if (existing) {
      return { error: `Mentor with email ${mentorData.email} already exists.` };
    }

    const newId = `m-${Date.now()}`;
    const branch = this._branches$.value.find(b => b.id === mentorData.branch_id);
    const newMentor: Mentor = {
      id: newId,
      user_id: `u-m-${Date.now()}`,
      employee_id: mentorData.employee_id || `EMP-M${Math.floor(100 + Math.random() * 900)}`,
      full_name: mentorData.full_name!,
      email: mentorData.email!,
      phone: mentorData.phone,
      branch_id: mentorData.branch_id!,
      is_active: true,
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
      branch
    };

    if (this.supabase.isConfigured) {
      const { branch: _b, ...dbMentor } = newMentor;
      const { error } = await this.supabase.from('mentors').upsert([dbMentor], { onConflict: 'email' });
      if (error) {
        console.error('Supabase mentor upsert error:', error);
        if (error.code === '42501') {
          return { error: 'Supabase RLS is blocking inserts. Please disable RLS in your Supabase SQL Editor.' };
        }
        return { error: `Supabase error: ${error.message}` };
      }
    }

    const current = this._mentors$.value;
    this._mentors$.next([newMentor, ...current]);
    this.saveToLocalStorage();

    const initialPass = password || 'techwing@123';
    this.registerUserAccount({
      email: mentorData.email!,
      pass: initialPass,
      full_name: mentorData.full_name!,
      role: 'mentor'
    });

    return { mentor: newMentor };
  }

  async updateMentor(id: string, updates: Partial<Mentor>, password?: string): Promise<{ mentor?: Mentor; error?: string }> {
    const list = [...this._mentors$.value];
    const index = list.findIndex(m => m.id === id);
    if (index === -1) return { error: 'Mentor not found' };

    const updated: Mentor = {
      ...list[index],
      ...updates,
      updated_at: new Date().toISOString()
    };

    if (updates.branch_id) updated.branch = this._branches$.value.find(b => b.id === updates.branch_id);

    list[index] = updated;
    this._mentors$.next(list);
    this.saveToLocalStorage();

    if (password && updated.email) {
      this.registerUserAccount({
        email: updated.email,
        pass: password,
        full_name: updated.full_name,
        role: 'mentor'
      });
    }

    if (this.supabase.isConfigured) {
      try {
        const { branch: _b, ...cleanUpdates } = updates;
        if (Object.keys(cleanUpdates).length > 0) {
          const { error } = await this.supabase.from('mentors').update(cleanUpdates).eq('id', id);
          if (error) console.warn('Supabase mentor update warning:', error);
        }
      } catch (e) {
        console.warn('Supabase mentor update warning:', e);
      }
    }

    return { mentor: updated };
  }

  async deleteMentor(id: string): Promise<{ error?: string }> {
    const list = this._mentors$.value.filter(m => m.id !== id);
    this._mentors$.next(list);
    this.saveToLocalStorage();

    if (this.supabase.isConfigured) {
      try {
        const { error } = await this.supabase.from('mentors').delete().eq('id', id);
        if (error) console.warn('Supabase mentor delete warning:', error);
      } catch (e) {
        console.warn('Supabase mentor delete error:', e);
      }
    }

    return {};
  }

  async addHOD(hodData: Partial<HOD>, password?: string): Promise<{ hod?: HOD; error?: string }> {
    const existing = this._hods$.value.find(h => h.email.toLowerCase() === hodData.email?.toLowerCase());
    if (existing) {
      return { error: `HOD with email ${hodData.email} already exists.` };
    }

    const newId = `h-${Date.now()}`;
    const branch = this._branches$.value.find(b => b.id === hodData.branch_id);
    const newHOD: HOD = {
      id: newId,
      user_id: `u-h-${Date.now()}`,
      employee_id: hodData.employee_id || `EMP-H${Math.floor(100 + Math.random() * 900)}`,
      full_name: hodData.full_name!,
      email: hodData.email!,
      phone: hodData.phone,
      branch_id: hodData.branch_id!,
      is_active: true,
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
      branch
    };

    if (this.supabase.isConfigured) {
      const { branch: _b, ...dbHOD } = newHOD;
      const { error } = await this.supabase.from('hods').upsert([dbHOD], { onConflict: 'email' });
      if (error) {
        console.error('Supabase HOD upsert error:', error);
        if (error.code === '42501') {
          return { error: 'Supabase RLS is blocking inserts. Please disable RLS in your Supabase SQL Editor.' };
        }
        return { error: `Supabase error: ${error.message}` };
      }
    }

    const current = this._hods$.value;
    this._hods$.next([newHOD, ...current]);
    this.saveToLocalStorage();

    const initialPass = password || 'techwing@123';
    this.registerUserAccount({
      email: hodData.email!,
      pass: initialPass,
      full_name: hodData.full_name!,
      role: 'hod'
    });

    return { hod: newHOD };
  }

  async updateHOD(id: string, updates: Partial<HOD>, password?: string): Promise<{ hod?: HOD; error?: string }> {
    const list = [...this._hods$.value];
    const index = list.findIndex(h => h.id === id);
    if (index === -1) return { error: 'HOD not found' };

    const updated: HOD = {
      ...list[index],
      ...updates,
      updated_at: new Date().toISOString()
    };

    if (updates.branch_id) updated.branch = this._branches$.value.find(b => b.id === updates.branch_id);

    list[index] = updated;
    this._hods$.next(list);
    this.saveToLocalStorage();

    if (password && updated.email) {
      this.registerUserAccount({
        email: updated.email,
        pass: password,
        full_name: updated.full_name,
        role: 'hod'
      });
    }

    if (this.supabase.isConfigured) {
      try {
        const { branch: _b, ...cleanUpdates } = updates;
        if (Object.keys(cleanUpdates).length > 0) {
          const { error } = await this.supabase.from('hods').update(cleanUpdates).eq('id', id);
          if (error) console.warn('Supabase HOD update warning:', error);
        }
      } catch (e) {
        console.warn('Supabase HOD update warning:', e);
      }
    }

    return { hod: updated };
  }

  async deleteHOD(id: string): Promise<{ error?: string }> {
    const list = this._hods$.value.filter(h => h.id !== id);
    this._hods$.next(list);
    this.saveToLocalStorage();

    if (this.supabase.isConfigured) {
      try {
        const { error } = await this.supabase.from('hods').delete().eq('id', id);
        if (error) console.warn('Supabase HOD delete warning:', error);
      } catch (e) {
        console.warn('Supabase HOD delete error:', e);
      }
    }

    return {};
  }

  async updateStudent(id: string, updates: Partial<Student>): Promise<{ student?: Student; error?: string }> {
    const list = [...this._students$.value];
    const index = list.findIndex(s => s.id === id);
    if (index === -1) return { error: 'Student not found' };

    const updated = {
      ...list[index],
      ...updates,
      updated_at: new Date().toISOString()
    };

    if (updates.branch_id) updated.branch = this._branches$.value.find(b => b.id === updates.branch_id);
    if (updates.batch_id) updated.batch = this._batches$.value.find(b => b.id === updates.batch_id);

    list[index] = updated;
    this._students$.next(list);
    this.saveToLocalStorage();

    if (this.supabase.isConfigured) {
      try {
        const { branch: _b, batch: _bt, mentor: _m, hod: _h, qr_code: _qr, ...cleanUpdates } = updates;
        if (Object.keys(cleanUpdates).length > 0) {
          const { error } = await this.supabase.from('students').update(cleanUpdates).eq('id', id);
          if (error) console.warn('Supabase student update warning:', error);
        }
      } catch (e) {
        console.warn('Supabase update warning:', e);
      }
    }

    return { student: updated };
  }

  async deleteStudent(id: string): Promise<{ error?: string }> {
    const list = this._students$.value.filter(s => s.id !== id);
    this._students$.next(list);
    this.saveToLocalStorage();

    if (this.supabase.isConfigured) {
      try {
        await this.supabase.from('qr_codes').delete().eq('student_id', id);
        const { error } = await this.supabase.from('students').delete().eq('id', id);
        if (error) console.warn('Supabase student delete warning:', error);
      } catch (e) {
        console.warn('Supabase delete error:', e);
      }
    }

    return {};
  }

  async deleteMultipleStudents(ids: string[]): Promise<{ count: number; error?: string }> {
    if (!ids || ids.length === 0) return { count: 0 };
    const idSet = new Set(ids);
    const list = this._students$.value.filter(s => !idSet.has(s.id));
    this._students$.next(list);
    this.saveToLocalStorage();

    if (this.supabase.isConfigured) {
      try {
        await this.supabase.from('qr_codes').delete().in('student_id', ids);
        const { error } = await this.supabase.from('students').delete().in('id', ids);
        if (error) {
          console.warn('Supabase bulk student delete warning:', error);
          return { count: ids.length, error: error.message };
        }
      } catch (e: any) {
        console.warn('Supabase bulk student delete error:', e);
        return { count: ids.length, error: e?.message || 'Cloud delete error' };
      }
    }

    return { count: ids.length };
  }

  async bulkImport(rows: StudentImportRow[]): Promise<ImportResult> {
    const result: ImportResult = {
      total: rows.length,
      valid: 0,
      duplicates: 0,
      invalid: 0,
      imported: 0,
      errors: []
    };

    const currentStudents = this._students$.value;
    const existingRolls = new Set(currentStudents.map(s => s.roll_number.toLowerCase()));
    const existingEmails = new Set(currentStudents.map(s => s.email.toLowerCase()));

    const newStudents: Student[] = [];

    rows.forEach((row, i) => {
      const rowNum = i + 1;
      const errors: string[] = [];

      if (!row.roll_number) errors.push('Missing Roll Number');
      if (!row.full_name) errors.push('Missing Student Name');
      if (!row.email) errors.push('Missing Email');

      if (row.roll_number && existingRolls.has(row.roll_number.toLowerCase())) {
        errors.push(`Duplicate Roll Number: ${row.roll_number}`);
        result.duplicates++;
      }

      if (row.email && existingEmails.has(row.email.toLowerCase())) {
        errors.push(`Duplicate Email: ${row.email}`);
        result.duplicates++;
      }

      if (errors.length > 0) {
        result.invalid++;
        errors.forEach(err => result.errors.push({ row: rowNum, field: 'Validation', message: err }));
      } else {
        result.valid++;
        existingRolls.add(row.roll_number.toLowerCase());
        existingEmails.add(row.email.toLowerCase());

        const normCode = (row.branch_code || 'CSE').trim().toUpperCase().replace(/\s+/g, '');
        const branch = this._branches$.value.find(b => {
          const bCode = (b.code || '').trim().toUpperCase().replace(/\s+/g, '');
          return bCode === normCode || b.name.toLowerCase() === (row.branch_code || '').trim().toLowerCase();
        }) || this._branches$.value[0];
        const batch = this._batches$.value.find(b => b.name.toLowerCase() === (row.batch_name || 'Batch 01').toLowerCase()) || this._batches$.value[0];

        const studId = row.student_id || `STU-${row.roll_number.trim().toUpperCase()}`;
        const studentIdStr = `stu-imp-${Date.now()}-${i}`;
        const newStud: Student = {
          id: studentIdStr,
          student_id: studId,
          roll_number: row.roll_number,
          full_name: row.full_name,
          email: row.email,
          phone: row.phone || '',
          gender: (row.gender as any) || 'male',
          branch_id: branch.id,
          batch_id: batch.id,
          combo_name: row.combo_name || 'AWS + AGENTIC-AI',
          year: Number(row.year) || 1,
          semester: Number(row.semester) || 1,
          is_active: true,
          created_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
          branch,
          batch,
          qr_code: {
            id: `qr-imp-${Date.now()}-${i}`,
            student_id: studentIdStr,
            token: `token-uuid-${Math.floor(100000 + Math.random() * 900000)}`,
            is_active: true,
            generated_at: new Date().toISOString(),
            created_at: new Date().toISOString()
          }
        };

        newStudents.push(newStud);
      }
    });

    if (newStudents.length > 0) {
      // Register user accounts for logins
      newStudents.forEach(s => {
        const initialPass = s.phone || 'techwing@123';
        this.registerUserAccount({
          email: s.email,
          pass: initialPass,
          full_name: s.full_name,
          role: 'student'
        });
      });

      this._students$.next([...newStudents, ...currentStudents]);
      this.saveToLocalStorage();
      result.imported = newStudents.length;

      // Sync all students directly into Supabase database
      await this.syncAllToSupabase();
    }

    return result;
  }
}
