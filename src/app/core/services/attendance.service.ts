import { Injectable } from '@angular/core';
import { BehaviorSubject } from 'rxjs';
import { SupabaseService } from '../supabase/supabase.service';
import { StudentService } from './student.service';
import {
  Student,
  AttendanceRecord,
  AttendanceSession,
  AttendanceStatus,
  Session,
  AttendanceSummary,
  DailyAttendance,
  AttendanceCorrection,
  DashboardStats,
  QueryOptions,
  CorrectionStatus
} from '../../models';

import { NotificationService } from './notification.service';
import { SmsService } from './sms.service';
import { EmailService } from './email.service';
import { ExcelService } from './excel.service';

@Injectable({
  providedIn: 'root'
})
export class AttendanceService {
  private _records$ = new BehaviorSubject<AttendanceRecord[]>([]);
  public records$ = this._records$.asObservable();

  private _sessions$ = new BehaviorSubject<AttendanceSession[]>([]);
  public sessions$ = this._sessions$.asObservable();

  private _corrections$ = new BehaviorSubject<AttendanceCorrection[]>([]);
  public corrections$ = this._corrections$.asObservable();

  constructor(
    private supabase: SupabaseService,
    private studentService: StudentService,
    private notificationService: NotificationService,
    private smsService: SmsService,
    private emailService: EmailService,
    private excelService: ExcelService
  ) {
    this.initAttendanceData();
    this.startAutoSessionScheduler();

    // Re-check completed session absentees whenever student roster updates
    this.studentService.students$.subscribe(studs => {
      if (studs && studs.length > 0) {
        this.checkAndAutoDispatchSessionReports();
      }
    });
  }

  private autoSessionTimer: any = null;

  /**
   * Background automated scheduler:
   * Checks every 30 seconds if morning (11:30 AM) or afternoon (03:30 PM) sessions have completed.
   * When a session completes, automatically marks absentees and dispatches the attendance report email
   * (with Present and Absent student lists) directly to Admin, HODs, and Mentors.
   */
  private startAutoSessionScheduler(): void {
    if (this.autoSessionTimer) clearInterval(this.autoSessionTimer);
    // Poll every 5 seconds so session close & email reports complete right at cutoff (11:30 AM & 3:30 PM)
    this.autoSessionTimer = setInterval(() => {
      this.checkAndAutoDispatchSessionReports();
    }, 5000);

    setTimeout(() => {
      this.checkAndAutoDispatchSessionReports();
    }, 1000);
  }

  /**
   * Ensures all enrolled students who did not scan for a completed session are marked ABSENT.
   */
  public ensureSessionAbsenteesMarked(session: Session, dateStr?: string): number {
    const targetSession = session;
    const targetDate = dateStr || new Date().toISOString().split('T')[0];
    const students = this.studentService.getStudents();
    if (!students || students.length === 0) return 0;

    const records = [...this._records$.value];
    const dbAbsentees: any[] = [];
    let count = 0;

    students.forEach(stud => {
      const existing = records.find(r =>
        r.student_id === stud.id &&
        r.attendance_date === targetDate &&
        r.session === targetSession
      );

      if (!existing) {
        count++;
        const recId = `rec-abs-${targetSession}-${targetDate}-${stud.id}`;
        const absentRecord: AttendanceRecord = {
          id: recId,
          student_id: stud.id,
          session_id: `sess-${targetSession}-${targetDate}`,
          attendance_date: targetDate,
          session: targetSession,
          status: 'absent',
          scan_time: undefined,
          marked_by: 'system-auto-close',
          created_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
          student: stud
        };

        records.push(absentRecord);

        dbAbsentees.push({
          id: recId,
          student_id: stud.id,
          session_id: `sess-${targetSession}-${targetDate}`,
          attendance_date: targetDate,
          session: targetSession,
          status: 'absent',
          marked_by: 'system-auto-close',
          created_at: absentRecord.created_at,
          updated_at: absentRecord.updated_at
        });
      }
    });

    if (count > 0) {
      this._records$.next(records);

      if (this.supabase.isConfigured && dbAbsentees.length > 0) {
        this.supabase.from('attendance').upsert(dbAbsentees, { onConflict: 'student_id,attendance_date,session' }).then(({ error }) => {
          if (error) console.warn('Supabase absentee sync error:', error.message || error);
        });
      }
    }

    return count;
  }

