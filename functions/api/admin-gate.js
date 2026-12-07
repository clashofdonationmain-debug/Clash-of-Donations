const json=(data,status=200)=>Response.json(data,{status,headers:{"Cache-Control":"no-store","Pragma":"no-cache"}});
const enc=new TextEncoder();
function equal(a,b){const x=enc.encode(a),y=enc.encode(b);let diff=x.length^y.length;for(let i=0;i<Math.max(x.length,y.length);i++)diff|=(x[i]||0)^(y[i]||0);return diff===0;}
export async function onRequest({request,env}){
 if(request.method!=="POST")return json({ok:false,error:"Method not allowed."},405);
 if(!env.COD_ADMIN_SEARCH_KEY)return json({ok:false,error:"Admin search shortcut is not configured."},503);
 let body;try{body=await request.json()}catch{return json({ok:false,error:"Invalid request."},400)}
 const value=String(body.value||"").trim();
 if(value.length>128||!equal(value,env.COD_ADMIN_SEARCH_KEY))return json({ok:false},200);
 return json({ok:true,redirect:"/cod-control-7x9-private-4m2q.html"});
}
