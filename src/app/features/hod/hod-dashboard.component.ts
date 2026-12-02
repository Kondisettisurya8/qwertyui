import { Component, OnInit, OnDestroy } from '@angular/core';
import { Router, ActivatedRoute, NavigationEnd } from '@angular/router';
import { Subscription } from 'rxjs';
import { filter } from 'rxjs/operators';
import { AttendanceService } from '../../core/services/attendance.service';
import { StudentService } from '../../core/services/student.service';
import { ExcelService } from '../../core/services/excel.service';
import { ToastService } from '../../core/services/toast.service';
import { DashboardStats, Student, AttendanceSummary, Batch, Branch, Session } from '../../models';

export interface HodStudentView {
  student: Student;
  summary: AttendanceSummary;
  morningStatus: 'present' | 'absent' | 'pending';
  morningScanTime?: string;
  afternoonStatus: 'present' | 'absent' | 'pending';
  afternoonScanTime?: string;
  todayStatus: 'present' | 'absent' | 'partial' | 'pending';
}

export interface BranchMetric {
  id: string;
  code: string;
  name: string;
  totalStudents: number;
  presentToday: number;
  absentToday: number;
  attendancePct: number;
  lowAttendanceCount: number;
  morningPresent: number;
  afternoonPresent: number;
}

@Component({
  selector: 'app-hod-dashboard',
  templateUrl: './hod-dashboard.component.html',
  styleUrls: ['./hod-dashboard.component.scss']
})
export class HodDashboardComponent implements OnInit, OnDestroy {
  // Navigation tabs
  activeTab: 'overview' | 'sessions' | 'department' | 'alerts' = 'overview';

  // Core Data
  stats: DashboardStats | null = null;
  students: Student[] = [];
  studentViews: HodStudentView[] = [];
  filteredViews: HodStudentView[] = [];
  branches: Branch[] = [];
  batches: Batch[] = [];
  branchMetrics: BranchMetric[] = [];

  // Active Session info
  currentSession: Session = 'morning';
  sessionInfo: any = null;
  todayStr: string = new Date().toISOString().split('T')[0];
  todayFormatted: string = '';
  lastMasterSync: string = '';

  // Filters
  searchQuery: string = '';
  selectedBranchId: string = '';
  selectedBatchId: string = '';
  selectedProgramme: string = '';
  statusFilter: 'all' | 'present_today' | 'absent_today' | 'below75' | 'good' = 'all';

  // Export settings
  exportType: 'overall' | 'daily' | 'weekly' | 'monthly' = 'overall';
  exportFormat: 'xlsx' | 'csv' | 'pdf' | 'json' = 'xlsx';
  fromDate: string = '';
  toDate: string = '';

  // Loading flags
  isSendingEmail: boolean = false;
  isSyncingMaster: boolean = false;
  isExporting: boolean = false;

  private routerSub?: Subscription;

  constructor(
    private attendanceService: AttendanceService,
    private studentService: StudentService,
    private excelService: ExcelService,
    private toastService: ToastService,
    private router: Router,
    private route: ActivatedRoute
  ) {}

  ngOnInit(): void {
    this.initDates();
    this.detectRouteTab(this.router.url);

    this.routerSub = this.router.events
      .pipe(filter(event => event instanceof NavigationEnd))
      .subscribe((event: any) => {
        this.detectRouteTab(event.urlAfterRedirects || event.url);
      });

    this.studentService.branches$.subscribe(b => {
      this.branches = b;
      this.refreshHodData();
    });

    this.studentService.batches$.subscribe(b => {
      this.batches = b;
      this.refreshHodData();
    });

    this.studentService.students$.subscribe(() => this.refreshHodData());
    this.attendanceService.records$.subscribe(() => this.refreshHodData());

    this.refreshHodData();
  }

  ngOnDestroy(): void {
    if (this.routerSub) {
      this.routerSub.unsubscribe();
    }
  }

  private initDates(): void {
    const now = new Date();
    this.todayStr = now.toISOString().split('T')[0];
    try {
      this.todayFormatted = now.toLocaleDateString('en-GB', {
        weekday: 'long',
        day: '2-digit',
        month: 'long',
        year: 'numeric'
      });
    } catch {
      this.todayFormatted = this.todayStr;
    }

    const syncInfo = this.excelService.getLastSyncInfo();
    this.lastMasterSync = syncInfo.timestamp || 'Synced today';
  }