  public checkAndAutoDispatchSessionReports(): void {
    const now = new Date();
    const currentMinutes = now.getHours() * 60 + now.getMinutes();
    const todayStr = now.toISOString().split('T')[0];

    // Always ensure absentees are marked for any session that has completed
    if (currentMinutes >= 690) {
      this.ensureSessionAbsenteesMarked('morning', todayStr);
    }
    if (currentMinutes >= 930) {
      this.ensureSessionAbsenteesMarked('afternoon', todayStr);
    }

    // Morning Session Auto-Close & Dispatch:
    // Window: 11:30 AM (690 mins) to 01:15 PM (795 mins).
    if (currentMinutes >= 690 && currentMinutes < 795) {
      const morningKey = `techwing_auto_email_morning_${todayStr}`;
      if (!localStorage.getItem(morningKey)) {
        console.log(`[Auto Scheduler] 11:30 AM reached. Auto-completing morning session and dispatching email report...`);
        localStorage.setItem(morningKey, 'sent');
        this.closeSessionAndMarkAbsentees('morning');
      }
    }

    // Afternoon Session Auto-Close & Dispatch:
    // Window: 03:30 PM (930 mins) onwards.
    if (currentMinutes >= 930) {
      const afternoonKey = `techwing_auto_email_afternoon_${todayStr}`;
      if (!localStorage.getItem(afternoonKey)) {
        console.log(`[Auto Scheduler] 03:30 PM reached. Auto-completing afternoon session and dispatching email report...`);
        localStorage.setItem(afternoonKey, 'sent');
        this.closeSessionAndMarkAbsentees('afternoon');
      }
    }
  }

  public async initAttendanceData(): Promise<void> {
    this._records$.next([]);
    this._corrections$.next([]);

    if (this.supabase.isConfigured) {
      try {
        const [attRes, corrRes] = await Promise.all([
          this.supabase.from('attendance').select('*').order('attendance_date', { ascending: false }),
          this.supabase.from('attendance_corrections').select('*').order('requested_at', { ascending: false })
        ]);

        if (attRes.data && attRes.data.length > 0) {
          const todayStr = new Date().toISOString().split('T')[0];
          const records = (attRes.data as any[]).map(r => {
            const fullStud = this.studentService.getStudentById(r.student_id) || r.student;
            let fixedSession = r.session;

            // Auto-heal session if scanned after 11:30 AM today but saved as morning
            if (r.attendance_date === todayStr && r.scan_time) {
              const scanDate = new Date(r.scan_time);
              const scanMinutes = scanDate.getHours() * 60 + scanDate.getMinutes();
              if (scanMinutes >= 690 && r.session === 'morning') {
                fixedSession = 'afternoon';
                // Sync healed session to Supabase
                this.supabase.from('attendance').update({ session: 'afternoon' }).eq('id', r.id).then();
              }
            }

            return {
              ...r,
              session: fixedSession,
              student: fullStud
            } as AttendanceRecord;
          });
          this._records$.next(records);
        } else {
          this._records$.next([]);
        }
        if (corrRes.data && corrRes.data.length > 0) {
          const corrections = (corrRes.data as any[]).map(c => {
            const fullStud = this.studentService.getStudentById(c.student_id) || c.student;
            return {
              ...c,
              student: fullStud
            } as AttendanceCorrection;
          });
          this._corrections$.next(corrections);
        } else {
          this._corrections$.next([]);
        }

        // Auto-check and reconcile absentees for any completed sessions
        this.checkAndAutoDispatchSessionReports();
      } catch (e) {
        console.warn('Supabase attendance load error:', e);
        this._records$.next([]);
      }
    } else {
      this._records$.next([]);
      this.checkAndAutoDispatchSessionReports();
    }
  }

  getRecords(options?: QueryOptions): AttendanceRecord[] {
    let list = [...this._records$.value];

    if (!options) return list;

    if (options.branch_id) {
      list = list.filter(r => r.student?.branch_id === options.branch_id);
    }
    if (options.batch_id) {
      list = list.filter(r => r.student?.batch_id === options.batch_id);
    }
    if (options.status) {
      list = list.filter(r => r.status === options.status);
    }
    if (options.from_date) {
      list = list.filter(r => r.attendance_date >= options.from_date!);
    }
    if (options.to_date) {
      list = list.filter(r => r.attendance_date <= options.to_date!);
    }
    if (options.session) {
      list = list.filter(r => r.session === options.session);
    }
    if (options.programme) {
      const p = options.programme.toLowerCase().trim();
      if (p === 'devgrid') {
        list = list.filter(r => {
          const combo = (r.student?.combo_name || '').toLowerCase().replace(/\s+/g, '');
          return combo.includes('devgrid') || combo.includes('dev-grid');
        });
      } else if (p === 'skillsync') {
        list = list.filter(r => {
          const combo = (r.student?.combo_name || '').toLowerCase().replace(/\s+/g, '');
          return !combo.includes('devgrid') && !combo.includes('dev-grid');
        });
      }
    }
    if (options.search) {
      const q = options.search.toLowerCase();
      list = list.filter(r =>
        r.student?.full_name.toLowerCase().includes(q) ||
        r.student?.roll_number.toLowerCase().includes(q) ||
        (r.student?.combo_name || '').toLowerCase().includes(q)
      );
    }

    return list;
  }

