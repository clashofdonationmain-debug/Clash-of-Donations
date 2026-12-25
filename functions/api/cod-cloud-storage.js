import { verifyAdminToken } from "./admin-auth.js";
import { listProviders, uploadToPool, readObject, deleteObject } from "../lib/cod-cloud-storage.js";

const json=(data,status=200)=>Response.json(data,{status,headers:{"Cache-Control":"no-store","Content-Type":"application/json"}});
const db=(env)=>env.SUPABASE_URL.replace(/\/$/,"")+"/rest/v1";
const dbHeaders=env=>({apikey:env.SUPABASE_SERVICE_ROLE_KEY,Authorization:"Bearer "+env.SUPABASE_SERVICE_ROLE_KEY,Accept:"application/json","Content-Type":"application/json"});
const attachmentHeader=name=>{
 const value=String(name||"download").replace(/[\\/\r\n\0]/g,"_").slice(0,180)||"download";
 const fallback=value.replace(/[^\x20-\x7E]/g,"_").replace(/["\\]/g,"_");
 const encoded=encodeURIComponent(value).replace(/['()*]/g,c=>"%"+c.charCodeAt(0).toString(16).toUpperCase());
 return "attachment; filename=\""+fallback+"\"; filename*=UTF-8''"+encoded;
};
async function settings(env){
 const r=await fetch(db(env)+"/cod_storage_pool_settings?id=eq.1&select=*",{headers:dbHeaders(env)});
 if(!r.ok)throw new Error("Storage settings are unavailable. Apply the storage foundation migration in the test database first.");
 const rows=await r.json();if(!rows.length)throw new Error("Storage pool settings row is missing.");
 return rows[0];
}
async function getObject(env,id){
 const r=await fetch(db(env)+"/cod_storage_objects?id=eq."+encodeURIComponent(id)+"&status=eq.active&select=*",{headers:dbHeaders(env)});
 if(!r.ok)throw new Error("Could not look up storage metadata.");
 const rows=await r.json();if(!rows.length)throw new Error("Storage object not found.");
 return rows[0];
}
export async function onRequest({request,env}){
 if(!["GET","POST","DELETE"].includes(request.method))return json({ok:false,error:"Method not allowed."},405);
 const host=new URL(request.url).hostname.toLowerCase();
 if(host!=="clashofdonations.com"&&host!=="www.clashofdonations.com"&&env.CF_PAGES_BRANCH&&env.CF_PAGES_BRANCH!=="main"){if(!env.COD_PREVIEW_ADMIN_USERNAME||!env.COD_PREVIEW_ADMIN_PASSWORD||!env.COD_PREVIEW_SESSION_SECRET)return json({ok:false,error:"Preview-only admin secrets are not configured."},503);}else if(!env.SUPABASE_URL||!env.SUPABASE_SERVICE_ROLE_KEY||!env.ADMIN_SESSION_SECRET)return json({ok:false,error:"Storage admin service is not configured."},503);
 try{
  const admin=await verifyAdminToken(request,env);
  if(admin.adminRole!=="owner")return json({ok:false,error:"COD Cloud Storage is available to the Main Admin only."},403);
  if(host!=="clashofdonations.com"&&host!=="www.clashofdonations.com"&&env.CF_PAGES_BRANCH&&env.CF_PAGES_BRANCH!=="main")return json({ok:false,error:"COD Cloud storage operations are disabled in Preview sandbox."},403);
  const config=await settings(env);
  if(request.method==="GET"){
   const id=new URL(request.url).searchParams.get("id");
   if(id){
    if(!/^\d+$/.test(id))return json({ok:false,error:"A valid object ID is required."},400);
    const row=await getObject(env,id),object=await readObject(env,row);
    return new Response(object.body,{status:200,headers:{
     "Content-Type":row.content_type||"application/octet-stream",
     "Content-Length":String(row.size_bytes),
     "Content-Disposition":attachmentHeader(row.original_name),
     "Cache-Control":"private, no-store","X-Content-Type-Options":"nosniff"
    }});
   }
   const providers=await listProviders(env,config);
   if(new URL(request.url).searchParams.get("list")==="1"){
    const objectsRes=await fetch(db(env)+"/cod_storage_objects?select=id,provider,original_name,size_bytes,content_type,status,created_at&order=created_at.desc&limit=50",{headers:dbHeaders(env)});
    if(!objectsRes.ok)return json({ok:false,error:"Could not load COD Cloud object list."},502);
    return json({ok:true,enabled:config.enabled===true,cutover_at:config.cutover_at||null,providers,objects:await objectsRes.json()});
   }
   return json({ok:true,enabled:config.enabled===true,cutover_at:config.cutover_at||null,providers});
  }
  if(request.method==="POST"){
   if(config.enabled!==true)return json({ok:false,error:"COD Cloud Storage Pool is disabled. Keep the current Supabase upload path until explicit cutover."},409);
   const form=await request.formData(),file=form.get("file");
   if(!(file instanceof File)||!file.size)return json({ok:false,error:"Select a non-empty file."},400);
   const max=10*1024*1024;
   if(file.size>max)return json({ok:false,error:"File exceeds the 10 MB initial upload limit."},413);
   const bytes=new Uint8Array(await file.arrayBuffer());
   const saved=await uploadToPool(env,config,bytes,{contentType:file.type||"application/octet-stream"});
   const record={...saved,original_name:String(file.name||"upload").slice(0,180),status:"active",created_at:new Date().toISOString()};
   const insert=await fetch(db(env)+"/cod_storage_objects",{method:"POST",headers:{...dbHeaders(env),Prefer:"return=representation"},body:JSON.stringify(record)});
   if(!insert.ok){
    await deleteObject(env,record).catch(()=>{});
    return json({ok:false,error:"File upload was rolled back because metadata could not be saved."},502);
   }
   const rows=await insert.json();
   return json({ok:true,object:rows[0]},201);
  }
  const id=new URL(request.url).searchParams.get("id");
  if(!id||!/^\d+$/.test(id))return json({ok:false,error:"A valid object ID is required."},400);
  const row=await getObject(env,id);
  await deleteObject(env,row);
  const update=await fetch(db(env)+"/cod_storage_objects?id=eq."+encodeURIComponent(id),{method:"PATCH",headers:{...dbHeaders(env),Prefer:"return=minimal"},body:JSON.stringify({status:"deleted",deleted_at:new Date().toISOString()})});
  if(!update.ok)return json({ok:false,error:"Object was deleted, but metadata update failed. Reconcile this record before retrying."},502);
  return json({ok:true,deleted:true});
 }catch(error){
  const message=error.message||"Storage operation failed.";
  const status=/admin login required|invalid admin session|admin session expired|admin credentials changed/i.test(message)?401:503;
  return json({ok:false,error:message},status);
 }
}
