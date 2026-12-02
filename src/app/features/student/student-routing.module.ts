import { NgModule } from '@angular/core';
import { RouterModule, Routes } from '@angular/router';
import { StudentDashboardComponent } from './student-dashboard.component';
import { AuthGuard, RoleGuard } from '../../core/guards/auth.guard';

const routes: Routes = [
  { path: 'dashboard', component: StudentDashboardComponent, canActivate: [AuthGuard, RoleGuard], data: { roles: ['student', 'admin'], roleName: 'Student' } },
  { path: 'my-qr', component: StudentDashboardComponent, canActivate: [AuthGuard, RoleGuard], data: { roles: ['student', 'admin'], roleName: 'Student' } },
  { path: 'calendar', component: StudentDashboardComponent, canActivate: [AuthGuard, RoleGuard], data: { roles: ['student', 'admin'], roleName: 'Student' } },
  { path: 'history', component: StudentDashboardComponent, canActivate: [AuthGuard, RoleGuard], data: { roles: ['student', 'admin'], roleName: 'Student' } },
  { path: '', redirectTo: 'dashboard', pathMatch: 'full' }
];

@NgModule({
  imports: [RouterModule.forChild(routes)],
  exports: [RouterModule]
})
export class StudentRoutingModule { }
