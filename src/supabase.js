const URL=import.meta.env?.VITE_SUPABASE_URL;
const KEY=import.meta.env?.VITE_SUPABASE_PUBLISHABLE_KEY;
const SESSION_KEY='education-erp-auth-session';
const PROFILE_CACHE_KEY='education-erp-profile-cache';
export function hasSavedSession(){return Boolean(localStorage.getItem(SESSION_KEY)||window.location.hash.includes('access_token='));}
export function getCachedWorkspace(){try{if(window.location.hash.includes('access_token='))return null;const raw=localStorage.getItem(SESSION_KEY);const pRaw=localStorage.getItem(PROFILE_CACHE_KEY);if(!raw||!pRaw)return null;const session=JSON.parse(raw);const cached=JSON.parse(pRaw);if(!session?.access_token||!session?.user?.id||cached?.userId!==session.user.id)return null;if(!(session.expires_at>Date.now()+60000))return null;return{session,profile:cached.profile};}catch{return null;}}
const lookupCache=new Map();
const inFlightRequests=new Map();
let refreshPromise=null;
const BRANCHES_TTL_MS=5*60*1000;
const LOOKUP_TTL_MS=60*1000;
export function invalidateWorkspaceCache(prefix){if(!prefix){lookupCache.clear();return;}for(const key of lookupCache.keys()){if(key.includes(prefix))lookupCache.delete(key);}}
function cacheScope(session){return session?.user?.id||'anon';}
export function getCachedBranches(session){const entry=lookupCache.get(cacheScope(session)+':branches');return entry&&entry.expiresAt>Date.now()?entry.data:null;}
export const isSupabaseConfigured=Boolean(URL&&KEY);
function config(){if(!isSupabaseConfigured)throw new Error('Supabase is not configured. Add VITE_SUPABASE_URL and VITE_SUPABASE_PUBLISHABLE_KEY to the deployment environment.');}
async function rawFetch(path,{method='GET',body,token,prefer}={}){config();const headers={apikey:KEY,...(body?{'Content-Type':'application/json'}:{}),...(token?{Authorization:'Bearer '+token}:{}),...(prefer?{Prefer:prefer}:{})};const response=await fetch(URL.replace(/\/$/,'')+path,{method,cache:'no-store',headers,...(body?{body:JSON.stringify(body)}:{})});const data=await response.json().catch(()=>null);return{response,data};}
async function refreshStoredSession(){if(refreshPromise)return refreshPromise;refreshPromise=(async()=>{const raw=localStorage.getItem(SESSION_KEY);if(!raw)return null;let session;try{session=JSON.parse(raw);}catch{localStorage.removeItem(SESSION_KEY);localStorage.removeItem(PROFILE_CACHE_KEY);return null;}if(!session?.refresh_token){localStorage.removeItem(SESSION_KEY);localStorage.removeItem(PROFILE_CACHE_KEY);return null;}try{const{response,data:next}=await rawFetch('/auth/v1/token?grant_type=refresh_token',{method:'POST',body:{refresh_token:session.refresh_token}});if(!response.ok||!next?.access_token){throw new Error(next?.error_description||next?.message||'Session expired');}const nextUser=next.user||session.user;const nextSetup=Boolean(nextUser?.user_metadata?.must_change_password||session.needs_password_setup);const updated={...session,...next,user:nextUser,needs_password_setup:nextSetup,expires_at:Date.now()+(next.expires_in||3600)*1000};localStorage.setItem(SESSION_KEY,JSON.stringify(updated));if(typeof window!=='undefined')window.dispatchEvent(new CustomEvent('erp-session-updated',{detail:updated}));return updated;}catch{localStorage.removeItem(SESSION_KEY);localStorage.removeItem(PROFILE_CACHE_KEY);if(typeof window!=='undefined')window.dispatchEvent(new CustomEvent('erp-session-expired'));return null;}})().finally(()=>{refreshPromise=null;});return refreshPromise;}
async function request(path,{method='GET',body,token,prefer}={}){const{response,data}=await rawFetch(path,{method,body,token,prefer});if(!response.ok){const msg=data?.message||data?.msg||data?.error_description||data?.details||data?.error||'Supabase request failed ('+response.status+').';const isJwtExpired=token&&!path.startsWith('/auth/v1/token')&&(response.status===401||/jwt expired/i.test(String(msg)));if(isJwtExpired){const refreshed=await refreshStoredSession();if(refreshed?.access_token){const retry=await rawFetch(path,{method,body,token:refreshed.access_token,prefer});if(retry.response.ok)return retry.data;const retryMsg=retry.data?.message||retry.data?.msg||retry.data?.error_description||retry.data?.details||retry.data?.error||'Supabase request failed ('+retry.response.status+').';throw new Error(retryMsg);}throw new Error('Session expired. Please sign in again.');}throw new Error(msg);}return data;}
export async function signIn(email,password){const data=await request('/auth/v1/token?grant_type=password',{method:'POST',body:{email:email.trim(),password}});if(!data.access_token)throw new Error('Sign-in response did not include an access token.');const mustChange=Boolean(data.user?.user_metadata?.must_change_password);const session={access_token:data.access_token,refresh_token:data.refresh_token,expires_at:Date.now()+(data.expires_in||3600)*1000,user:data.user,needs_password_setup:mustChange};localStorage.setItem(SESSION_KEY,JSON.stringify(session));invalidateWorkspaceCache();return session;}
export async function restoreSession(){const hash=window.location.hash.startsWith('#')?new URLSearchParams(window.location.hash.slice(1)):new URLSearchParams();const invitedAccess=hash.get('access_token');const linkType=hash.get('type');if(invitedAccess&&(linkType==='invite'||linkType==='recovery')){const user=await request('/auth/v1/user',{token:invitedAccess});const invited={access_token:invitedAccess,refresh_token:hash.get('refresh_token'),expires_at:Date.now()+Number(hash.get('expires_in')||3600)*1000,user,needs_password_setup:true};localStorage.setItem(SESSION_KEY,JSON.stringify(invited));window.history.replaceState({},document.title,window.location.pathname+window.location.search);return invited;}const raw=localStorage.getItem(SESSION_KEY);if(!raw)return null;let session;try{session=JSON.parse(raw);}catch{localStorage.removeItem(SESSION_KEY);localStorage.removeItem(PROFILE_CACHE_KEY);return null;}const needsSetup=Boolean(session.needs_password_setup||session.user?.user_metadata?.must_change_password);if(session.expires_at>Date.now()+60000)return needsSetup!==Boolean(session.needs_password_setup)?{...session,needs_password_setup:needsSetup}:session;return refreshStoredSession();}
export async function getWorkspaceProfile(session){const [rows,memberships]=await Promise.all([request('/rest/v1/profiles?select=id,full_name,email,system_role,is_active&id=eq.'+encodeURIComponent(session.user.id)+'&limit=1',{token:session.access_token}),request('/rest/v1/branch_memberships?select=role,branch_id,is_active,branches(name,code)&user_id=eq.'+encodeURIComponent(session.user.id)+'&is_active=eq.true',{token:session.access_token}).catch(()=>[])]);const profile=rows?.[0];if(!profile||!profile.is_active)throw new Error('Your account is not active in the Education ERP. Contact the administrator.');if(profile.system_role!=='director'&&!memberships.length)throw new Error('Your account has no active institution access. Contact the Director or institution manager.');const roleLabel=profile.system_role==='director'?'Director / Super Admin':(memberships[0]?.role||'User').replaceAll('_',' ').replace(/\b\w/g,c=>c.toUpperCase());const fullProfile={...profile,roleLabel,memberships};try{localStorage.setItem(PROFILE_CACHE_KEY,JSON.stringify({userId:session.user.id,profile:fullProfile}));}catch{/* storage quota ignore */}return fullProfile;}
const DEFAULT_ORDERS={attendance_records:'submitted_at.desc',class_enrolments:'enrolled_at.desc',teacher_availability_slots:'weekday.asc,slot_start.asc',course_modules:'updated_at.desc',student_fee_balances:'due_date.asc,fee_account_id.desc'};
export async function listRecords(table,session,{select='*',filters={},order,limit=500}={}){const resolvedOrder=order||DEFAULT_ORDERS[table]||'created_at.desc';const params=new URLSearchParams({select,order:resolvedOrder,limit:String(limit)});for(const [key,value] of Object.entries(filters))params.set(key,value);return request('/rest/v1/'+table+'?'+params.toString(),{token:session.access_token});}
export async function listRecordsCached(table,session,opts={},ttlMs=LOOKUP_TTL_MS){const resolvedOrder=opts.order||DEFAULT_ORDERS[table]||'created_at.desc';const params=new URLSearchParams({select:opts.select||'*',order:resolvedOrder,limit:String(opts.limit||500)});for(const [key,value] of Object.entries(opts.filters||{}))params.set(key,value);const cacheKey=cacheScope(session)+':'+table+':'+params.toString();const cached=lookupCache.get(cacheKey);if(cached&&cached.expiresAt>Date.now())return cached.data;if(inFlightRequests.has(cacheKey))return inFlightRequests.get(cacheKey);const p=listRecords(table,session,{...opts,order:resolvedOrder}).then(data=>{lookupCache.set(cacheKey,{data,expiresAt:Date.now()+ttlMs});return data;}).finally(()=>{inFlightRequests.delete(cacheKey);});inFlightRequests.set(cacheKey,p);return p;}
export async function rpc(functionName,args,session){const data=await request('/rest/v1/rpc/'+encodeURIComponent(functionName),{method:'POST',body:args,token:session.access_token});invalidateWorkspaceCache();return data;}
export async function insertRecord(table,record,session){const result=await request('/rest/v1/'+table,{method:'POST',body:record,token:session.access_token,prefer:'return=representation'});invalidateWorkspaceCache();return Array.isArray(result)?result[0]:result;}
export async function updateRecord(table,filters,changes,session){const params=new URLSearchParams();for(const [key,value] of Object.entries(filters))params.set(key,value);const result=await request('/rest/v1/'+table+'?'+params.toString(),{method:'PATCH',body:changes,token:session.access_token,prefer:'return=representation'});invalidateWorkspaceCache();return result;}
export async function deleteRecord(table,filters,session){const params=new URLSearchParams();for(const [key,value] of Object.entries(filters))params.set(key,value);const result=await request('/rest/v1/'+table+'?'+params.toString(),{method:'DELETE',token:session.access_token,prefer:'return=representation'});invalidateWorkspaceCache();return result;}
export async function getBranches(session){const cacheKey=cacheScope(session)+':branches';const cached=lookupCache.get(cacheKey);if(cached&&cached.expiresAt>Date.now())return cached.data;if(inFlightRequests.has(cacheKey))return inFlightRequests.get(cacheKey);const p=listRecords('branches',session,{select:'id,code,name',order:'name.asc',limit:20}).then(data=>{lookupCache.set(cacheKey,{data,expiresAt:Date.now()+BRANCHES_TTL_MS});return data;}).finally(()=>{inFlightRequests.delete(cacheKey);});inFlightRequests.set(cacheKey,p);return p;}
export async function setAccountPassword(password,session){const prevMeta=session?.user?.user_metadata||{};const data=await request('/auth/v1/user',{method:'PUT',body:{password,data:{...prevMeta,must_change_password:false}},token:session.access_token});const nextUser=data?.user||data||{...session.user,user_metadata:{...prevMeta,must_change_password:false}};const next={...session,user:{...session.user,...nextUser,user_metadata:{...prevMeta,...(nextUser?.user_metadata||{}),must_change_password:false}},needs_password_setup:false};localStorage.setItem(SESSION_KEY,JSON.stringify(next));return next;}
export async function requestPasswordReset(email){return request('/auth/v1/recover',{method:'POST',body:{email:email.trim(),redirect_to:window.location.origin+window.location.pathname}});}
export async function signOut(){const raw=localStorage.getItem(SESSION_KEY);if(raw){try{const session=JSON.parse(raw);await request('/auth/v1/logout',{method:'POST',token:session.access_token});}catch{/* local sign-out still proceeds */}}invalidateWorkspaceCache();inFlightRequests.clear();localStorage.removeItem(SESSION_KEY);localStorage.removeItem(PROFILE_CACHE_KEY);}

export async function inviteUser(payload,session){const data=await request('/functions/v1/invite-user',{method:'POST',body:payload,token:session.access_token});invalidateWorkspaceCache();return data;}
export async function manageUser(payload,session){const data=await request('/functions/v1/manage-user',{method:'POST',body:payload,token:session.access_token});invalidateWorkspaceCache();return data;}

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
