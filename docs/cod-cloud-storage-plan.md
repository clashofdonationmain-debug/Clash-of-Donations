# COD Cloud provider setup (test only)

Configure these as **Cloudflare Pages test-environment secrets/variables**, never in Git or browser code:

- Tigris: `COD_TIGRIS_BUCKET`, `COD_TIGRIS_ACCESS_KEY_ID`, `COD_TIGRIS_SECRET_ACCESS_KEY`; optional `COD_TIGRIS_ENDPOINT` (defaults to `https://t3.storage.dev`) and `COD_TIGRIS_REGION` (defaults to `auto`).
- Filebase: `COD_FILEBASE_BUCKET`, `COD_FILEBASE_ACCESS_KEY_ID`, `COD_FILEBASE_SECRET_ACCESS_KEY`; optional `COD_FILEBASE_ENDPOINT` (defaults to `https://s3.filebase.io`) and `COD_FILEBASE_REGION` (defaults to `auto`).
- Coritan: `COD_CORITAN_ENDPOINT`, `COD_CORITAN_BUCKET`, `COD_CORITAN_ACCESS_KEY_ID`, `COD_CORITAN_SECRET_ACCESS_KEY`, `COD_CORITAN_REGION` (use the exact endpoint and region shown for the bucket in Coritan's dashboard; its endpoint may require port 7337).

Use private, COD-dedicated buckets and keys scoped to those buckets. This implementation uses path-style S3 requests for all three providers. Tigris uses `https://t3.storage.dev` and signing region `auto`; Filebase uses `https://s3.filebase.io` and region `auto`; Coritan requires the exact region endpoint and path-style addressing.

## Admin test endpoint
All routes require the existing COD admin session (Bearer token or HttpOnly admin cookie):
- `GET /api/cod-cloud-storage`: provider configuration and live bucket-usage scan.
- `POST /api/cod-cloud-storage`: multipart form field `file`, initial maximum 10 MiB.
- `GET /api/cod-cloud-storage?id=<metadata-id>`: download a stored object.
- `DELETE /api/cod-cloud-storage?id=<metadata-id>`: delete object then mark metadata deleted.

The pool stays disabled until `cod_storage_pool_settings.enabled` is explicitly enabled in a test database. No public upload endpoint is created.

## Safety behavior
- Before each upload, the router lists every object in each provider's dedicated COD bucket and totals stored bytes. If listing fails, that provider is unavailable for new uploads.
- It uses the smaller of the configured provider allowance and the configured safety percentage (default 90%) and requires enough remaining space for the entire file.
- Routing order is Tigris → Filebase → Coritan. No paid fallback is attempted.
- Metadata is inserted only after successful upload. If metadata insertion fails, the router attempts to delete the uploaded object.
- This is a single-request upload implementation, not multipart/resumable. Test with small files first.

## Important limitations before production
Provider buckets must be dedicated to COD; manual or unrelated objects in them count against quota because usage is measured by listing the whole bucket. Provider billing/request quotas and provider-side storage measurements must still be checked in each dashboard. The 20 GB figure is a configured planning ceiling, not a guaranteed fresh 20 GB of uploads each month.

Expiry cleanup for History-linked objects is not enabled yet. Current Season/Player History is primarily in Supabase database tables, not object files; do not delete those rows through this object-storage route. Implement retention cleanup only after the exact file-bearing records and their retention rules are identified.
