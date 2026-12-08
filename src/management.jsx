import React,{useEffect,useMemo,useState} from 'react';
import {Plus,Search,Download,CheckCircle2,AlertCircle,FileSpreadsheet,X,RefreshCw} from 'lucide-react';
import {isSupabaseConfigured,listRecords,getBranches,insertRecord,inviteUser} from './supabase.js';

const modules={
 'Students':{title:'Student directory',desc:'Student registrations and branch-linked records.',table:'students'},
 'Teachers':{title:'Teacher directory',desc:'Staff profiles and employment details.',table:'teachers'},
 'Courses & Divisions':{title:'Courses & divisions',desc:'Programmes, divisions and course ownership.',table:'courses'},
 'Examinations':{title:'Examinations & marks',desc:'Examination schedules and academic results.',table:'examinations'},
 'Fees & Payments':{title:'Fees & payments',desc:'Fee structures, student balances and payment receipts.',table:'payments'},
 'Timetable':{title:'Timetable planner',desc:'Class schedules and teaching assignments.',table:'timetable_entries'},
 'Attendance':{title:'Attendance register',desc:'Submitted attendance and correction workflows.',table:'attendance_records'},
 'Teacher Payroll':{title:'Teacher payroll',desc:'Approved class-based earnings and salary statements.',table:'salary_statements'},
 'Financial Reports':{title:'Financial reports',desc:'Branch-separated collections, arrears and payroll summaries.',table:'payments'},
 'Approvals':{title:'Approval centre',desc:'Review branch requests and authorization workflows.',table:'approval_requests'},
 'Notifications':{title:'Notifications',desc:'System alerts and branch announcements.',table:'notifications'},
 'Audit Trail':{title:'Audit trail',desc:'Trace important record changes and financial activity.',table:'audit_logs'},
 'Users & Roles':{title:'Users & permissions',desc:'Account profiles and branch-scoped role assignments.',table:'branch_memberships'},
 'Branches':{title:'Institutions',desc:'Manage the two institutions in this Education ERP.',table:'branches'}
};
const demo={
 'Students':[['GS-2026-001','Amaya Perera','Good Shepherd International School','Grade 8','Active'],['GS-2026-002','Kavindu Silva','Good Shepherd International School','Grade 10','Active'],['VA-2026-014','Nethmi Fernando','Victorian Academy','IELTS','Active']],
 'Teachers':[['T-GS-001','Nimali Perera','Good Shepherd International School','Mathematics','Active'],['T-GS-002','Suresh Kumar','Good Shepherd International School','Science','Active'],['T-VA-001','Tharushi Silva','Victorian Academy','IELTS','Active']],
 'Courses & Divisions':[['VA-IELTS','IELTS','Victorian Academy','Academy Manager','Active'],['VA-DIP','Diploma Courses','Victorian Academy','Academy Manager','Active'],['VA-EVE','Evening Classes','Victorian Academy','Academy Manager','Active'],['VA-ABA','Abacus','Victorian Academy','Academy Manager','Active']]
};
const columns={
 'Students':['Student ID','Student name','Branch','Division / grade','Status'],
 'Teachers':['Employee ID','Teacher account','Branch','Qualifications','Status'],
 'Courses & Divisions':['Course code','Course / division','Branch','Division ID','Status'],
 'Examinations':['Exam','Branch ID','Division ID','Date','Status'],
 'Fees & Payments':['Receipt / Fee','Student ID','Description','Amount','Due / Paid date'],
 'Timetable':['Subject','Class ID','Teacher ID','Starts','Ends'],
 'Attendance':['Student ID','Class ID','Date','Status','Marked by'],
 'Teacher Payroll':['Teacher ID','Period','Completed classes','Gross amount','Status'],
 'Financial Reports':['Receipt','Student ID','Branch ID','Amount','Paid at'],
 'Approvals':['Request type','Branch ID','Requested by','Submitted','Status'],
 'Notifications':['Title','Message','Recipient','Created','Read'],
 'Audit Trail':['Action','Table','Record','Actor','Created'],
 'Users & Roles':['User ID','Branch ID','Role','Status','Created'],
 'Branches':['Code','Institution','Status','Created']
};
function mapRows(page,records,branches){
 const names=Object.fromEntries(branches.map(b=>[b.id,b.name]));
 return records.map(r=>{
  const branch=names[r.branch_id]||'—';
  if(page==='Students')return [r.student_number,r.full_name,branch,r.division_id||'—',r.status];
  if(page==='Teachers')return [r.employee_number,r.user_id,branch,r.qualifications||'—',r.employment_status];
  if(page==='Courses & Divisions')return [r.course_code||'—',r.name,branch,r.division_id||'—',r.is_active?'Active':'Inactive'];
  if(page==='Examinations')return [r.name,branch,r.division_id||'—',r.exam_date||'—',r.status];
  if(page==='Fees & Payments'&&!r.receipt_number)return [r.id,r.student_id,r.description,'Rs. '+r.amount_due,r.due_date||'—'];
  if(page==='Fees & Payments'||page==='Financial Reports')return [r.receipt_number,r.student_id,branch,'Rs. '+r.amount,r.payment_method||r.paid_at];
  if(page==='Timetable')return [r.subject,r.class_id,r.teacher_id,r.starts_at,r.ends_at];
  if(page==='Attendance')return [r.student_id,r.class_id,r.attendance_date,r.status,r.marked_by];
  if(page==='Teacher Payroll')return [r.teacher_id,r.period_start+' – '+r.period_end,r.completed_classes,'Rs. '+r.gross_amount,r.status];
  if(page==='Approvals')return [r.request_type,branch,r.requested_by,r.created_at,r.status];
  if(page==='Notifications')return [r.title,r.body,r.recipient_user_id,r.created_at,r.read_at?'Read':'Unread'];
  if(page==='Audit Trail')return [r.action,r.table_name,r.record_id||'—',r.actor_user_id||'—',r.created_at];
  if(page==='Users & Roles')return [r.user_id,branch,r.role,r.is_active?'Active':'Inactive',r.created_at];
  if(page==='Branches')return [r.code,r.name,r.is_active?'Active':'Inactive',r.created_at];
  return Object.values(r).slice(0,5).map(String);
 });
}
export function ManagementWorkspace({page,branch,query,setQuery,session,profile}){
 const meta=modules[page]||modules['Users & Roles'];
 const accountRole=profile?.system_role==='director'?'director':(profile?.memberships?.[0]?.role||'student');
 const recordsTable=page==='Fees & Payments'&&(accountRole==='student'||accountRole==='parent')?'student_fee_accounts':meta.table; const [rows,setRows]=useState([]); const [branches,setBranches]=useState([]); const [loading,setLoading]=useState(false); const [error,setError]=useState(''); const [show,setShow]=useState(false); const [draft,setDraft]=useState({student_number:'',full_name:'',branch_id:'',status:'active'}); const [message,setMessage]=useState('');
 const isDirector=profile?.system_role==='director';
 const [accountDraft,setAccountDraft]=useState({full_name:'',email:'',branch_id:'',role:'branch_manager'});
 const [inviteBusy,setInviteBusy]=useState(false);
 const memberships=profile?.memberships||[];
 const canAddStudent=isDirector||memberships.some(m=>m.role==='branch_manager'&&(branch==='All branches'||branches.find(b=>b.id===m.branch_id)?.name===branch));
 const load=async()=>{if(!session||!isSupabaseConfigured)return;setLoading(true);setError('');try{const b=await getBranches(session);setBranches(b);const selected=b.find(x=>x.name===branch);const filters={};if(selected)filters.branch_id='eq.'+selected.id;const data=await listRecords(recordsTable,session,{filters,order:'created_at.desc',limit:500});setRows(mapRows(page,data,b));}catch(e){setError(e.message||'Unable to load records.');}finally{setLoading(false);}};
 useEffect(()=>{load();},[page,branch,session?.access_token]);
 const student=page==='Students'; const cols=columns[page]||columns['Users & Roles'];
 const visible=useMemo(()=>rows.filter(r=>r.join(' ').toLowerCase().includes((query||'').toLowerCase())),[rows,query]);
 const createAccount=async()=>{if(!accountDraft.full_name.trim()||!accountDraft.email.trim()||!accountDraft.branch_id){setMessage('Name, email and institution are required.');return;}setInviteBusy(true);try{const result=await inviteUser(accountDraft,session);setMessage('Invitation sent to '+result.email+'. The user must accept the email invitation and set a password before signing in.');setAccountDraft({full_name:'',email:'',branch_id:'',role:'branch_manager'});await load();}catch(e){setMessage(e.message||'Unable to invite user.');}finally{setInviteBusy(false);}};
 const addStudent=async()=>{if(!draft.student_number.trim()||!draft.full_name.trim()||!draft.branch_id){setMessage('Student number, name and branch are required.');return;}try{await insertRecord('students',{...draft,created_by:session.user.id},session);setShow(false);setDraft({student_number:'',full_name:'',branch_id:'',status:'active'});setMessage('Student record saved successfully.');await load();}catch(e){setMessage(e.message||'Unable to save student.');}};
 const sampleMode=!isSupabaseConfigured;
 const displayRows=sampleMode?(demo[page]||[]):visible;
 return <><div className="page-heading"><div><div className="eyebrow blue">MANAGEMENT WORKSPACE</div><h1>{meta.title}</h1><p>{meta.desc}</p></div><div className="heading-actions"><button className="secondary" onClick={()=>setMessage('Export is available after the reporting workflow is configured.')}><Download size={16}/> Export</button>{student&&canAddStudent&&<button className="primary" onClick={()=>setShow(v=>!v)}><Plus size={17}/> Register student</button>}</div></div>
 <div className="welcome-strip compact"><div className="welcome-icon"><FileSpreadsheet size={20}/></div><div><b>{branch}</b><p>{sampleMode?'Sample preview only · Connect a Supabase project for live records.':'Live database workspace · Access is enforced by Supabase row-level security.'}</p></div><span className="live-status"><i/> {sampleMode?'PREVIEW':'CONNECTED'}</span></div>
 {message&&<div className="notice"><AlertCircle size={16}/>{message}<button onClick={()=>setMessage('')}><X size={15}/></button></div>}
 {error&&<div className="notice"><AlertCircle size={16}/>{error}<button onClick={load}><RefreshCw size={14}/> Retry</button></div>}
 {page==='Users & Roles'&&isDirector&&<section className="panel" style={{marginBottom:15}}><div className="panel-head"><div><h3>Create an individual account</h3><p>Send a secure sign-in invitation and assign one institution and role.</p></div></div><div className="management-form"><label>Full name<input value={accountDraft.full_name} onChange={e=>setAccountDraft(v=>({...v,full_name:e.target.value}))} placeholder="Staff or user full name"/></label><label>Email address<input type="email" value={accountDraft.email} onChange={e=>setAccountDraft(v=>({...v,email:e.target.value}))} placeholder="name@example.com"/></label><label>Institution<select value={accountDraft.branch_id} onChange={e=>setAccountDraft(v=>({...v,branch_id:e.target.value}))}><option value="">Select institution</option>{branches.map(b=><option key={b.id} value={b.id}>{b.name}</option>)}</select></label><label>Account role<select value={accountDraft.role} onChange={e=>setAccountDraft(v=>({...v,role:e.target.value}))}><option value="branch_manager">Manager</option><option value="accountant">Accountant (Good Shepherd)</option><option value="teacher">Teacher</option><option value="student">Student</option><option value="parent">Parent</option></select></label><button className="primary" disabled={inviteBusy||!accountDraft.branch_id||!accountDraft.email||!accountDraft.full_name} onClick={createAccount}>{inviteBusy?'Sending invitation…':'Create account & send invitation'} <CheckCircle2 size={15}/></button></div></section>}
 {show&&student&&<section className="panel" style={{marginBottom:15}}><div className="panel-head"><div><h3>Register student</h3><p>New student registration is saved to the selected institution.</p></div><button className="more-btn" onClick={()=>setShow(false)}><X/></button></div><div className="management-form"><label>Student number<input value={draft.student_number} onChange={e=>setDraft(v=>({...v,student_number:e.target.value}))} placeholder="e.g. GS-2026-001"/></label><label>Full name<input value={draft.full_name} onChange={e=>setDraft(v=>({...v,full_name:e.target.value}))} placeholder="Student full name"/></label><label>Institution<select value={draft.branch_id} onChange={e=>setDraft(v=>({...v,branch_id:e.target.value}))}><option value="">Select institution</option>{branches.filter(b=>isDirector||memberships.some(m=>m.branch_id===b.id&&m.role==='branch_manager')).map(b=><option key={b.id} value={b.id}>{b.name}</option>)}</select></label><label>Status<select value={draft.status} onChange={e=>setDraft(v=>({...v,status:e.target.value}))}><option value="active">Active</option><option value="inactive">Inactive</option></select></label><button className="primary" onClick={addStudent}>Save registration <CheckCircle2 size={15}/></button></div></section>}
 <section className="panel table-panel"><div className="table-toolbar"><div><h3>{student?'Student records':meta.title}</h3><p>{loading?'Loading records…':displayRows.length+' records in this view'}</p></div><div className="table-actions">{student&&<div className="search-box"><Search size={16}/><input value={query||''} onChange={e=>setQuery(e.target.value)} placeholder="Search records..."/></div>}<button className="secondary small" onClick={load}><RefreshCw size={15}/> Refresh</button></div></div><div className="table-scroll"><table><thead><tr>{cols.map(x=><th key={x}>{x.toUpperCase()}</th>)}</tr></thead><tbody>{displayRows.map((r,i)=><tr key={i}>{r.map((v,j)=><td key={j}>{j===0?<span className="id-cell">{String(v??'—')}</span>:j===r.length-1?<span className={'status '+(String(v).toLowerCase().includes('pending')?'pending':'active')}>{String(v??'—')}</span>:<b>{String(v??'—')}</b>}</td>)}</tr>)}{!displayRows.length&&!loading&&<tr><td colSpan={cols.length} style={{textAlign:'center',padding:30}}>{sampleMode?'No preview records for this module.':'No records found for this branch.'}</td></tr>}</tbody></table></div><div className="table-bottom">Showing {displayRows.length} records <span>{sampleMode?'Demo data is not saved.':'Records are loaded from the authenticated database.'}</span></div></section>
 </>;
}
