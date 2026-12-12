// COD Cloud private S3-compatible object storage router.
// Runs only in Cloudflare Pages Functions; never expose provider keys to browsers.
const encoder = new TextEncoder();
const hex = bytes => [...new Uint8Array(bytes)].map(b => b.toString(16).padStart(2, "0")).join("");
const sha256 = async value => hex(await crypto.subtle.digest("SHA-256", value));
const hmac = async (key, value) => { const cryptoKey = key instanceof CryptoKey ? key : await crypto.subtle.importKey("raw", key, {name:"HMAC",hash:"SHA-256"}, false, ["sign"]); return crypto.subtle.sign("HMAC", cryptoKey, typeof value === "string" ? encoder.encode(value) : value); };
const awsEncode = value => encodeURIComponent(value).replace(/[!'()*]/g, c => "%" + c.charCodeAt(0).toString(16).toUpperCase());
const canonicalQuery = params => [...params.entries()]
  .map(([k,v]) => [awsEncode(k), awsEncode(v)])
  .sort((a,b) => a[0].localeCompare(b[0]) || a[1].localeCompare(b[1]))
  .map(([k,v]) => k + "=" + v).join("&");
const xmlValue = (xml, name) => {
  const match = xml.match(new RegExp("<" + name + ">([\\s\\S]*?)</" + name + ">"));
  return match ? match[1].replace(/&amp;/g,"&").replace(/&lt;/g,"<").replace(/&gt;/g,">").replace(/&quot;/g,'"').replace(/&apos;/g,"'") : "";
};

async function signingKey(secret, date, region) {
  const raw = await hmac(encoder.encode("AWS4" + secret), date);
  const kDate = await crypto.subtle.importKey("raw", raw, {name:"HMAC",hash:"SHA-256"}, false, ["sign"]);
  const kRegion = await hmac(kDate, region);
  const kRegionKey = await crypto.subtle.importKey("raw", kRegion, {name:"HMAC",hash:"SHA-256"}, false, ["sign"]);
  const kService = await hmac(kRegionKey, "s3");
  const kServiceKey = await crypto.subtle.importKey("raw", kService, {name:"HMAC",hash:"SHA-256"}, false, ["sign"]);
  const kSigning = await hmac(kServiceKey, "aws4_request");
  return crypto.subtle.importKey("raw", kSigning, {name:"HMAC",hash:"SHA-256"}, false, ["sign"]);
}

async function s3Request(provider, method, key="", body=null, extraHeaders={}, query={}) {
  const endpoint = new URL(provider.endpoint);
  // Preserve an endpoint path prefix (some S3-compatible providers use one).
  const endpointPrefix = endpoint.pathname.replace(/\/+$/, "");
  const path = endpointPrefix + "/" + awsEncode(provider.bucket) + (key ? "/" + key.split("/").map(awsEncode).join("/") : "");
  const params = new URLSearchParams();
  for (const [k,v] of Object.entries(query)) if (v !== undefined && v !== null) params.set(k, String(v));
  const q = canonicalQuery(params);
  const url = endpoint.origin + path + (q ? "?" + q : "");
  const now = new Date();
  const amzDate = now.toISOString().replace(/[:-]|\.\d{3}/g,"");
  const date = amzDate.slice(0,8);
  const payloadHash = await sha256(body === null ? new Uint8Array() : body);
  const headers = new Headers(extraHeaders);
  headers.set("x-amz-date", amzDate);
  headers.set("x-amz-content-sha256", payloadHash);
  const signedNames = ["host", ...[...headers.keys()].map(x=>x.toLowerCase())].sort();
  const canonicalHeaders = signedNames.map(name => name === "host" ? "host:" + endpoint.host + "\n" : name + ":" + headers.get(name).trim().replace(/\s+/g," ") + "\n").join("");
  const canonicalRequest = [method, path, q, canonicalHeaders, signedNames.join(";"), payloadHash].join("\n");
  const scope = date + "/" + provider.region + "/s3/aws4_request";
  const stringToSign = ["AWS4-HMAC-SHA256",amzDate,scope,await sha256(encoder.encode(canonicalRequest))].join("\n");
  const keyMaterial = await signingKey(provider.secret, date, provider.region);
  const signature = hex(await hmac(keyMaterial, stringToSign));
  headers.set("Authorization","AWS4-HMAC-SHA256 Credential="+provider.accessKey+"/"+scope+", SignedHeaders="+signedNames.join(";")+", Signature="+signature);
  return fetch(url,{method,headers,body:body===null?undefined:body});
}

function providerConfigs(env) {
  return [
    {id:"tigris",endpoint:env.COD_TIGRIS_ENDPOINT||"https://t3.storage.dev",bucket:env.COD_TIGRIS_BUCKET,accessKey:env.COD_TIGRIS_ACCESS_KEY_ID,secret:env.COD_TIGRIS_SECRET_ACCESS_KEY,region:env.COD_TIGRIS_REGION||"auto"},
    {id:"filebase",endpoint:env.COD_FILEBASE_ENDPOINT||"https://s3.filebase.io",bucket:env.COD_FILEBASE_BUCKET,accessKey:env.COD_FILEBASE_ACCESS_KEY_ID,secret:env.COD_FILEBASE_SECRET_ACCESS_KEY,region:env.COD_FILEBASE_REGION||"auto"},
    {id:"coritan",endpoint:env.COD_CORITAN_ENDPOINT,bucket:env.COD_CORITAN_BUCKET,accessKey:env.COD_CORITAN_ACCESS_KEY_ID,secret:env.COD_CORITAN_SECRET_ACCESS_KEY,region:env.COD_CORITAN_REGION}
  ].filter(p=>p.endpoint&&p.bucket&&p.accessKey&&p.secret&&p.region);
}

async function bucketUsage(provider) {
  let token = null, total = 0, pages = 0;
  do {
    if (++pages > 1000) throw new Error("Provider usage scan exceeded safe page limit.");
    const res = await s3Request(provider,"GET","",null,{},{"list-type":"2","continuation-token":token});
    if (!res.ok) throw new Error(provider.id+" bucket usage check failed (HTTP "+res.status+").");
    const xml = await res.text();
    const sizes = [...xml.matchAll(/<Size>(\d+)<\/Size>/g)];
    for (const item of sizes) total += Number(item[1]);
    const truncated = xmlValue(xml,"IsTruncated") === "true";
    token = truncated ? xmlValue(xml,"NextContinuationToken") : null;
    if (truncated && !token) throw new Error(provider.id+" usage response omitted its continuation token.");
  } while(token);
  return total;
}

export async function listProviders(env, settings) {
  const configured = providerConfigs(env);
  const output = [];
  for (const id of ["tigris","filebase","coritan"]) {
    const p = configured.find(x=>x.id===id);
    if (!p) { output.push({provider:id,configured:false,usage_known:false}); continue; }
    try {
      const used = await bucketUsage(p);
      const limit = Number(settings[id+"_limit_bytes"]);
      const safeLimit = Math.floor(limit * (Number(settings.safety_percent||90)/100));
      output.push({provider:id,configured:true,usage_known:true,used_bytes:used,limit_bytes:limit,safe_limit_bytes:safeLimit,available_bytes:Math.max(0,safeLimit-used),eligible:used<safeLimit});
    } catch (error) {
      output.push({provider:id,configured:true,usage_known:false,error:error.message,eligible:false});
    }
  }
  return output;
}

export async function uploadToPool(env, settings, file, metadata={}) {
  const statuses = await listProviders(env,settings);
  const configs = providerConfigs(env);
  const providerFailures = [];
  for (const status of statuses) {
    if (!status.configured || !status.usage_known || !status.eligible) continue;
    if (file.byteLength > status.available_bytes) continue;
    const p = configs.find(x=>x.id===status.provider);
    const key = "cod/" + new Date().toISOString().slice(0,10) + "/" + crypto.randomUUID();
    const headers = {"content-type":metadata.contentType||"application/octet-stream","cache-control":"private, no-store"};
    let put;
    try {
      put = await s3Request(p,"PUT",key,file,headers);
    } catch (error) {
      providerFailures.push(p.id + ": request error");
      continue;
    }
    if (!put.ok) {
      providerFailures.push(p.id + ": HTTP " + put.status);
      continue;
    }
    return {provider:p.id,bucket_name:p.bucket,object_key:key,size_bytes:file.byteLength,content_type:headers["content-type"],sha256:await sha256(file)};
  }
  const detail = providerFailures.length ? " Provider upload failures: " + providerFailures.join(", ") + "." : "";
  throw new Error("No provider has verified free capacity. Upload blocked; no paid fallback was attempted." + detail);
}

export async function readObject(env, row) {
  const p=providerConfigs(env).find(x=>x.id===row.provider);
  if(!p||p.bucket!==row.bucket_name) throw new Error("Storage provider configuration does not match this object.");
  const response=await s3Request(p,"GET",row.object_key);
  if(!response.ok) throw new Error("Object download failed (HTTP "+response.status+").");
  return response;
}

export async function deleteObject(env, row) {
  const p=providerConfigs(env).find(x=>x.id===row.provider);
  if(!p||p.bucket!==row.bucket_name) throw new Error("Storage provider configuration does not match this object.");
  const response=await s3Request(p,"DELETE",row.object_key);
  if(!response.ok&&response.status!==404) throw new Error("Object deletion failed (HTTP "+response.status+").");
  return true;
}


/**
 * Performs a tiny, isolated Coritan S3 round-trip for Preview validation.
 * Uses a unique temporary object and always attempts cleanup. Never used by
 * production routes and never touches COD user files or storage metadata.
 */
export async function testCoritanConnection(env) {
  const provider = providerConfigs(env).find(item => item.id === "coritan");
  if (!provider) {
    return { configured: false, upload_ok: false, download_ok: false, delete_ok: false };
  }
  const key = "cod-preview-tests/" + new Date().toISOString().slice(0,10) + "/" + crypto.randomUUID() + ".txt";
  const payload = encoder.encode("COD Coritan Preview connectivity test " + crypto.randomUUID());
  const expected = await sha256(payload);
  let uploaded = false;
  let downloaded = false;
  let deleted = false;
  try {
    const put = await s3Request(provider, "PUT", key, payload, {
      "content-type": "text/plain; charset=utf-8",
      "cache-control": "private, no-store"
    });
    if (!put.ok) return { configured: true, upload_ok: false, download_ok: false, delete_ok: false, upload_status: put.status };
    uploaded = true;
    const get = await s3Request(provider, "GET", key);
    if (!get.ok) return { configured: true, upload_ok: uploaded, download_ok: false, delete_ok: false, download_status: get.status };
    const received = new Uint8Array(await get.arrayBuffer());
    downloaded = await sha256(received) === expected;
    const remove = await s3Request(provider, "DELETE", key);
    deleted = remove.ok || remove.status === 404;
    return {
      configured: true,
      upload_ok: uploaded,
      download_ok: downloaded,
      delete_ok: deleted,
      bytes_tested: payload.byteLength,
      cleanup_complete: deleted
    };
  } catch (error) {
    if (uploaded && !deleted) {
      try {
        const remove = await s3Request(provider, "DELETE", key);
        deleted = remove.ok || remove.status === 404;
      } catch {}
    }
    return {
      configured: true,
      upload_ok: uploaded,
      download_ok: downloaded,
      delete_ok: deleted,
      cleanup_complete: deleted,
      error: "Coritan connectivity test failed; credentials and response details are not exposed."
    };
  }
}
