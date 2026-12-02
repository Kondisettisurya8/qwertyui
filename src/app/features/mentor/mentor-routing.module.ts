import { NgModule } from '@angular/core';
import { RouterModule, Routes } from '@angular/router';
import { MentorDashboardComponent } from './mentor-dashboard.component';
import { QrScannerComponent } from './qr-scanner.component';
import { TodayAttendanceComponent } from './today-attendance.component';
import { CorrectionRequestsComponent } from './correction-requests.component';
import { AuthGuard, RoleGuard } from '../../core/guards/auth.guard';

const routes: Routes = [
  { path: 'dashboard', component: MentorDashboardComponent, canActivate: [AuthGuard, RoleGuard], data: { roles: ['mentor', 'admin'], roleName: 'Mentor' } },
  { path: 'scanner', component: QrScannerComponent, canActivate: [AuthGuard, RoleGuard], data: { roles: ['mentor', 'admin'], roleName: 'Mentor' } },
  { path: 'today', component: TodayAttendanceComponent, canActivate: [AuthGuard, RoleGuard], data: { roles: ['mentor', 'admin'], roleName: 'Mentor' } },
  { path: 'corrections', component: CorrectionRequestsComponent, canActivate: [AuthGuard, RoleGuard], data: { roles: ['mentor', 'admin'], roleName: 'Mentor' } },
  { path: '', redirectTo: 'dashboard', pathMatch: 'full' }
];

@NgModule({
  imports: [RouterModule.forChild(routes)],
  exports: [RouterModule]
})
export class MentorRoutingModule { }
