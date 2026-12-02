import { Component, OnInit, OnDestroy } from '@angular/core';
import { AttendanceService } from '../../core/services/attendance.service';
import { StudentService } from '../../core/services/student.service';
import { ArchiveService } from '../../core/services/archive.service';
import { ExcelService } from '../../core/services/excel.service';
import { ToastService } from '../../core/services/toast.service';
import { DashboardStats, AttendanceRecord, Student } from '../../models';

export interface BranchStat {
  id: string;
  name: string;
  code: string;
  count: number;
  pct: number;
  color: string;
}

@Component({
  selector: 'app-admin-dashboard',
  templateUrl: './admin-dashboard.component.html',
  styleUrls: ['./admin-dashboard.component.scss']
})
export class AdminDashboardComponent implements OnInit, OnDestroy {
  stats: DashboardStats | null = null;
  recentRecords: AttendanceRecord[] = [];
  branchBreakdown: BranchStat[] = [];
  todayStr: string = new Date().toISOString().split('T')[0];
  isArchiving = false;
  sessionInfo: any = null;
  private sessionTimer: any = null;

  // Sheet Sync & Email Report Modal State
  showSheetSyncModal = false;
  showEmailReportModal = false;
  isSendingEmailReport = false;
  isSyncingSheet = false;
  syncResult: any = null;
  selectedOldSheetFile: File | null = null;
  selectedOldSheetName: string = '';

  constructor(
    private attendanceService: AttendanceService,
    private studentService: StudentService,
    private archiveService: ArchiveService,
    private excelService: ExcelService,
    private toastService: ToastService
  ) {}

  ngOnInit(): void {
    this.sessionInfo = this.attendanceService.getSessionStatusInfo();
    this.refreshDashboardData();

    // Keep session status synchronized every 15 seconds
    this.sessionTimer = setInterval(() => {
      this.sessionInfo = this.attendanceService.getSessionStatusInfo();
    }, 15000);

    this.attendanceService.records$.subscribe(() => {
      this.refreshDashboardData();
    });
    this.studentService.students$.subscribe(() => {
      this.refreshDashboardData();
    });
    this.studentService.branches$.subscribe(() => {
      this.refreshDashboardData();
    });
  }

  ngOnDestroy(): void {
    if (this.sessionTimer) {
      clearInterval(this.sessionTimer);
    }
  }

  private refreshDashboardData(): void {
    try {
      this.sessionInfo = this.attendanceService.getSessionStatusInfo();
      this.stats = this.attendanceService.getDashboardStats();
      this.recentRecords = (this.attendanceService.getRecords() || []).slice(0, 10);
      this.calculateBranchBreakdown();
    } catch (e) {
      console.warn('Dashboard data refresh error:', e);
    }
  }

  private calculateBranchBreakdown(): void {
    const branches = this.studentService.getBranches();
    const students = this.studentService.getStudents();
    const allRecords = this.attendanceService.getRecords();

    const branchColors: { [code: string]: string } = {
      CSC: '#8B5CF6',
      ECE: '#3B82F6',
      EEE: '#10B981',
      CSE: '#E2661A',
      'CSE(SPE)': '#F59E0B',
      CSM: '#EC4899',
      CDS: '#06B6D4',
      IT: '#64748B',
      MECH: '#64748B',
      CIVIL: '#64748B'
    };

    const branchDisplayNames: { [code: string]: string } = {
      CSC: 'Cyber Security (CSC)',
      ECE: 'Electronics (ECE)',
      EEE: 'Electrical (EEE)',
      CSE: 'Computer Science (CSE)',
      'CSE(SPE)': 'CSE Specialization (CSE(SPE))',
      CSM: 'AI & ML (CSM)',
      CDS: 'Data Science (CDS)',
      IT: 'Information Tech (IT)',
      MECH: 'Mechanical (MECH)',
      CIVIL: 'Civil (CIVIL)'
    };

    this.branchBreakdown = branches.map(br => {
      const code = br.code?.toUpperCase() || 'OTHER';
      const branchStudents = students.filter(s =>
        s.branch_id === br.id ||
        s.branch?.id === br.id ||
        (s.branch?.code && s.branch.code.toUpperCase() === code)
      );

      const studentIds = new Set(branchStudents.map(s => s.id));
      const branchRecords = allRecords.filter(r => studentIds.has(r.student_id));

      const presentCount = branchRecords.filter(r => r.status === 'present').length;
      const lateCount = branchRecords.filter(r => r.status === 'late').length;
      const conductedCount = branchRecords.filter(r => r.status === 'present' || r.status === 'late' || r.status === 'absent').length;

      let pct = 0;
      if (conductedCount > 0) {
        pct = Math.round(((presentCount + lateCount) / conductedCount) * 100);
      } else if (branchStudents.length > 0) {
        pct = 100;
      } else {
        pct = 0;
      }

      return {
        id: br.id,
        name: branchDisplayNames[code] || br.name,
        code,
        count: branchStudents.length,
        pct,
        color: branchColors[code] || '#64748B'
      };
    });
  }