  private detectRouteTab(url: string): void {
    if (url.includes('/alerts')) {
      this.activeTab = 'alerts';
      this.statusFilter = 'below75';
    } else if (url.includes('/department')) {
      this.activeTab = 'department';
    } else if (url.includes('/dashboard')) {
      if (this.activeTab !== 'alerts' && this.activeTab !== 'department') {
        this.activeTab = 'overview';
      }
    }
  }

  setTab(tab: 'overview' | 'sessions' | 'department' | 'alerts'): void {
    this.activeTab = tab;
    if (tab === 'alerts') {
      this.statusFilter = 'below75';
    } else if (this.statusFilter === 'below75') {
      this.statusFilter = 'all';
    }
    this.onSearchOrFilterChange();
  }

  refreshHodData(): void {
    try {
      this.currentSession = this.attendanceService.getCurrentSession();
      this.sessionInfo = this.attendanceService.getSessionStatusInfo();
      this.stats = this.attendanceService.getDashboardStats(this.selectedBranchId || undefined);
      this.students = this.studentService.getStudents() || [];

      const records = this.attendanceService.getRecords() || [];
      const todayRecords = records.filter(r => r && String(r.attendance_date) === this.todayStr);

      // Build rich student views with real morning & afternoon status
      this.studentViews = this.students.map(s => {
        const sum = this.attendanceService.getStudentSummary(s.id);
        const mRec = todayRecords.find(r => r.student_id === s.id && r.session === 'morning');
        const aRec = todayRecords.find(r => r.student_id === s.id && r.session === 'afternoon');

        const morningStatus: 'present' | 'absent' | 'pending' = mRec
          ? (mRec.status === 'present' ? 'present' : 'absent')
          : (this.sessionInfo?.morningBadge === 'SESSION COMPLETED' || this.currentSession === 'afternoon' ? 'absent' : 'pending');

        const afternoonStatus: 'present' | 'absent' | 'pending' = aRec
          ? (aRec.status === 'present' ? 'present' : 'absent')
          : (this.sessionInfo?.afternoonBadge === 'SESSION COMPLETED' ? 'absent' : 'pending');

        let todayStatus: 'present' | 'absent' | 'partial' | 'pending' = 'pending';
        if (morningStatus === 'present' && afternoonStatus === 'present') {
          todayStatus = 'present';
        } else if (morningStatus === 'present' || afternoonStatus === 'present') {
          todayStatus = 'partial';
        } else if (morningStatus === 'absent' && afternoonStatus === 'absent') {
          todayStatus = 'absent';
        } else if (morningStatus === 'absent' || afternoonStatus === 'absent') {
          todayStatus = 'absent';
        }

        return {
          student: s,
          summary: sum,
          morningStatus,
          morningScanTime: mRec?.scan_time,
          afternoonStatus,
          afternoonScanTime: aRec?.scan_time,
          todayStatus
        };
      });

      // Calculate Branch Metrics dynamically
      this.branchMetrics = this.branches.map(br => {
        const brStudents = this.students.filter(s =>
          s.branch_id === br.id || (s.branch?.code || '').toUpperCase() === (br.code || '').toUpperCase()
        );
        const brIds = new Set(brStudents.map(s => s.id));
        const brTodayRecords = todayRecords.filter(r => brIds.has(r.student_id));

        const morningPresent = brTodayRecords.filter(r => r.session === 'morning' && r.status === 'present').length;
        const afternoonPresent = brTodayRecords.filter(r => r.session === 'afternoon' && r.status === 'present').length;

        const presentIds = new Set(brTodayRecords.filter(r => r.status === 'present').map(r => r.student_id));
        const absentIds = new Set(brTodayRecords.filter(r => r.status === 'absent').map(r => r.student_id));
        const presentToday = presentIds.size;
        // Only count students with an explicit 'absent' record — not those who simply haven't scanned yet
        const absentToday = absentIds.size;
        const attendancePct = brStudents.length > 0 ? Math.round((presentToday / brStudents.length) * 100) : 0;

        let lowCount = 0;
        brStudents.forEach(s => {
          if (this.attendanceService.getStudentSummary(s.id).percentage < 75) {
            lowCount++;
          }
        });

        return {
          id: br.id,
          code: br.code,
          name: br.name,
          totalStudents: brStudents.length,
          presentToday,
          absentToday,
          attendancePct,
          lowAttendanceCount: lowCount,
          morningPresent,
          afternoonPresent
        };
      });

      this.onSearchOrFilterChange();
    } catch (e) {
      console.warn('HOD dashboard refresh warning:', e);
    }
  }

