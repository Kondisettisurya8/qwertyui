import { Component, OnInit } from '@angular/core';
import { ExcelService } from '../../core/services/excel.service';
import { AttendanceService } from '../../core/services/attendance.service';
import { StudentService } from '../../core/services/student.service';
import { ToastService } from '../../core/services/toast.service';
import { Branch, Batch, Student } from '../../models';

export interface ReportPreviewRow {
  student: Student;
  rollNumber: string;
  fullName: string;
  branchCode: string;
  batchName: string;
  comboName: string;
  isDevGrid: boolean;
  status: string;
  morningStatus: string;
  afternoonStatus: string;
  percentage: number;
  presentDays: number;
  absentDays: number;
  totalDays: number;
  email: string;
  phone: string;
  isAbsent: boolean;
  isLowAttendance: boolean;
}

@Component({
  selector: 'app-reports-center',
  templateUrl: './reports-center.component.html',
  styleUrls: ['./reports-center.component.scss']
})
export class ReportsCenterComponent implements OnInit {
  lastGoogleSheetsSync = new Date().toLocaleString();
  isSyncingSheets = false;

  branches: Branch[] = [];
  batches: Batch[] = [];

  selectedBranchId: string = '';
  selectedBatchId: string = '';
  selectedProgramme: string = '';
  selectedStatusFilter: 'all' | 'absent' | 'present' | 'late' | 'low_attendance' = 'all';
  reportTimeframe: 'overall' | 'daily' | 'weekly' | 'monthly' = 'overall';

  fromDate: string = '';
  toDate: string = '';

  // Preview table state
  tableSearchQuery: string = '';
  previewRows: ReportPreviewRow[] = [];
  filteredPreviewRows: ReportPreviewRow[] = [];
  presentCount = 0;
  absentCount = 0;
  defaulterCount = 0;

  isSendingMorningEmail = false;
  isSendingAfternoonEmail = false;

  constructor(
    private excelService: ExcelService,
    private attendanceService: AttendanceService,
    private studentService: StudentService,
    private toastService: ToastService
  ) {}

  ngOnInit(): void {
    const syncInfo = this.excelService.getLastSyncInfo();
    if (syncInfo && syncInfo.timestamp) {
      this.lastGoogleSheetsSync = syncInfo.timestamp;
    }

    this.studentService.branches$.subscribe(b => {
      this.branches = b;
      this.refreshPreviewRows();
    });

    this.studentService.batches$.subscribe(b => {
      this.batches = b;
      this.refreshPreviewRows();
    });

    this.studentService.students$.subscribe(() => this.refreshPreviewRows());
    this.attendanceService.records$.subscribe(() => this.refreshPreviewRows());

    this.refreshPreviewRows();
  }

