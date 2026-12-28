import {
  LayoutDashboard, Users, GraduationCap, BookOpen, CalendarDays, ClipboardCheck,
  Wallet, BadgeDollarSign, FileText, Bell, Settings, ShieldCheck, Building2,
  CheckCircle2, UserRound, FileSpreadsheet
} from 'lucide-react';

export const DEFAULT_BRANCHES = ['All branches', 'Good Shepherd International School', 'Victorian Academy'];

export const NAV = [
  { group: 'OVERVIEW', items: [['Dashboard', LayoutDashboard], ['Branches', Building2], ['Users & Roles', ShieldCheck], ['Managers', UserRound]] },
  { group: 'ACADEMICS', items: [['Students', GraduationCap], ['Teachers', Users], ['Courses & Divisions', BookOpen], ['Classes', BookOpen], ['Enrolments', GraduationCap], ['Teacher Assignments', Users], ['Timetable', CalendarDays], ['Course Modules', BookOpen], ['Attendance', ClipboardCheck], ['Attendance Corrections', ClipboardCheck], ['Class Delivery', ClipboardCheck], ['Examinations', FileText]] },
  { group: 'FINANCE', items: [['Fees & Payments', Wallet], ['Fee Structures', FileText], ['Teacher Payroll', BadgeDollarSign], ['Financial Reports', FileSpreadsheet], ['Reports Center', FileText]] },
  { group: 'SYSTEM', items: [['Documents', FileText], ['Approvals', CheckCircle2], ['Notifications', Bell], ['Audit Trail', ShieldCheck], ['Settings', Settings]] }
];

export const ROLE_PAGES = {
  director: ['Dashboard', 'Branches', 'Users & Roles', 'Managers', 'Students', 'Teachers', 'Courses & Divisions', 'Classes', 'Enrolments', 'Teacher Assignments', 'Timetable', 'Course Modules', 'Attendance', 'Attendance Corrections', 'Class Delivery', 'Examinations', 'Fees & Payments', 'Fee Structures', 'Teacher Payroll', 'Financial Reports', 'Reports Center', 'Documents', 'Notifications', 'Audit Trail', 'Settings', 'Approvals'],
  branch_manager: ['Dashboard', 'Students', 'Teachers', 'Courses & Divisions', 'Classes', 'Enrolments', 'Teacher Assignments', 'Timetable', 'Course Modules', 'Attendance', 'Attendance Corrections', 'Class Delivery', 'Examinations', 'Fees & Payments', 'Fee Structures', 'Teacher Payroll', 'Financial Reports', 'Reports Center', 'Documents', 'Notifications', 'Approvals', 'Users & Roles'],
  accountant: ['Dashboard', 'Fees & Payments', 'Fee Structures', 'Financial Reports', 'Reports Center', 'Notifications'],
  teacher: ['Dashboard', 'Timetable', 'Course Modules', 'Attendance', 'Class Delivery', 'Examinations', 'Teacher Payroll', 'Reports Center', 'Notifications'],
  student: ['Dashboard', 'Timetable', 'Course Modules', 'Attendance', 'Examinations', 'Fees & Payments', 'Reports Center', 'Notifications'],
  parent: ['Dashboard', 'Students', 'Timetable', 'Attendance', 'Examinations', 'Fees & Payments', 'Reports Center', 'Notifications']
};

export function getAllowedPages(roleKey, profile) {
  if (roleKey === 'branch_manager') {
    const managerBranchCode = profile?.memberships?.[0]?.branches?.code;
    return managerBranchCode === 'GSIS'
      ? ROLE_PAGES.branch_manager.filter(p => !['Fees & Payments', 'Fee Structures', 'Financial Reports'].includes(p))
      : ROLE_PAGES.branch_manager;
  }
  return ROLE_PAGES[roleKey] || ROLE_PAGES.student;
}
