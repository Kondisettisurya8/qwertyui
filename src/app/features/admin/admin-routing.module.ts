import { NgModule } from '@angular/core';
import { RouterModule, Routes } from '@angular/router';
import { AdminDashboardComponent } from './admin-dashboard.component';
import { StudentManagementComponent } from './student-management.component';
import { StudentImportComponent } from './student-import.component';
import { QrStudioComponent } from './qr-studio.component';
import { AttendanceMasterComponent } from './attendance-master.component';
import { ArchivesManagerComponent } from './archives-manager.component';
import { AuthGuard, RoleGuard } from '../../core/guards/auth.guard';

const routes: Routes = [
  { path: 'dashboard', component: AdminDashboardComponent, canActivate: [AuthGuard, RoleGuard], data: { roles: ['admin'], roleName: 'Admin' } },
  { path: 'students', component: StudentManagementComponent, canActivate: [AuthGuard, RoleGuard], data: { roles: ['admin'], roleName: 'Admin' } },
  { path: 'import', component: StudentImportComponent, canActivate: [AuthGuard, RoleGuard], data: { roles: ['admin'], roleName: 'Admin' } },
  { path: 'qr-designer', component: QrStudioComponent, canActivate: [AuthGuard, RoleGuard], data: { roles: ['admin'], roleName: 'Admin' } },
  { path: 'attendance', component: AttendanceMasterComponent, canActivate: [AuthGuard, RoleGuard], data: { roles: ['admin'], roleName: 'Admin' } },
  { path: 'archives', component: ArchivesManagerComponent, canActivate: [AuthGuard, RoleGuard], data: { roles: ['admin'], roleName: 'Admin' } },
  { path: '', redirectTo: 'dashboard', pathMatch: 'full' }
];

@NgModule({
  imports: [RouterModule.forChild(routes)],
  exports: [RouterModule]
})
export class AdminRoutingModule { }
