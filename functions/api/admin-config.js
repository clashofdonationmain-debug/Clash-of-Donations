const PUBLISHABLE_KEY="sb_publishable_1PZBuUM8l50Kvr4MCZG5Jg_AG2v911a";
export async function onRequest({env}) {
 return Response.json({url:env.SUPABASE_URL||"",anonKey:PUBLISHABLE_KEY},{headers:{"Cache-Control":"no-store"}});
}