  exportTodayReport(): void {
    const records = this.attendanceService.getRecords({ from_date: this.todayStr, to_date: this.todayStr });
    const data = records.map(r => ({
      'Roll Number': r.student?.roll_number,
      'Student Name': r.student?.full_name,
      'Branch': r.student?.branch?.code,
      'Batch': r.student?.batch?.name,
      'Session': r.session.toUpperCase(),
      'Status': r.status.toUpperCase(),
      'Scan Time': r.scan_time ? new Date(r.scan_time).toLocaleTimeString() : 'N/A'
    }));

    this.excelService.exportToExcel(data, `TechWing_Daily_Attendance_${this.todayStr}.xlsx`);
    this.toastService.showSuccess('Daily attendance exported to Excel');
  }

  async triggerMonthlyArchival(): Promise<void> {
    this.isArchiving = true;
    try {
      const monthLabel = 'September 2026';
      await this.archiveService.closeAndArchiveMonth(monthLabel, 9, 2026);
      this.toastService.showSuccess(`Monthly period archived! Downloaded ${monthLabel} ZIP archive to desktop.`);
    } catch (err) {
      this.toastService.showError('Archival failed');
    } finally {
      this.isArchiving = false;
    }
  }

  // --- Branch Sheet Sync & Export Methods ---
  openSheetSyncModal(): void {
    this.showSheetSyncModal = true;
    this.syncResult = null;
    this.selectedOldSheetFile = null;
    this.selectedOldSheetName = '';
  }

  closeSheetSyncModal(): void {
    this.showSheetSyncModal = false;
  }

  downloadBranchAttendanceSheet(): void {
    const students = this.studentService.getStudents();
    const records = this.attendanceService.getRecords();
    const branches = this.studentService.getBranches();

    this.excelService.exportBranchAttendanceWorkbook(
      students,
      records,
      branches,
      undefined,
      'TechWing_Branch_Attendance'
    );
    this.toastService.success(
      'Branch Spreadsheet Downloaded',
      'Created multi-tab Excel workbook formatted with separate branches (CSE, CSM, etc.) and Date Morning/Afternoon columns.'
    );
  }

  onFileDropped(event: any): void {
    event.preventDefault();
    if (event.dataTransfer?.files?.length) {
      this.handleFileSelected(event.dataTransfer.files[0]);
    }
  }

  onFileChange(event: any): void {
    if (event.target?.files?.length) {
      this.handleFileSelected(event.target.files[0]);
    }
  }

  private handleFileSelected(file: File): void {
    if (!file.name.endsWith('.xlsx') && !file.name.endsWith('.xls') && !file.name.endsWith('.csv')) {
      this.toastService.error('Invalid File Type', 'Please upload an Excel spreadsheet (.xlsx or .xls).');
      return;
    }
    this.selectedOldSheetFile = file;
    this.selectedOldSheetName = file.name;
    this.syncResult = null;
  }

  async syncWithOldSheet(): Promise<void> {
    if (!this.selectedOldSheetFile) {
      this.toastService.warning('No File Selected', 'Please select an existing attendance spreadsheet to sync.');
      return;
    }

    this.isSyncingSheet = true;
    try {
      const students = this.studentService.getStudents();
      const records = this.attendanceService.getRecords();
      const branches = this.studentService.getBranches();

      const res = await this.excelService.syncWithOldSheet(
        this.selectedOldSheetFile,
        students,
        records,
        branches,
        this.todayStr
      );

      this.syncResult = res;
      this.toastService.success(
        'Sheet Synced & Downloaded!',
        `Successfully merged today's session attendance into ${res.branchesSynced.length} branches (${res.branchesSynced.join(', ')})!`
      );
    } catch (err: any) {
      console.error('Sheet sync error:', err);
      this.toastService.error('Sync Failed', err?.message || 'Failed to parse and merge spreadsheet.');
    } finally {
      this.isSyncingSheet = false;
    }
  }

  async sendSessionEmailReportNow(): Promise<void> {
    this.isSendingEmailReport = true;
    try {
      const currentSession = this.sessionInfo?.currentSession || 'afternoon';
      const res = await this.attendanceService.sendSessionEmailReport(currentSession, this.todayStr);
      this.toastService.success(
        'Email Dispatched Successfully',
        `Attendance roster delivered directly to Admin (suryakondisetti@ggu.edu.in), HODs, and Mentors!`
      );
      this.showEmailReportModal = false;
    } catch (err: any) {
      this.toastService.error('Email Dispatch Failed', err?.message || 'Could not send report email.');
    } finally {
      this.isSendingEmailReport = false;
    }
  }
}
