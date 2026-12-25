const json=(data,status=200)=>Response.json(data,{status,headers:{"Cache-Control":"no-store","Pragma":"no-cache"}});
const enc=new TextEncoder();
const b64u=b=>btoa(String.fromCharCode(...new Uint8Array(b))).replaceAll("+","-").replaceAll("/","_").replaceAll("=","");
function equal(a,b){const x=enc.encode(a),y=enc.encode(b);let d=x.length^y.length;for(let i=0;i<Math.max(x.length,y.length);i++)d|=(x[i]||0)^(y[i]||0);return d===0;}
async function hash(password,salt,iterations){const k=await crypto.subtle.importKey("raw",enc.encode(password),"PBKDF2",false,["deriveBits"]);return b64u(await crypto.subtle.deriveBits({name:"PBKDF2",salt,iterations,hash:"SHA-256"},k,256));}
export async function onRequest({request,env}){
 if(request.method!=="POST")return json({ok:false,error:"Method not allowed."},405);
 const missing=["COD_ADMIN_RESET_KEY","SUPABASE_URL","SUPABASE_SERVICE_ROLE_KEY"].filter(k=>!env[k]);if(missing.length)return json({ok:false,error:"Cloudflare is not passing these Production secrets to the reset function: "+missing.join(", ")+"."},503);
 let b;try{b=await request.json()}catch{return json({ok:false,error:"Invalid request."},400)}
 const resetKey=String(b.reset_key||""),username=String(b.username||"").trim(),password=String(b.password||"");
 if(!equal(resetKey,env.COD_ADMIN_RESET_KEY))return json({ok:false,error:"Invalid reset code."},401);
 if(!/^[A-Za-z0-9_.-]{3,32}$/.test(username))return json({ok:false,error:"Username must be 3–32 characters."},400);
 if(password.length<14||password.length>200)return json({ok:false,error:"Password must be at least 14 characters."},400);
 try{
  const base=(env.SUPABASE_URL.endsWith("/")?env.SUPABASE_URL.slice(0,-1):env.SUPABASE_URL)+"/rest/v1/cod_admin_accounts";
  const headers={apikey:env.SUPABASE_SERVICE_ROLE_KEY,Authorization:"Bearer "+env.SUPABASE_SERVICE_ROLE_KEY,"Content-Type":"application/json"};
  const check=await fetch(base+"?role=eq.owner&select=id,session_version",{headers});
  if(!check.ok)return json({ok:false,error:"Could not access admin credential store."},503);
  const rows=await check.json();if(!rows.length)return json({ok:false,error:"Admin account not found."},404);
  const salt=crypto.getRandomValues(new Uint8Array(16)),iterations=310000;
  const password_hash=await hash(password,salt,iterations);
  const patch=await fetch(base+"?id=eq."+rows[0].id,{method:"PATCH",headers:{...headers,Prefer:"return=minimal"},body:JSON.stringify({username,salt:b64u(salt),password_hash,iterations,session_version:Number(rows[0].session_version||1)+1,updated_at:new Date().toISOString()})});
  if(!patch.ok)return json({ok:false,error:"Could not update admin credentials."},503);
  return json({ok:true,message:"Admin login reset. Remove COD_ADMIN_RESET_KEY from Cloudflare after this reset."});
 }catch{return json({ok:false,error:"Reset failed. Please try again."},503);}
}