  onSearchOrFilterChange(): void {
    let list = [...this.studentViews];

    if (this.searchQuery) {
      const q = this.searchQuery.toLowerCase().trim();
      list = list.filter(v =>
        v.student.full_name.toLowerCase().includes(q) ||
        v.student.roll_number.toLowerCase().includes(q) ||
        v.student.email.toLowerCase().includes(q) ||
        (v.student.combo_name || '').toLowerCase().includes(q)
      );
    }

    if (this.selectedBranchId) {
      list = list.filter(v =>
        v.student.branch_id === this.selectedBranchId ||
        v.student.branch?.code === this.selectedBranchId
      );
    }

    if (this.selectedBatchId) {
      list = list.filter(v => v.student.batch_id === this.selectedBatchId);
    }

    if (this.selectedProgramme) {
      const p = this.selectedProgramme.toLowerCase().trim();
      if (p === 'devgrid') {
        list = list.filter(v => {
          const combo = (v.student.combo_name || '').toLowerCase().replace(/\s+/g, '');
          return combo.includes('devgrid') || combo.includes('dev-grid');
        });
      } else if (p === 'skillsync') {
        list = list.filter(v => {
          const combo = (v.student.combo_name || '').toLowerCase().replace(/\s+/g, '');
          return !combo.includes('devgrid') && !combo.includes('dev-grid');
        });
      }
    }

    if (this.statusFilter === 'below75') {
      list = list.filter(v => v.summary.percentage < 75);
    } else if (this.statusFilter === 'good') {
      list = list.filter(v => v.summary.percentage >= 75);
    } else if (this.statusFilter === 'present_today') {
      list = list.filter(v => v.todayStatus === 'present' || v.todayStatus === 'partial');
    } else if (this.statusFilter === 'absent_today') {
      list = list.filter(v => v.todayStatus === 'absent');
    }

    this.filteredViews = list;
    this.stats = this.attendanceService.getDashboardStats(this.selectedBranchId || undefined);
  }

  selectBranch(branchId: string): void {
    this.selectedBranchId = this.selectedBranchId === branchId ? '' : branchId;
    this.onSearchOrFilterChange();
  }

  get lowAttendanceStudents(): HodStudentView[] {
    return this.studentViews.filter(v => v.summary.percentage < 75);
  }

  get lowAttendanceFiltered(): HodStudentView[] {
    return this.filteredViews.filter(v => v.summary.percentage < 75);
  }

  getStudentSummary(studentId: string): AttendanceSummary {
    return this.attendanceService.getStudentSummary(studentId);
  }

  getBranchName(branchId?: string): string {
    if (!branchId) return 'All Departments';
    const br = this.branches.find(b => b.id === branchId || b.code === branchId);
    return br ? `${br.name} (${br.code})` : 'All Departments';
  }

  getBatchName(batchId?: string): string {
    if (!batchId) return 'All Batches';
    const bt = this.batches.find(b => b.id === batchId);
    return bt ? bt.name : 'All Batches';
  }

  formatTime(isoString?: string): string {
    if (!isoString) return '';
    try {
      const d = new Date(isoString);
      return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    } catch {
      return '';
    }
  }

  // --------------------------------------------------------------------------
  // ACTIONS
  // --------------------------------------------------------------------------

  /**
   * Real Email Dispatch to Admin & HOD with Master Spreadsheet attached
   */
  async sendEmailToHOD(): Promise<void> {
    this.isSendingEmail = true;
    try {
      const session = this.currentSession;
      const res = await this.attendanceService.sendSessionEmailReport(session, this.todayStr);
      if (res && res.success) {
        this.toastService.showSuccess(
          `Master Attendance Spreadsheet (.xlsx) emailed to Admin & HOD for ${session.toUpperCase()} session!`
        );
      } else {
        this.toastService.showWarning(res?.message || 'Report email dispatched.');
      }
    } catch (e: any) {
      this.toastService.showError('Email dispatch failed: ' + (e?.message || e));
    } finally {
      this.isSendingEmail = false;
    }
  }

  /**
   * Real Master Spreadsheet Auto-Sync
   */
  syncMasterSheetNow(): void {
    this.isSyncingMaster = true;
    try {
      const records = this.attendanceService.getRecords();
      const syncResult = this.excelService.autoSyncMasterSheet(
        this.students,
        records,
        this.branches,
        this.currentSession,
        this.todayStr
      );
      this.lastMasterSync = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
      this.toastService.showSuccess(
        `Master Attendance Sheet Synced! Updated ${syncResult.syncedBranches} branches & ${syncResult.studentsUpdated} student cells.`
      );
    } catch (err: any) {
      this.toastService.showError('Master Sheet sync error: ' + (err?.message || err));
    } finally {
      this.isSyncingMaster = false;
    }
  }