  /**
   * Determine active session according to real-time clock:
   * Morning: 09:15 AM - 11:30 AM (555 to 690 mins)
   * Afternoon: 01:15 PM - 03:30 PM (795 to 930 mins)
   */
  getCurrentSession(): Session {
    const now = new Date();
    const currentMinutes = now.getHours() * 60 + now.getMinutes();
    return currentMinutes >= 690 ? 'afternoon' : 'morning';
  }

  getSessionStatusInfo() {
    const now = new Date();
    const currentMinutes = now.getHours() * 60 + now.getMinutes();

    // Morning Session: 09:15 AM (555 mins) – 11:30 AM (690 mins)
    // Afternoon Session: 01:15 PM (795 mins) – 03:30 PM (930 mins)
    const isMorningActive = currentMinutes >= 555 && currentMinutes < 690;
    const isAfternoonActive = currentMinutes >= 795 && currentMinutes < 930;

    const currentSession: Session = currentMinutes >= 690 ? 'afternoon' : 'morning';

    let morningBadge = 'OPENS AT 09:15 AM';
    let morningBadgeClass = 'badge--na';
    if (isMorningActive) {
      morningBadge = 'ACTIVE SESSION';
      morningBadgeClass = 'badge--present';
    } else if (currentMinutes >= 690) {
      morningBadge = 'SESSION COMPLETED';
      morningBadgeClass = 'badge--secondary text-muted';
    }

    let afternoonBadge = 'OPENS AT 01:15 PM';
    let afternoonBadgeClass = 'badge--na';
    if (isAfternoonActive) {
      afternoonBadge = 'ACTIVE SESSION';
      afternoonBadgeClass = 'badge--present';
    } else if (currentMinutes >= 930) {
      afternoonBadge = 'SESSION COMPLETED';
      afternoonBadgeClass = 'badge--secondary text-muted';
    }

    return {
      currentSession,
      isMorningActive,
      isAfternoonActive,
      morningBadge,
      morningBadgeClass,
      afternoonBadge,
      afternoonBadgeClass
    };
  }

  markAttendanceByQR(token: string, session?: Session): { success: boolean; student?: any; message: string } {
    const activeSession: Session = session || this.getCurrentSession();
    const rawInput = token ? token.trim() : '';

    let student = this.studentService.getStudentByQRToken(rawInput);
    if (!student) {
      student = this.studentService.getStudentByRollNumber(rawInput);
    }
    if (!student) {
      student = this.studentService.getStudentById(rawInput);
    }

    if (!student) {
      return { success: false, message: '❌ Invalid Student QR Code! No registered student matched this token or roll number.' };
    }

    const validStudent: Student = student;
    const todayStr = new Date().toISOString().split('T')[0];
    const records = [...this._records$.value];

    const existing = records.find(r =>
      r.student_id === validStudent.id &&
      r.attendance_date === todayStr &&
      r.session === activeSession
    );

    if (existing && existing.status === 'present') {
      return {
        success: false,
        student: validStudent,
        message: `Attendance already recorded for ${validStudent.full_name} (${validStudent.roll_number}) in ${activeSession} session.`
      };
    }

    const newRecord: AttendanceRecord = {
      id: `rec-scan-${Date.now()}`,
      student_id: validStudent.id,
      session_id: `sess-${activeSession}-${todayStr}`,
      attendance_date: todayStr,
      session: activeSession,
      status: 'present',
      scan_time: new Date().toISOString(),
      marked_by: 'current-mentor-id',
      qr_token_used: token,
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
      student: validStudent
    };

    if (existing) {
      const idx = records.indexOf(existing);
      records[idx] = newRecord;
    } else {
      records.unshift(newRecord);
    }

    this._records$.next(records);

    // Sync marked attendance directly with Supabase
    if (this.supabase.isConfigured) {
      this.supabase.from('attendance').upsert({
        id: newRecord.id,
        student_id: validStudent.id,
        session_id: `sess-${activeSession}-${todayStr}`,
        attendance_date: todayStr,
        session: activeSession,
        status: 'present',
        scan_time: newRecord.scan_time,
        marked_by: 'current-mentor-id',
        created_at: newRecord.created_at,
        updated_at: newRecord.updated_at
      }).then(({ error }) => {
        if (error) console.warn('Supabase attendance sync error:', error.message || error);
      });
    }

    this.notificationService.addNotification(
      'attendance_marked',
      'Attendance Verified',
      `Present verification recorded for ${validStudent.full_name} (${validStudent.roll_number}) [${activeSession.toUpperCase()}]`
    );

    return {
      success: true,
      student: validStudent,
      message: `✓ Attendance Marked: ${validStudent.full_name} (${validStudent.roll_number}) - ${activeSession.toUpperCase()} Session`
    };
  }

