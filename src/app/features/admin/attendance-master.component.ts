import { Component, OnInit } from '@angular/core';
import { AttendanceService } from '../../core/services/attendance.service';
import { StudentService } from '../../core/services/student.service';
import { ExcelService } from '../../core/services/excel.service';
import { ToastService } from '../../core/services/toast.service';
import { AttendanceRecord, Branch, Batch } from '../../models';

@Component({
  selector: 'app-attendance-master',
  templateUrl: './attendance-master.component.html',
  styleUrls: ['./attendance-master.component.scss']
})
export class AttendanceMasterComponent implements OnInit {
  records: AttendanceRecord[] = [];
  branches: Branch[] = [];
  batches: Batch[] = [];

  // Filters
  filterSearch: string = '';
  filterBranchId: string = '';
  filterBatchId: string = '';
  filterStatus: string = '';
  filterSession: string = '';
  filterProgramme: string = '';
  filterFromDate: string = '';
  filterToDate: string = '';

  // Selection / bulk delete
  selectedIds: Set<string> = new Set();
  showDeleteConfirm: boolean = false;
  isDeleting: boolean = false;

  // Single Master Sheet live-sync modal state
  showSyncModal: boolean = false;
  isSyncingSheet: boolean = false;
  selectedOldSheetFile: File | null = null;
  selectedOldSheetName: string = '';
  syncResult: any = null;
  todayStr: string = new Date().toISOString().split('T')[0];

  // Master Sheet autosync state
  lastSyncInfo: { timestamp: string | null; session: string | null; date: string | null } = { timestamp: null, session: null, date: null };

  constructor(
    private attendanceService: AttendanceService,
    private studentService: StudentService,
    private excelService: ExcelService,
    private toastService: ToastService
  ) {}

  ngOnInit(): void {
    this.studentService.branches$.subscribe(b => this.branches = b);
    this.studentService.batches$.subscribe(bt => this.batches = bt);
    this.attendanceService.records$.subscribe(() => this.refreshRecords());
    this.attendanceService.checkAndAutoDispatchSessionReports();
    this.refreshRecords();
    this.loadSyncInfo();
  }

  loadSyncInfo(): void {
    this.lastSyncInfo = this.excelService.getLastSyncInfo();
  }

  autoMarkAbsenteesNow(): void {
    const currentSession = this.attendanceService.getCurrentSession();
    const res = this.attendanceService.closeSessionAndMarkAbsentees(currentSession);
    this.refreshRecords();
    this.toastService.showSuccess(`Session reconciled: ${res.absenteesMarked} unscanned student(s) marked ABSENT. Master sheet & email dispatched!`);
  }

  triggerManualAutoSync(): void {
    const students = this.studentService.getStudents();
    const records = this.attendanceService.getRecords();
    const branches = this.studentService.getBranches();
    const currentSession = new Date().getHours() < 12 ? 'morning' : 'afternoon';

    const res = this.excelService.autoSyncMasterSheet(students, records, branches, currentSession);
    this.loadSyncInfo();
    this.toastService.showSuccess(`Master sheet auto-synced successfully! (${res.syncedBranches} branches, ${res.studentsUpdated} cells updated)`);
  }

  downloadActiveMasterSheet(): void {
    const downloaded = this.excelService.downloadActiveMasterSheet('TechWing_Master_Attendance');
    if (!downloaded) {
      this.exportBranchSheet();
    } else {
      this.toastService.showSuccess('Downloaded latest synced Master Attendance Sheet (.xlsx)');
    }
  }

  refreshRecords(): void {
    this.records = this.attendanceService.getRecords({
      search: this.filterSearch,
      branch_id: this.filterBranchId,
      batch_id: this.filterBatchId,
      status: this.filterStatus,
      session: (this.filterSession as any) || undefined,
      programme: this.filterProgramme || undefined,
      from_date: this.filterFromDate || undefined,
      to_date: this.filterToDate || undefined
    });
    // Clear stale selections when records change
    const currentIds = new Set(this.records.map(r => r.id));
    this.selectedIds = new Set([...this.selectedIds].filter(id => currentIds.has(id)));
  }

  clearFilters(): void {
    this.filterSearch = '';
    this.filterBranchId = '';
    this.filterBatchId = '';
    this.filterStatus = '';
    this.filterSession = '';
    this.filterProgramme = '';
    this.filterFromDate = '';
    this.filterToDate = '';
    this.refreshRecords();
  }

  get hasActiveFilters(): boolean {
    return !!(this.filterSearch || this.filterBranchId || this.filterBatchId || this.filterStatus || this.filterSession || this.filterProgramme || this.filterFromDate || this.filterToDate);
  }

  // ─── Selection helpers ────────────────────────────────────────
  get isAllSelected(): boolean {
    return this.records.length > 0 && this.selectedIds.size === this.records.length;
  }

  get isIndeterminate(): boolean {
    return this.selectedIds.size > 0 && this.selectedIds.size < this.records.length;
  }

