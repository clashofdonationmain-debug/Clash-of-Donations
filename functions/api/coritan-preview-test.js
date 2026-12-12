import { verifyAdminToken } from "./admin-auth.js";
import { testCoritanConnection } from "../lib/cod-cloud-storage.js";

const json=(body,status=200)=>Response.json(body,{status,headers:{"Cache-Control":"no-store","Content-Type":"application/json"}});

export async function onRequest({request,env}) {
  if (request.method !== "POST") return json({ok:false,error:"Method not allowed."},405);
  const host=new URL(request.url).hostname.toLowerCase();
  const isProductionHost=host==="clashofdonations.com"||host==="www.clashofdonations.com";
  // This endpoint is deliberately Preview-only. It must never write to a production bucket.
  if (isProductionHost || !env.CF_PAGES_BRANCH || env.CF_PAGES_BRANCH==="main") {
    return json({ok:false,error:"Coritan connectivity tests are disabled outside Preview."},403);
  }
  try {
    await verifyAdminToken(request,env);
    const result=await testCoritanConnection(env);
    if (!result.configured) return json({ok:false,error:"Coritan Preview credentials are not fully configured.",result},503);
    const ok=result.upload_ok&&result.download_ok&&result.delete_ok&&result.cleanup_complete;
    return json({ok,result,message:ok
      ?"Coritan Preview upload, download, checksum and cleanup tests passed."
      :"Coritan Preview connectivity test did not fully pass. Production was not changed."},ok?200:502);
  } catch (error) {
    const message=String(error?.message||"Preview authorization failed.");
    const status=/admin login required|invalid preview admin session|preview admin session expired/i.test(message)?401:503;
    return json({ok:false,error:message,production_unchanged:true},status);
  }
}