  closeSessionAndMarkAbsentees(session?: Session): { absenteesMarked: number } {
    const targetSession: Session = session || this.getCurrentSession();
    const todayStr = new Date().toISOString().split('T')[0];
    const students = this.studentService.getStudents();
    const records = [...this._records$.value];
    const dbAbsentees: any[] = [];

    let absenteesCount = 0;

    students.forEach(stud => {
      const existing = records.find(r =>
        r.student_id === stud.id &&
        r.attendance_date === todayStr &&
        r.session === targetSession
      );

      if (!existing || existing.status === 'absent') {
        absenteesCount++;
        const recId = existing ? existing.id : `rec-abs-${targetSession}-${todayStr}-${stud.id}`;
        const absentRecord: AttendanceRecord = {
          id: recId,
          student_id: stud.id,
          session_id: `sess-${targetSession}-${todayStr}`,
          attendance_date: todayStr,
          session: targetSession,
          status: 'absent',
          scan_time: undefined,
          marked_by: 'system-auto-close',
          created_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
          student: stud
        };

        dbAbsentees.push({
          id: recId,
          student_id: stud.id,
          session_id: `sess-${targetSession}-${todayStr}`,
          attendance_date: todayStr,
          session: targetSession,
          status: 'absent',
          marked_by: 'system-auto-close',
          created_at: absentRecord.created_at,
          updated_at: absentRecord.updated_at
        });

        if (existing) {
          const idx = records.indexOf(existing);
          records[idx] = absentRecord;
        } else {
          records.push(absentRecord);
        }
      }
    });

    this._records$.next(records);

    if (this.supabase.isConfigured && dbAbsentees.length > 0) {
      this.supabase.from('attendance').upsert(dbAbsentees, { onConflict: 'student_id,attendance_date,session' }).then(({ error }) => {
        if (error) console.warn('Supabase absentee sync error:', error.message || error);
      });
    }

    // 1. Send In-App Database Notifications to each student
    if (absenteesCount > 0) {
      students.forEach(stud => {
        const isAbsent = records.some(r =>
          r.student_id === stud.id &&
          r.attendance_date === todayStr &&
          r.session === targetSession &&
          r.status === 'absent'
        );
        if (isAbsent) {
          this.notificationService.addNotification(
            'absent_alert',
            '⚠️ Marked ABSENT Notification',
            `Notice: You were marked ABSENT for ${targetSession.toUpperCase()} session on ${todayStr}. Please review your attendance record.`,
            '/student/dashboard',
            stud.user_id || stud.id
          );
        }
      });
    }

    // 2. Send Direct Email Absent Alerts to all students
    if (absenteesCount > 0) {
      const absenteesWithEmail = students
        .filter(s => {
          const rec = records.find(r =>
            r.student_id === s.id &&
            r.attendance_date === todayStr &&
            r.session === targetSession &&
            r.status === 'absent'
          );
          return rec && s.email;
        })
        .map(s => ({
          id: s.id,
          full_name: s.full_name,
          roll_number: s.roll_number,
          email: s.email
        }));

      if (absenteesWithEmail.length > 0) {
        this.emailService.sendBulkAbsentEmails(
          absenteesWithEmail,
          targetSession,
          todayStr
        ).then(emailResults => {
          const sent = emailResults.filter(r => r.success).length;
          console.log(`[Direct Email] Sent ${sent} absent alert emails to student database addresses.`);
        });
      }
    }

    // 3. Send SMS absent alerts to all students with a registered phone number
    if (absenteesCount > 0) {
      const absenteesWithPhone = students
        .filter(s => {
          const rec = records.find(r =>
            r.student_id === s.id &&
            r.attendance_date === todayStr &&
            r.session === targetSession &&
            r.status === 'absent'
          );
          return rec && s.phone;
        })
        .map(s => ({
          id: s.id,
          full_name: s.full_name,
          roll_number: s.roll_number,
          phone: s.phone
        }));

      if (absenteesWithPhone.length > 0) {
        this.smsService.sendBulkAbsentAlerts(
          absenteesWithPhone,
          targetSession,
          todayStr
        ).then(results => {
          const sent = results.filter(r => r.success).length;
          const failed = results.filter(r => !r.success && r.phone !== 'N/A').length;
          console.log(`[SMS] Absent alerts: ${sent} sent, ${failed} failed, ${results.length - sent - failed} skipped (no phone)`);
        });
      }
    }

    // 4. Send Comprehensive Session Attendance Report (Present and Absent students) to Admin, HODs, and Mentors
    const presentStudents = students.filter(s => {
      const rec = records.find(r =>
        r.student_id === s.id &&
        r.attendance_date === todayStr &&
        r.session === targetSession &&
        r.status === 'present'
      );
      return !!rec;
    });

    const absentStudents = students.filter(s => {
      const rec = records.find(r =>
        r.student_id === s.id &&
        r.attendance_date === todayStr &&
        r.session === targetSession &&
        r.status === 'absent'
      );
      return !!rec;
    });

    const branchBreakdown = this.calculateBranchBreakdownForSession(students, records, todayStr, targetSession);
    const branches = this.studentService.getBranches();

    // 4. Autosync into the single Master Spreadsheet and attach to email
    let sessionAttachments: Array<{ filename: string; content: string; encoding?: string; contentType?: string }> = [];
    try {
      let base64: string | null = null;
      let syncedBranches = 0;
      let studentsUpdated = 0;

      // Primary: autoSync merges today's data into existing master sheet
      try {
        const syncResult = this.excelService.autoSyncMasterSheet(
          students,
          records,
          branches,
          targetSession,
          todayStr
        );
        base64 = syncResult.base64;
        syncedBranches = syncResult.syncedBranches;
        studentsUpdated = syncResult.studentsUpdated;
        console.log(`[Master Sheet Auto-Sync] Synced ${syncedBranches} branches & updated ${studentsUpdated} student cells for ${targetSession.toUpperCase()} session.`);
      } catch (syncErr) {
        console.warn('[Master Sheet] autoSyncMasterSheet failed, building fresh sheet as fallback:', syncErr);
      }

      // Fallback: if autoSync failed or returned empty, build a fresh workbook from scratch
      if (!base64) {
        try {
          const uniqueDates = Array.from(new Set([...records.map((r: any) => r.attendance_date), todayStr])).filter(Boolean).sort();
          base64 = this.excelService.buildAndSerializeBase64(students, records, branches, uniqueDates as string[]);
          console.log('[Master Sheet Fallback] Built fresh workbook from scratch for attachment.');
        } catch (freshErr) {
          console.error('[Master Sheet Fallback] Could not build fresh workbook either:', freshErr);
        }
      }

      if (base64) {
        sessionAttachments = [{
          filename: `TechWing_Master_Attendance_${targetSession.toUpperCase()}_${todayStr}.xlsx`,
          content: base64,
          encoding: 'base64',
          contentType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
        }];
      } else {
        console.error('[Master Sheet] Could not generate XLSX attachment — email will be sent WITHOUT the sheet.');
      }
    } catch (sheetErr) {
      console.error('[Master Sheet] Unexpected error during sheet generation:', sheetErr);
    }

    this.emailService.sendSessionAttendanceReport(
      targetSession,
      todayStr,
      presentStudents,
      absentStudents,
      branchBreakdown,
      [],
      sessionAttachments,
      students  // ← pass all enrolled students for per-branch table
    ).then(res => {
      console.log(`[Email Report] Dispatched session attendance report & attached master sheet to Admin (${res.adminSent}), HODs (${res.hodsSent}), Mentors (${res.mentorsSent})`);
    });

    return { absenteesMarked: absenteesCount };
  }

