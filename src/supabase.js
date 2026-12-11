const URL=import.meta.env.VITE_SUPABASE_URL;
const KEY=import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY;
const SESSION_KEY='education-erp-auth-session';
const PROFILE_CACHE_KEY='education-erp-profile-cache';
export function hasSavedSession(){return Boolean(localStorage.getItem(SESSION_KEY)||window.location.hash.includes('access_token='));}
export function getCachedWorkspace(){try{if(window.location.hash.includes('access_token='))return null;const raw=localStorage.getItem(SESSION_KEY);const pRaw=localStorage.getItem(PROFILE_CACHE_KEY);if(!raw||!pRaw)return null;const session=JSON.parse(raw);const cached=JSON.parse(pRaw);if(!session?.access_token||!session?.user?.id||cached?.userId!==session.user.id)return null;if(!(session.expires_at>Date.now()+60000)&&!session.refresh_token)return null;return{session,profile:cached.profile};}catch{return null;}}
export const isSupabaseConfigured=Boolean(URL&&KEY);
function config(){if(!isSupabaseConfigured)throw new Error('Supabase is not configured. Add VITE_SUPABASE_URL and VITE_SUPABASE_PUBLISHABLE_KEY to the deployment environment.');}
async function request(path,{method='GET',body,token,prefer}={}){config();const response=await fetch(URL.replace(/\/$/,'')+path,{method,cache:'no-store',headers:{'Content-Type':'application/json',apikey:KEY,...(token?{Authorization:'Bearer '+token}:{}),...(prefer?{Prefer:prefer}:{})},...(body?{body:JSON.stringify(body)}:{})});const data=await response.json().catch(()=>null);if(!response.ok)throw new Error(data?.message||data?.msg||data?.error_description||data?.details||data?.error||'Supabase request failed ('+response.status+').');return data;}
export async function signIn(email,password){const data=await request('/auth/v1/token?grant_type=password',{method:'POST',body:{email:email.trim(),password}});if(!data.access_token)throw new Error('Sign-in response did not include an access token.');const session={access_token:data.access_token,refresh_token:data.refresh_token,expires_at:Date.now()+(data.expires_in||3600)*1000,user:data.user};localStorage.setItem(SESSION_KEY,JSON.stringify(session));return session;}
export async function restoreSession(){const hash=window.location.hash.startsWith('#')?new URLSearchParams(window.location.hash.slice(1)):new URLSearchParams();const invitedAccess=hash.get('access_token');const linkType=hash.get('type');if(invitedAccess&&(linkType==='invite'||linkType==='recovery')){const user=await request('/auth/v1/user',{token:invitedAccess});const invited={access_token:invitedAccess,refresh_token:hash.get('refresh_token'),expires_at:Date.now()+Number(hash.get('expires_in')||3600)*1000,user,needs_password_setup:true};localStorage.setItem(SESSION_KEY,JSON.stringify(invited));window.history.replaceState({},document.title,window.location.pathname+window.location.search);return invited;}const raw=localStorage.getItem(SESSION_KEY);if(!raw)return null;let session;try{session=JSON.parse(raw);}catch{localStorage.removeItem(SESSION_KEY);localStorage.removeItem(PROFILE_CACHE_KEY);return null;}if(session.expires_at>Date.now()+60000)return session;if(!session.refresh_token){localStorage.removeItem(SESSION_KEY);localStorage.removeItem(PROFILE_CACHE_KEY);return null;}try{const next=await request('/auth/v1/token?grant_type=refresh_token',{method:'POST',body:{refresh_token:session.refresh_token}});const updated={...session,...next,expires_at:Date.now()+(next.expires_in||3600)*1000};localStorage.setItem(SESSION_KEY,JSON.stringify(updated));return updated;}catch{localStorage.removeItem(SESSION_KEY);localStorage.removeItem(PROFILE_CACHE_KEY);return null;}}
export async function getWorkspaceProfile(session){const rows=await request('/rest/v1/profiles?select=id,full_name,email,system_role,is_active&id=eq.'+encodeURIComponent(session.user.id)+'&limit=1',{token:session.access_token});const profile=rows?.[0];if(!profile||!profile.is_active)throw new Error('Your account is not active in the Education ERP. Contact the administrator.');const memberships=await request('/rest/v1/branch_memberships?select=role,branch_id,branches(name,code)&user_id=eq.'+encodeURIComponent(session.user.id)+'&is_active=eq.true',{token:session.access_token}).catch(()=>[]);if(profile.system_role!=='director'&&!memberships.length)throw new Error('Your account has no active institution access. Contact the Director or institution manager.');const roleLabel=profile.system_role==='director'?'Director / Super Admin':(memberships[0]?.role||'User').replaceAll('_',' ').replace(/\b\w/g,c=>c.toUpperCase());const fullProfile={...profile,roleLabel,memberships};try{localStorage.setItem(PROFILE_CACHE_KEY,JSON.stringify({userId:session.user.id,profile:fullProfile}));}catch{/* storage quota ignore */}return fullProfile;}
export async function listRecords(table,session,{select='*',filters={},order='created_at.desc',limit=500}={}){const params=new URLSearchParams({select,order,limit:String(limit)});for(const [key,value] of Object.entries(filters))params.set(key,value);return request('/rest/v1/'+table+'?'+params.toString(),{token:session.access_token});}
export async function rpc(functionName,args,session){return request('/rest/v1/rpc/'+encodeURIComponent(functionName),{method:'POST',body:args,token:session.access_token});}
export async function insertRecord(table,record,session){const result=await request('/rest/v1/'+table,{method:'POST',body:record,token:session.access_token,prefer:'return=representation'});return Array.isArray(result)?result[0]:result;}
export async function updateRecord(table,filters,changes,session){const params=new URLSearchParams();for(const [key,value] of Object.entries(filters))params.set(key,value);return request('/rest/v1/'+table+'?'+params.toString(),{method:'PATCH',body:changes,token:session.access_token,prefer:'return=representation'});}
export async function getBranches(session){return listRecords('branches',session,{select:'id,code,name',order:'name.asc',limit:20});}
export async function setAccountPassword(password,session){const data=await request('/auth/v1/user',{method:'PUT',body:{password},token:session.access_token});const next={...session,needs_password_setup:false};localStorage.setItem(SESSION_KEY,JSON.stringify(next));return data;}
export async function requestPasswordReset(email){return request('/auth/v1/recover',{method:'POST',body:{email:email.trim(),redirect_to:window.location.origin+window.location.pathname}});}
export async function signOut(){const raw=localStorage.getItem(SESSION_KEY);if(raw){try{const session=JSON.parse(raw);await request('/auth/v1/logout',{method:'POST',token:session.access_token});}catch{/* local sign-out still proceeds */}}localStorage.removeItem(SESSION_KEY);localStorage.removeItem(PROFILE_CACHE_KEY);}

