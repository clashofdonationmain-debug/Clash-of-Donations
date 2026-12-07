export async function onRequest({env}) {
  return Response.json({url:env.SUPABASE_URL||"",anonKey:env.SUPABASE_ANON_KEY||""},{headers:{"Cache-Control":"no-store"}});
}