  /**
   * Helper to calculate session breakdown per engineering branch
   */
  calculateBranchBreakdownForSession(students: Student[], records: AttendanceRecord[], dateStr: string, session: Session) {
    const branches = this.studentService.getBranches();
    return branches.map(br => {
      const bStudents = students.filter(s => s.branch_id === br.id || (s.branch?.code || '').toUpperCase() === (br.code || '').toUpperCase());
      const bPresent = bStudents.filter(s => {
        const rec = records.find(r => r.student_id === s.id && r.attendance_date === dateStr && r.session === session && r.status === 'present');
        return !!rec;
      }).length;
      const bAbsent = bStudents.length - bPresent;
      const pct = bStudents.length > 0 ? Math.round((bPresent / bStudents.length) * 100) : 0;
      return {
        name: br.name,
        code: br.code,
        count: bStudents.length,
        present: bPresent,
        absent: bAbsent,
        pct
      };
    });
  }

  /**
   * Public action to trigger immediate Session Attendance Email Report to Admin, HODs & Mentors
   */
  async sendSessionEmailReport(session?: Session, date?: string): Promise<{ success: boolean; message: string; details: any }> {
    const targetSession: Session = session || this.getCurrentSession();
    const targetDate: string = date || new Date().toISOString().split('T')[0];

    // Ensure absentees are marked in state and Supabase before calculating report
    this.ensureSessionAbsenteesMarked(targetSession, targetDate);

    const students = this.studentService.getStudents();
    const records = [...this._records$.value];
    const branches = this.studentService.getBranches();

    const presentStudents = students.filter(s => {
      const rec = records.find(r =>
        r.student_id === s.id &&
        r.attendance_date === targetDate &&
        r.session === targetSession &&
        r.status === 'present'
      );
      return !!rec;
    });

    const absentStudents = students.filter(s => {
      const rec = records.find(r =>
        r.student_id === s.id &&
        r.attendance_date === targetDate &&
        r.session === targetSession &&
        r.status === 'absent'
      );
      return !!rec;
    });

    const branchBreakdown = this.calculateBranchBreakdownForSession(students, records, targetDate, targetSession);

    // Autosync into the single Master Spreadsheet and attach to email
    let sessionAttachments: Array<{ filename: string; content: string; encoding?: string; contentType?: string }> = [];
    try {
      let base64: string | null = null;

      // Primary: autoSync merges today's data into existing master sheet
      try {
        const syncResult = this.excelService.autoSyncMasterSheet(
          students,
          records,
          branches,
          targetSession,
          targetDate
        );
        base64 = syncResult.base64;
        console.log(`[Master Sheet Auto-Sync] Synced ${syncResult.syncedBranches} branches for ${targetSession.toUpperCase()} session.`);
      } catch (syncErr) {
        console.warn('[Master Sheet] autoSyncMasterSheet failed, building fresh sheet as fallback:', syncErr);
      }

      // Fallback: build a fresh workbook from scratch
      if (!base64) {
        try {
          const uniqueDates = Array.from(new Set([...records.map((r: any) => r.attendance_date), targetDate])).filter(Boolean).sort();
          base64 = this.excelService.buildAndSerializeBase64(students, records, branches, uniqueDates as string[]);
          console.log('[Master Sheet Fallback] Built fresh workbook from scratch for attachment.');
        } catch (freshErr) {
          console.error('[Master Sheet Fallback] Could not build fresh workbook either:', freshErr);
        }
      }

      if (base64) {
        sessionAttachments = [{
          filename: `TechWing_Master_Attendance_${targetSession.toUpperCase()}_${targetDate}.xlsx`,
          content: base64,
          encoding: 'base64',
          contentType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
        }];
      } else {
        console.error('[Master Sheet] Could not generate XLSX attachment — email will be sent WITHOUT the sheet.');
      }
    } catch (sheetErr) {
      console.error('[Master Sheet] Unexpected error during sheet generation:', sheetErr);
    }

    const res = await this.emailService.sendSessionAttendanceReport(
      targetSession,
      targetDate,
      presentStudents,
      absentStudents,
      branchBreakdown,
      [],
      sessionAttachments,
      students  // ← pass all enrolled students for per-branch table
    );

    return {
      success: true,
      message: `Session report and master attendance sheet sent to Admin, HODs, and Mentors!`,
      details: res
    };
  }