  toggleSelectAll(): void {
    if (this.isAllSelected) {
      this.selectedIds = new Set();
    } else {
      this.selectedIds = new Set(this.records.map(r => r.id));
    }
  }

  deselectAll(): void {
    this.selectedIds = new Set();
  }

  toggleSelect(id: string): void {
    if (this.selectedIds.has(id)) {
      this.selectedIds.delete(id);
    } else {
      this.selectedIds.add(id);
    }
    // Force change detection
    this.selectedIds = new Set(this.selectedIds);
  }

  isSelected(id: string): boolean {
    return this.selectedIds.has(id);
  }

  // ─── Bulk delete ──────────────────────────────────────────────
  requestBulkDelete(): void {
    if (this.selectedIds.size === 0) return;
    this.showDeleteConfirm = true;
  }

  cancelBulkDelete(): void {
    this.showDeleteConfirm = false;
  }

  confirmBulkDelete(): void {
    if (this.selectedIds.size === 0) return;
    this.isDeleting = true;
    const ids = [...this.selectedIds];
    const count = ids.length;

    try {
      this.attendanceService.deleteRecords(ids);
      this.selectedIds = new Set();
      this.showDeleteConfirm = false;
      this.isDeleting = false;
      this.refreshRecords();
      this.toastService.showSuccess(`Successfully deleted ${count} attendance record${count > 1 ? 's' : ''}.`);
    } catch (err) {
      this.isDeleting = false;
      this.showDeleteConfirm = false;
      this.toastService.showSuccess('An error occurred while deleting records. Please try again.');
    }
  }

  // ─── Single Master Sheet Synchronization ───────────────────────
  openSyncModal(): void {
    this.showSyncModal = true;
    this.syncResult = null;
    this.selectedOldSheetFile = null;
    this.selectedOldSheetName = '';
  }

  closeSyncModal(): void {
    this.showSyncModal = false;
  }

  onSheetFileSelected(event: any): void {
    const file = event?.target?.files?.[0];
    if (!file) return;

    if (!file.name.endsWith('.xlsx') && !file.name.endsWith('.xls') && !file.name.endsWith('.csv')) {
      this.toastService.showError('Please upload an Excel spreadsheet (.xlsx or .xls).');
      return;
    }

    this.selectedOldSheetFile = file;
    this.selectedOldSheetName = file.name;
    this.syncResult = null;
  }

  async syncWithExistingSheet(): Promise<void> {
    if (!this.selectedOldSheetFile) {
      this.toastService.showWarning('Please select an existing attendance sheet file to sync.');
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
      this.toastService.showSuccess(
        `Merged today's attendance into ${res.branchesSynced.length} branch sheet(s) (${res.branchesSynced.join(', ')})!`
      );
    } catch (err: any) {
      console.error('Sheet sync error:', err);
      this.toastService.showError(err?.message || 'Failed to sync with the sheet.');
    } finally {
      this.isSyncingSheet = false;
    }
  }

  // ─── Exports ──────────────────────────────────────────────────
  exportExcel(): void {
    const data = this.records.map(r => ({
      'Date': r.attendance_date,
      'Roll Number': r.student?.roll_number,
      'Student Name': r.student?.full_name,
      'Branch': r.student?.branch?.code,
      'Batch': r.student?.batch?.name,
      'Programme': r.student?.combo_name || 'AWS + AGENTIC-AI',
      'Session': r.session.toUpperCase(),
      'Status': r.status.toUpperCase(),
      'Scan Time': r.scan_time ? new Date(r.scan_time).toLocaleTimeString() : 'N/A'
    }));

    this.excelService.exportToExcel(data, `TechWing_Attendance_Master_${new Date().toISOString().split('T')[0]}.xlsx`);
    this.toastService.showSuccess('Exported attendance master data to Excel');
  }

  exportCSV(): void {
    const data = this.records.map(r => ({
      'Date': r.attendance_date,
      'Roll Number': r.student?.roll_number,
      'Student Name': r.student?.full_name,
      'Branch': r.student?.branch?.code,
      'Batch': r.student?.batch?.name,
      'Programme': r.student?.combo_name || 'AWS + AGENTIC-AI',
      'Session': r.session.toUpperCase(),
      'Status': r.status.toUpperCase()
    }));

    this.excelService.exportToCSV(data, `TechWing_Attendance_${new Date().toISOString().split('T')[0]}.csv`);
    this.toastService.showSuccess('Exported attendance data to CSV');
  }

  exportBranchSheet(): void {
    const students = this.studentService.getStudents();
    const records = this.attendanceService.getRecords();
    const branches = this.studentService.getBranches();

    this.excelService.exportBranchAttendanceWorkbook(
      students,
      records,
      branches,
      undefined,
      'TechWing_Branch_Attendance_Master'
    );
    this.toastService.showSuccess('Exported Multi-Branch Attendance Sheet (.xlsx)');
  }
}