  refreshPreviewRows(): void {
    let students = this.studentService.getStudents() || [];

    if (this.selectedBranchId) {
      students = students.filter(s => s.branch_id === this.selectedBranchId);
    }
    if (this.selectedBatchId) {
      students = students.filter(s => s.batch_id === this.selectedBatchId);
    }
    if (this.selectedProgramme) {
      const p = this.selectedProgramme.toLowerCase().trim();
      if (p === 'devgrid') {
        students = students.filter(s => {
          const combo = (s.combo_name || '').toLowerCase().replace(/\s+/g, '');
          return combo.includes('devgrid') || combo.includes('dev-grid');
        });
      } else if (p === 'skillsync') {
        students = students.filter(s => {
          const combo = (s.combo_name || '').toLowerCase().replace(/\s+/g, '');
          return !combo.includes('devgrid') && !combo.includes('dev-grid');
        });
      }
    }

    const todayStr = new Date().toISOString().split('T')[0];
    const allRecords = this.attendanceService.getRecords() || [];
    const todayRecords = allRecords.filter(r => r && String(r.attendance_date) === todayStr);

    let pCount = 0;
    let aCount = 0;
    let defCount = 0;

    const rows: ReportPreviewRow[] = students.map(s => {
      const sum = this.attendanceService.getStudentSummary(s.id);
      const mRec = todayRecords.find(r => r.student_id === s.id && r.session === 'morning');
      const aRec = todayRecords.find(r => r.student_id === s.id && r.session === 'afternoon');

      const isPresentMorning = mRec && mRec.status === 'present';
      const isPresentAfternoon = aRec && aRec.status === 'present';
      const isPresentToday = isPresentMorning || isPresentAfternoon;

      const isExplicitAbsent = !!((mRec && mRec.status === 'absent') || (aRec && aRec.status === 'absent'));
      const isAbsent = !isPresentToday || isExplicitAbsent;
      const isLow = sum.percentage < 75;

      if (isPresentToday) pCount++;
      if (isAbsent) aCount++;
      if (isLow) defCount++;

      const morningStatus = isPresentMorning ? 'PRESENT' : (mRec?.status === 'absent' ? 'ABSENT' : 'ABSENT');
      const afternoonStatus = isPresentAfternoon ? 'PRESENT' : (aRec?.status === 'absent' ? 'ABSENT' : 'ABSENT');
      const statusText = isPresentToday ? 'PRESENT' : 'ABSENT';

      const absentDays = sum.absent_days > 0 ? sum.absent_days : (isAbsent ? 1 : 0);
      const totalDays = sum.total_days > 0 ? sum.total_days : (sum.present_days + absentDays || 1);

      return {
        student: s,
        rollNumber: s.roll_number,
        fullName: s.full_name,
        branchCode: s.branch?.code || 'CSE',
        batchName: s.batch?.name || 'Batch 01',
        comboName: s.combo_name || 'AWS + AGENTIC-AI',
        isDevGrid: (s.combo_name || '').toLowerCase().includes('devgrid') || (s.combo_name || '').toLowerCase().includes('dev grid'),
        status: statusText,
        morningStatus,
        afternoonStatus,
        percentage: sum.percentage,
        presentDays: sum.present_days,
        absentDays,
        totalDays,
        email: s.email,
        phone: s.phone || 'N/A',
        isAbsent,
        isLowAttendance: isLow
      };
    });

    this.presentCount = pCount;
    this.absentCount = aCount;
    this.defaulterCount = defCount;

    // Filter by selectedStatusFilter
    let filtered = rows;
    if (this.selectedStatusFilter === 'absent') {
      filtered = rows.filter(r => r.isAbsent || r.absentDays > 0 || r.percentage < 100);
    } else if (this.selectedStatusFilter === 'present') {
      filtered = rows.filter(r => !r.isAbsent || r.presentDays > 0);
    } else if (this.selectedStatusFilter === 'low_attendance') {
      filtered = rows.filter(r => r.isLowAttendance);
    } else if (this.selectedStatusFilter === 'late') {
      filtered = rows.filter(r => this.attendanceService.getStudentSummary(r.student.id).late_days > 0);
    }

    this.previewRows = filtered;
    this.applyTableSearch();
  }

  applyTableSearch(): void {
    if (!this.tableSearchQuery) {
      this.filteredPreviewRows = [...this.previewRows];
      return;
    }
    const q = this.tableSearchQuery.toLowerCase().trim();
    this.filteredPreviewRows = this.previewRows.filter(r =>
      r.rollNumber.toLowerCase().includes(q) ||
      r.fullName.toLowerCase().includes(q) ||
      r.branchCode.toLowerCase().includes(q) ||
      r.batchName.toLowerCase().includes(q) ||
      r.email.toLowerCase().includes(q) ||
      (r.student.combo_name || '').toLowerCase().includes(q)
    );
  }

  onFilterParamChange(): void {
    this.refreshPreviewRows();
  }