export async function inviteUser(payload,session){return request('/functions/v1/invite-user',{method:'POST',body:payload,token:session.access_token});}
export async function manageUser(payload,session){return request('/functions/v1/manage-user',{method:'POST',body:payload,token:session.access_token});}

export async function listInstitutionDocuments(branchId,session){
 return request('/storage/v1/object/list/education-documents',{method:'POST',body:{prefix:branchId,limit:100,offset:0,sortBy:{column:'created_at',order:'desc'}},token:session.access_token});
}
export async function uploadInstitutionDocument(branchId,file,session){
 config();
 if(!branchId||!file)throw new Error('Choose an institution and a file.');
 if(file.size>20*1024*1024)throw new Error('Documents must be 20 MB or smaller.');
 const safeName=String(file.name).replace(/[\\/\\\\]/g,'_');
 const path=branchId+'/'+Date.now()+'-'+safeName;
 const response=await fetch(URL.replace(/\/$/,'')+'/storage/v1/object/education-documents/'+path.split('/').map(encodeURIComponent).join('/'),{
  method:'POST',headers:{apikey:KEY,Authorization:'Bearer '+session.access_token,'Content-Type':file.type||'application/octet-stream','x-upsert':'false'},body:file
 });
 const data=await response.json().catch(()=>null);
 if(!response.ok)throw new Error(data?.message||data?.error||'Document upload failed ('+response.status+').');
 return {name:safeName,path,created_at:new Date().toISOString(),size:file.size};
}
export async function downloadInstitutionDocument(path,session){
 config();
 const response=await fetch(URL.replace(/\/$/,'')+'/storage/v1/object/authenticated/education-documents/'+path.split('/').map(encodeURIComponent).join('/'),{
  headers:{apikey:KEY,Authorization:'Bearer '+session.access_token}
 });
 if(!response.ok)throw new Error('Unable to download document ('+response.status+').');
 return response.blob();
}


const COURSE_MODULE_BUCKET = 'course-modules';
export async function uploadCourseModuleFile(branchId,moduleId,file,session){
 config();
 if(!branchId||!moduleId||!file)throw new Error('Choose a course material file.');
 if(file.size>30*1024*1024)throw new Error('Course material files must be 30 MB or smaller.');
 const safeName=String(file.name).replace(/[\\/\\\\]/g,'_').replace(/[^a-zA-Z0-9._ -]/g,'_');
 const path=branchId+'/'+moduleId+'/'+Date.now()+'-'+safeName;
 const response=await fetch(URL.replace(/\/$/,'')+'/storage/v1/object/'+COURSE_MODULE_BUCKET+'/'+path.split('/').map(encodeURIComponent).join('/'),{
  method:'POST',headers:{apikey:KEY,Authorization:'Bearer '+session.access_token,'Content-Type':file.type||'application/octet-stream','x-upsert':'true'},body:file
 });
 const data=await response.json().catch(()=>null);
 if(!response.ok)throw new Error(data?.message||data?.error||'Course material upload failed ('+response.status+').');
 return {path,name:safeName,type:file.type||'application/octet-stream',size:file.size};
}
export async function downloadCourseModuleFile(path,session){
 config();
 const response=await fetch(URL.replace(/\/$/,'')+'/storage/v1/object/authenticated/'+COURSE_MODULE_BUCKET+'/'+path.split('/').map(encodeURIComponent).join('/'),{
  headers:{apikey:KEY,Authorization:'Bearer '+session.access_token}
 });
 if(!response.ok)throw new Error('Unable to download course material ('+response.status+').');
 return response.blob();
}
export async function deleteCourseModuleFile(path,session){
 config();
 const response=await fetch(URL.replace(/\/$/,'')+'/storage/v1/object/'+COURSE_MODULE_BUCKET,{
  method:'DELETE',headers:{apikey:KEY,Authorization:'Bearer '+session.access_token,'Content-Type':'application/json'},body:JSON.stringify({prefixes:[path]})
 });
 if(!response.ok){const data=await response.json().catch(()=>null);throw new Error(data?.message||'Unable to remove course material.');}
}