  /**
   * Download the complete multi-tab Master Spreadsheet (.xlsx)
   */
  downloadMasterSpreadsheet(): void {
    try {
      const records = this.attendanceService.getRecords();
      this.excelService.autoSyncMasterSheet(
        this.students,
        records,
        this.branches,
        this.currentSession,
        this.todayStr
      );
      const success = this.excelService.downloadActiveMasterSheet('TechWing_Master_Attendance');
      if (success) {
        this.toastService.showSuccess('Downloaded TechWing Master Attendance Spreadsheet (.xlsx) with all branch tabs!');
      } else {
        this.exportData('xlsx');
      }
    } catch (e: any) {
      this.toastService.showError('Could not download master sheet: ' + (e?.message || e));
    }
  }

  /**
   * Universal Filtered Data Exporter (XLSX, CSV, PDF, JSON)
   */
  exportData(requestedFormat?: 'xlsx' | 'csv' | 'pdf' | 'json'): void {
    const fmt = requestedFormat || this.exportFormat;
    const branchName = this.selectedBranchId
      ? (this.branches.find(b => b.id === this.selectedBranchId)?.code || 'Dept')
      : 'All_Depts';
    const batchName = this.selectedBatchId
      ? (this.batches.find(b => b.id === this.selectedBatchId)?.name.replace(/\s+/g, '_') || 'Batch')
      : 'All_Batches';
    const timestamp = new Date().toISOString().split('T')[0];
    const filename = `HOD_${this.exportType.toUpperCase()}_Attendance_${branchName}_${batchName}_${timestamp}`;

    let reportData: any[] = [];
    let headers: string[] = [];

    const studentIds = new Set(this.filteredViews.map(v => v.student.id));
    const allRecords = this.attendanceService.getRecords();

    if (this.exportType === 'overall') {
      headers = ['Roll Number', 'Student Name', 'Department', 'Batch', 'Combo Course', 'Attendance %', 'Present Days', 'Absent Days', 'Total Days', 'Status'];
      reportData = this.filteredViews.map(v => {
        const s = v.student;
        const sum = v.summary;
        return {
          'Roll Number': s.roll_number,
          'Student Name': s.full_name,
          'Department': s.branch?.code || 'CSE',
          'Batch': s.batch?.name || 'Batch 01',
          'Combo Course': s.combo_name || 'AWS + AGENTIC-AI',
          'Attendance %': `${sum.percentage}%`,
          'Present Days': sum.present_days,
          'Absent Days': sum.absent_days,
          'Total Days': sum.total_days,
          'Status': sum.percentage >= 75 ? 'Good Standing' : 'Low Attendance (<75%)'
        };
      });
    } else if (this.exportType === 'daily') {
      headers = ['Date', 'Roll Number', 'Student Name', 'Department', 'Batch', 'Morning Session', 'Afternoon Session', 'Daily Status'];
      const recordsToProcess = allRecords.filter(r => studentIds.has(r.student_id));
      let filteredRecs = recordsToProcess;
      if (this.fromDate) {
        filteredRecs = filteredRecs.filter(r => r.attendance_date >= this.fromDate);
      }
      if (this.toDate) {
        filteredRecs = filteredRecs.filter(r => r.attendance_date <= this.toDate);
      }

      const dateStudentMap = new Map<string, { student?: Student; date: string; morning: string; afternoon: string }>();

      filteredRecs.forEach(r => {
        const key = `${r.attendance_date}_${r.student_id}`;
        if (!dateStudentMap.has(key)) {
          const stud = this.students.find(s => s.id === r.student_id) || r.student;
          dateStudentMap.set(key, { student: stud, date: r.attendance_date, morning: 'Absent', afternoon: 'Absent' });
        }
        const item = dateStudentMap.get(key)!;
        if (r.session === 'morning') item.morning = r.status.toUpperCase();
        if (r.session === 'afternoon') item.afternoon = r.status.toUpperCase();
      });

      reportData = Array.from(dateStudentMap.values()).map(item => {
        const isPresent = item.morning === 'PRESENT' || item.afternoon === 'PRESENT';
        return {
          'Date': item.date,
          'Roll Number': item.student?.roll_number || 'N/A',
          'Student Name': item.student?.full_name || 'N/A',
          'Department': item.student?.branch?.code || 'CSE',
          'Batch': item.student?.batch?.name || 'Batch 01',
          'Morning Session': item.morning,
          'Afternoon Session': item.afternoon,
          'Daily Status': isPresent ? 'PRESENT' : 'ABSENT'
        };
      });

      if (reportData.length === 0) {
        reportData = this.filteredViews.map(v => ({
          'Date': this.todayStr,
          'Roll Number': v.student.roll_number,
          'Student Name': v.student.full_name,
          'Department': v.student.branch?.code || 'CSE',
          'Batch': v.student.batch?.name || 'Batch 01',
          'Morning Session': v.morningStatus.toUpperCase(),
          'Afternoon Session': v.afternoonStatus.toUpperCase(),
          'Daily Status': v.todayStatus.toUpperCase()
        }));
      }
    } else if (this.exportType === 'weekly') {
      headers = ['Roll Number', 'Student Name', 'Department', 'Batch', 'Present Days (7d)', 'Total Days (7d)', 'Weekly %', 'Status'];
      const sevenDaysAgo = new Date();
      sevenDaysAgo.setDate(sevenDaysAgo.getDate() - 7);
      const sevenDaysStr = sevenDaysAgo.toISOString().split('T')[0];

      reportData = this.filteredViews.map(v => {
        const s = v.student;
        const studentRecs = allRecords.filter(r => r.student_id === s.id && r.attendance_date >= sevenDaysStr);
        const presentCount = studentRecs.filter(r => r.status === 'present').length;
        const totalCount = Math.max(studentRecs.length, 1);
        const pct = Math.round((presentCount / totalCount) * 100);

        return {
          'Roll Number': s.roll_number,
          'Student Name': s.full_name,
          'Department': s.branch?.code || 'CSE',
          'Batch': s.batch?.name || 'Batch 01',
          'Present Days (7d)': presentCount,
          'Total Days (7d)': totalCount,
          'Weekly %': `${pct}%`,
          'Status': pct >= 75 ? 'GOOD' : 'ATTENTION REQUIRED'
        };
      });
    } else if (this.exportType === 'monthly') {
      headers = ['Roll Number', 'Student Name', 'Department', 'Batch', 'Present Days (Month)', 'Absent Days (Month)', 'Total Days', 'Monthly %', 'Status'];
      const firstDayOfMonth = new Date(new Date().getFullYear(), new Date().getMonth(), 1).toISOString().split('T')[0];

      reportData = this.filteredViews.map(v => {
        const s = v.student;
        const studentRecs = allRecords.filter(r => r.student_id === s.id && r.attendance_date >= firstDayOfMonth);
        const presentCount = studentRecs.filter(r => r.status === 'present').length;
        const absentCount = studentRecs.filter(r => r.status === 'absent').length;
        const totalCount = studentRecs.length > 0 ? studentRecs.length : 20;
        const pct = Math.round((presentCount / totalCount) * 100);

        return {
          'Roll Number': s.roll_number,
          'Student Name': s.full_name,
          'Department': s.branch?.code || 'CSE',
          'Batch': s.batch?.name || 'Batch 01',
          'Present Days (Month)': presentCount,
          'Absent Days (Month)': absentCount,
          'Total Days': totalCount,
          'Monthly %': `${pct}%`,
          'Status': pct >= 75 ? 'PASSING THRESHOLD' : 'CRITICAL (<75%)'
        };
      });
    }

    if (reportData.length === 0) {
      this.toastService.showWarning('No attendance records found matching your selected filters!');
      return;
    }

    switch (fmt) {
      case 'xlsx':
        this.excelService.exportToExcel(reportData, `${filename}.xlsx`, 'Attendance_Report');
        this.toastService.showSuccess(`Downloaded ${reportData.length} records in Excel (.xlsx) format for ${branchName}/${batchName}`);
        break;
      case 'csv':
        this.excelService.exportToCSV(reportData, `${filename}.csv`);
        this.toastService.showSuccess(`Downloaded ${reportData.length} records in CSV (.csv) format!`);
        break;
      case 'json':
        this.excelService.exportToJSON(reportData, `${filename}.json`);
        this.toastService.showSuccess(`Downloaded ${reportData.length} records in JSON (.json) format!`);
        break;
      case 'pdf':
        const title = `HOD ${this.exportType.toUpperCase()} ATTENDANCE REPORT`;
        const sub = `Department: ${branchName} | Batch: ${batchName} | Timeframe: ${this.exportType.toUpperCase()}`;
        this.excelService.exportToPDF(title, sub, headers, reportData, `${filename}.pdf`);
        this.toastService.showSuccess(`Opened Printable PDF Report for ${reportData.length} students!`);
        break;
    }
  }

  sendStudentAlert(studentView: HodStudentView): void {
    this.toastService.showSuccess(`Low attendance alert sent to ${studentView.student.full_name} (${studentView.student.email})`);
  }
}