  getStudentDailyList(studentId: string, month?: number, year?: number): DailyAttendance[] {
    try {
      const allRecords = this._records$.value || [];
      const records = allRecords.filter(r => r && r.student_id === studentId);
      const map = new Map<string, DailyAttendance>();

      // 1. Process all explicit records for this student
      records.forEach(r => {
        if (!r || !r.attendance_date) return;
        const d = String(r.attendance_date);
        if (!map.has(d)) {
          map.set(d, { date: d, morning: null, afternoon: null, final_status: 'na' });
        }
        const item = map.get(d)!;
        if (r.session === 'morning') item.morning = r.status;
        if (r.session === 'afternoon') item.afternoon = r.status;
      });

      // 2. Identify all session windows conducted system-wide
      const conductedDatesMap = new Map<string, { morning: boolean; afternoon: boolean }>();
      allRecords.forEach(r => {
        if (!r || !r.attendance_date) return;
        const d = String(r.attendance_date);
        if (!conductedDatesMap.has(d)) {
          conductedDatesMap.set(d, { morning: false, afternoon: false });
        }
        const s = conductedDatesMap.get(d)!;
        if (r.session === 'morning') s.morning = true;
        if (r.session === 'afternoon') s.afternoon = true;
      });

      // 3. If a session was conducted on date 'd' and student was NOT scanned, mark as absent
      conductedDatesMap.forEach((sessions, d) => {
        if (!map.has(d)) {
          map.set(d, { date: d, morning: null, afternoon: null, final_status: 'na' });
        }
        const item = map.get(d)!;
        if (sessions.morning && !item.morning) {
          item.morning = 'absent';
        }
        if (sessions.afternoon && !item.afternoon) {
          item.afternoon = 'absent';
        }
      });

      // 4. If month and year specified, ensure all calendar days of that month exist.
      // Remaining unrecorded days default to 'na' (white background in calendar)
      if (month && year) {
        const daysInMonth = new Date(year, month, 0).getDate();
        for (let dayNum = 1; dayNum <= daysInMonth; dayNum++) {
          const dayStr = `${year}-${String(month).padStart(2, '0')}-${String(dayNum).padStart(2, '0')}`;
          if (!map.has(dayStr)) {
            map.set(dayStr, {
              date: dayStr,
              morning: null,
              afternoon: null,
              final_status: 'na'
            });
          }
        }
      }

      // 5. Calculate final status for each day:
      // - If QR was scanned and marked 'present' -> 'present' (Green)
      // - Else if marked 'late' -> 'late' (Yellow)
      // - Else if marked 'absent' -> 'absent' (Red)
      // - All remaining / unrecorded days -> 'na' (White Color)
      const list = Array.from(map.values()).map(item => {
        let final_status: AttendanceStatus = 'na';

        if (item.morning === 'present' || item.afternoon === 'present') {
          final_status = 'present';
        } else if (item.morning === 'late' || item.afternoon === 'late') {
          final_status = 'late';
        } else if (item.morning === 'absent' || item.afternoon === 'absent') {
          final_status = 'absent';
        } else {
          final_status = 'na'; // Remaining / Unmarked -> White
        }

        return {
          date: item.date,
          morning: item.morning,
          afternoon: item.afternoon,
          final_status
        };
      });

      // Sort calendar days in ascending order (Day 1 to 31) for natural monthly calendar view
      let filtered = list.sort((a, b) => a.date.localeCompare(b.date));

      if (month && year) {
        filtered = filtered.filter(item => {
          const parts = item.date.split('-');
          return Number(parts[0]) === year && Number(parts[1]) === month;
        });
      }

      return filtered;
    } catch (e) {
      return [];
    }
  }

