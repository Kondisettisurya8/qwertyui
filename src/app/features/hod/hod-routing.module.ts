import { NgModule } from '@angular/core';
import { RouterModule, Routes } from '@angular/router';
import { HodDashboardComponent } from './hod-dashboard.component';
import { ReportsCenterComponent } from './reports-center.component';
import { AuthGuard, RoleGuard } from '../../core/guards/auth.guard';

const routes: Routes = [
  { path: 'dashboard', component: HodDashboardComponent, canActivate: [AuthGuard, RoleGuard], data: { roles: ['hod', 'admin'], roleName: 'HOD' } },
  { path: 'department', component: HodDashboardComponent, canActivate: [AuthGuard, RoleGuard], data: { roles: ['hod', 'admin'], roleName: 'HOD' } },
  { path: 'alerts', component: HodDashboardComponent, canActivate: [AuthGuard, RoleGuard], data: { roles: ['hod', 'admin'], roleName: 'HOD' } },
  { path: 'reports', component: ReportsCenterComponent, canActivate: [AuthGuard, RoleGuard], data: { roles: ['hod', 'admin'], roleName: 'HOD' } },
  { path: '', redirectTo: 'dashboard', pathMatch: 'full' }
];

@NgModule({
  imports: [RouterModule.forChild(routes)],
  exports: [RouterModule]
})
export class HodRoutingModule { }