  getFilterName(): string {
    switch (this.selectedStatusFilter) {
      case 'absent': return '🔴 Absentees Requirement Only';
      case 'present': return '🟢 Present Requirement Only';
      case 'low_attendance': return '⚠️ Defaulters (<75%)';
      case 'late': return '🟡 Late Attendance';
      default: return '📊 All Trainees';
    }
  }

  getBranchName(branchId?: string): string {
    if (!branchId) return 'All Departments';
    const br = this.branches.find(b => b.id === branchId);
    return br ? `${br.name} (${br.code})` : 'All Departments';
  }

  getBatchName(batchId?: string): string {
    if (!batchId) return 'All Batches';
    const bt = this.batches.find(b => b.id === batchId);
    return bt ? bt.name : 'All Batches';
  }

  async sendMorningEmailReport(): Promise<void> {
    this.isSendingMorningEmail = true;
    try {
      const todayStr = new Date().toISOString().split('T')[0];
      const res = await this.attendanceService.sendSessionEmailReport('morning', todayStr);
      if (res && res.success) {
        this.toastService.showSuccess('Morning Session Attendance Report & Master Sheet (.xlsx) emailed to Admin & HOD!');
      } else {
        this.toastService.showWarning('Morning report dispatched.');
      }
    } catch (e: any) {
      this.toastService.showError('Failed to send morning report: ' + (e?.message || e));
    } finally {
      this.isSendingMorningEmail = false;
    }
  }

  async sendAfternoonEmailReport(): Promise<void> {
    this.isSendingAfternoonEmail = true;
    try {
      const todayStr = new Date().toISOString().split('T')[0];
      const res = await this.attendanceService.sendSessionEmailReport('afternoon', todayStr);
      if (res && res.success) {
        this.toastService.showSuccess('Afternoon Session Attendance Report & Master Sheet (.xlsx) emailed to Admin & HOD!');
      } else {
        this.toastService.showWarning('Afternoon report dispatched.');
      }
    } catch (e: any) {
      this.toastService.showError('Failed to send afternoon report: ' + (e?.message || e));
    } finally {
      this.isSendingAfternoonEmail = false;
    }
  }

  syncGoogleSheetsNow(): void {
    this.isSyncingSheets = true;
    try {
      const students = this.studentService.getStudents() || [];
      const records = this.attendanceService.getRecords() || [];
      const branches = this.studentService.getBranches() || [];
      const currentSession = this.attendanceService.getCurrentSession();
      const todayStr = new Date().toISOString().split('T')[0];

      const syncResult = this.excelService.autoSyncMasterSheet(
        students,
        records,
        branches,
        currentSession,
        todayStr
      );

      this.lastGoogleSheetsSync = new Date().toLocaleString();
      this.isSyncingSheets = false;
      this.refreshPreviewRows();
      this.toastService.showSuccess(
        `Master Attendance Sheet Synced! Updated ${syncResult.syncedBranches} branches & ${syncResult.studentsUpdated} student records.`
      );
    } catch (err: any) {
      this.isSyncingSheets = false;
      this.toastService.showError('Master Sheet sync error: ' + (err?.message || err));
    }
  }

  downloadMasterSpreadsheet(): void {
    try {
      const students = this.studentService.getStudents() || [];
      const records = this.attendanceService.getRecords() || [];
      const branches = this.studentService.getBranches() || [];
      const currentSession = this.attendanceService.getCurrentSession();
      const todayStr = new Date().toISOString().split('T')[0];

      this.excelService.autoSyncMasterSheet(
        students,
        records,
        branches,
        currentSession,
        todayStr
      );

      const downloaded = this.excelService.downloadActiveMasterSheet('TechWing_Master_Attendance');
      if (downloaded) {
        this.toastService.showSuccess('Downloaded TechWing Multi-Branch Master Attendance Sheet (.xlsx)!');
      } else {
        this.exportReport('xlsx');
      }
    } catch (e: any) {
      this.toastService.showError('Could not download master sheet: ' + (e?.message || e));
    }
  }