  getStudentSummary(studentId: string, month?: number, year?: number): AttendanceSummary {
    try {
      const dailyList = this.getStudentDailyList(studentId, month, year);
      
      const presentDays = dailyList.filter(d => d.final_status === 'present').length;
      const lateDays = dailyList.filter(d => d.final_status === 'late').length;
      const absentDays = dailyList.filter(d => d.final_status === 'absent').length;

      // Only conducted sessions count towards total days so remaining white days do not penalize student
      const conductedDays = presentDays + lateDays + absentDays;
      const totalDays = conductedDays > 0 ? conductedDays : 0;

      const percentage = conductedDays > 0 ? Math.round(((presentDays + lateDays) / conductedDays) * 100) : 100;

      let streak = 0;
      let maxStreak = 0;
      for (const rec of dailyList) {
        if (rec.final_status === 'present' || rec.final_status === 'late') {
          streak++;
          if (streak > maxStreak) maxStreak = streak;
        } else if (rec.final_status === 'absent') {
          streak = 0;
        }
      }

      return {
        student_id: studentId,
        total_days: totalDays,
        present_days: presentDays,
        absent_days: absentDays,
        late_days: lateDays,
        percentage,
        current_streak: streak,
        longest_streak: maxStreak,
        month: month ? String(month) : undefined,
        year: year ? year : undefined
      };
    } catch (e) {
      return {
        student_id: studentId,
        total_days: 0,
        present_days: 0,
        absent_days: 0,
        late_days: 0,
        percentage: 100,
        current_streak: 0,
        longest_streak: 0
      };
    }
  }

  getDashboardStats(branchId?: string): DashboardStats {
    try {
      let students = this.studentService.getStudents() || [];
      if (branchId) {
        students = students.filter(s => s && (s.branch_id === branchId || s.branch?.code === branchId));
      }
      const branches = this.studentService.getBranches() || [];
      const batches = this.studentService.getBatches() || [];
      const todayStr = new Date().toISOString().split('T')[0];
      const records = this._records$.value || [];
      const studentIds = new Set(students.map(s => s.id));

      const todayRecords = records.filter(r => r && String(r.attendance_date) === todayStr && studentIds.has(r.student_id));

      const presentStudentIds = new Set(
        todayRecords.filter(r => r && r.status === 'present').map(r => r.student_id)
      );
      // Only count students who have an explicit 'absent' record today.
      // Do NOT count students who simply haven't scanned yet as absent.
      const absentStudentIds = new Set(
        todayRecords.filter(r => r && r.status === 'absent').map(r => r.student_id)
      );
      const presentToday = presentStudentIds.size;
      const absentToday = absentStudentIds.size;
      const totalStudents = students.length;
      const percentage = totalStudents > 0 ? Math.round((presentToday / totalStudents) * 100) : 0;

      let lowCount = 0;
      students.forEach(s => {
        if (s && s.id) {
          const sum = this.getStudentSummary(s.id);
          if (sum.percentage < 75) lowCount++;
        }
      });

      const sessionInfo = this.getSessionStatusInfo();

      return {
        total_students: totalStudents,
        present_today: presentToday,
        absent_today: absentToday,
        attendance_percentage: percentage,
        total_branches: branches.length,
        total_batches: batches.length,
        low_attendance_count: lowCount,
        morning_session_open: sessionInfo.isMorningActive,
        afternoon_session_open: sessionInfo.isAfternoonActive
      };
    } catch (err) {
      console.warn('Dashboard stats fallback:', err);
      return {
        total_students: 0,
        present_today: 0,
        absent_today: 0,
        attendance_percentage: 0,
        total_branches: 0,
        total_batches: 0,
        low_attendance_count: 0,
        morning_session_open: false,
        afternoon_session_open: false
      };
    }
  }

  requestCorrection(recordId: string, studentId: string, reqStatus: AttendanceStatus, reason: string): void {
    const current = this._corrections$.value;
    const rec = this._records$.value.find(r => r.id === recordId);

    const newCorr: AttendanceCorrection = {
      id: `corr-${Date.now()}`,
      attendance_record_id: recordId,
      student_id: studentId,
      requested_by: 'current-mentor-id',
      original_status: rec?.status || 'absent',
      requested_status: reqStatus,
      reason,
      status: 'pending',
      requested_at: new Date().toISOString(),
      student: rec?.student
    };

    this._corrections$.next([newCorr, ...current]);

    if (this.supabase.isConfigured) {
      const { student: _s, ...dbCorr } = newCorr;
      this.supabase.from('attendance_corrections').insert([dbCorr]).then(({ error }) => {
        if (error) console.warn('Supabase correction insert error:', error.message || error);
      });
    }
  }

  /**
   * Bulk delete attendance records by their IDs.
   * Removes from local state immediately and syncs deletion to Supabase.
   */
  deleteRecords(ids: string[]): void {
    if (!ids || ids.length === 0) return;
    const idSet = new Set(ids);
    const updated = this._records$.value.filter(r => !idSet.has(r.id));
    this._records$.next(updated);

    if (this.supabase.isConfigured) {
      this.supabase.from('attendance').delete().in('id', ids).then(({ error }) => {
        if (error) console.warn('Supabase bulk delete error:', error.message || error);
      });
    }
  }

  resolveCorrection(id: string, status: CorrectionStatus, notes?: string): void {
    const current = [...this._corrections$.value];
    const idx = current.findIndex(c => c.id === id);
    if (idx === -1) return;

    current[idx] = {
      ...current[idx],
      status,
      admin_notes: notes,
      resolved_at: new Date().toISOString()
    };

    if (status === 'approved') {
      const recId = current[idx].attendance_record_id;
      const records = [...this._records$.value];
      const rIdx = records.findIndex(r => r.id === recId);
      if (rIdx !== -1) {
        records[rIdx].status = current[idx].requested_status;
        records[rIdx].updated_at = new Date().toISOString();
        this._records$.next(records);
      }
    }

    this._corrections$.next(current);

    if (this.supabase.isConfigured) {
      this.supabase.from('attendance_corrections').update({
        status,
        admin_notes: notes,
        resolved_at: current[idx].resolved_at
      }).eq('id', id).then(({ error }) => {
        if (error) console.warn('Supabase correction update error:', error.message || error);
      });

      if (status === 'approved') {
        const recId = current[idx].attendance_record_id;
        this.supabase.from('attendance').update({
          status: current[idx].requested_status,
          updated_at: new Date().toISOString()
        }).eq('id', recId).then(({ error }) => {
          if (error) console.warn('Supabase record status update error:', error.message || error);
        });
      }
    }
  }
}