  /**
   * One-click download specifically for Absentees
   */
  exportAbsenteesOnly(format: 'xlsx' | 'csv' | 'pdf' = 'xlsx'): void {
    this.selectedStatusFilter = 'absent';
    this.refreshPreviewRows();
    this.exportReport(format);
  }

  /**
   * One-click download specifically for Low Attendance Defaulters (<75%)
   */
  exportLowAttendanceDefaulters(format: 'xlsx' | 'csv' | 'pdf' = 'xlsx'): void {
    this.selectedStatusFilter = 'low_attendance';
    this.refreshPreviewRows();
    this.exportReport(format);
  }

  /**
   * Universal export according to user requirements
   */
  exportReport(format: 'xlsx' | 'csv' | 'pdf' | 'json' = 'xlsx'): void {
    this.refreshPreviewRows();

    const branchName = this.selectedBranchId
      ? (this.branches.find(b => b.id === this.selectedBranchId)?.code || 'Dept')
      : 'All_Depts';
    const batchName = this.selectedBatchId
      ? (this.batches.find(b => b.id === this.selectedBatchId)?.name.replace(/\s+/g, '_') || 'Batch')
      : 'All_Batches';
    const statusLabel = this.selectedStatusFilter.toUpperCase();
    const timestamp = new Date().toISOString().split('T')[0];
    const filename = `HOD_${statusLabel}_Report_${branchName}_${batchName}_${timestamp}`;

    const headers: string[] = [
      'Roll Number',
      'Student Name',
      'Branch',
      'Batch',
      'Programme',
      'Status',
      'Attendance %',
      'Morning Session',
      'Afternoon Session',
      'Present Days',
      'Absent Days',
      'Total Days',
      'Email',
      'Phone'
    ];

    const data: any[] = this.filteredPreviewRows.map(row => ({
      'Roll Number': row.rollNumber,
      'Student Name': row.fullName,
      'Branch': row.branchCode,
      'Batch': row.batchName,
      'Programme': row.comboName,
      'Status': row.status,
      'Attendance %': `${row.percentage}%`,
      'Morning Session': row.morningStatus,
      'Afternoon Session': row.afternoonStatus,
      'Present Days': row.presentDays,
      'Absent Days': row.absentDays,
      'Total Days': row.totalDays,
      'Email': row.email,
      'Phone': row.phone
    }));

    if (data.length === 0) {
      if (this.selectedStatusFilter === 'absent') {
        this.toastService.showInfo('All enrolled trainees are present! No absentees found for the selected department/batch.');
      } else {
        this.toastService.showWarning(`No student records found matching requirement: "${this.selectedStatusFilter.toUpperCase()}"!`);
      }
      return;
    }

    if (format === 'xlsx') {
      this.excelService.exportToExcel(data, `${filename}.xlsx`, 'Attendance_Report');
      this.toastService.showSuccess(`Downloaded ${data.length} records matching "${statusLabel}" in Excel (.xlsx)`);
    } else if (format === 'csv') {
      this.excelService.exportToCSV(data, `${filename}.csv`);
      this.toastService.showSuccess(`Downloaded ${data.length} records matching "${statusLabel}" in CSV (.csv)`);
    } else if (format === 'json') {
      this.excelService.exportToJSON(data, `${filename}.json`);
      this.toastService.showSuccess(`Downloaded ${data.length} records in JSON (.json) format`);
    } else if (format === 'pdf') {
      this.excelService.exportToPDF(
        `ATTENDANCE REPORT - ${statusLabel}`,
        `Department: ${branchName} | Batch: ${batchName} | Requirement: ${statusLabel}`,
        headers,
        data,
        `${filename}.pdf`
      );
      this.toastService.showSuccess(`Opened Printable PDF Report for ${data.length} records`);
    }
  }

  downloadFullDepartmentReport(): void {
    this.selectedStatusFilter = 'all';
    this.refreshPreviewRows();
    this.exportReport('xlsx');
  }
}
