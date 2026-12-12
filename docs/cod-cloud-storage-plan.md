# COD Cloud Storage Pool — Foundation

## Goal
Provide a forward-only object-storage pool for new COD Web uploads, managed centrally by COD Cloud.

Planned provider order:
1. Tigris — target free allowance: 5 GB
2. Filebase — target free allowance: 5 GB
3. Coritan — target free allowance: 10 GB

The 20 GB figure is a planning target, not a guarantee of monthly upload throughput. Provider quotas, request limits, account terms, and actual usage must be checked before cutover and monitored continuously.

## Data boundary
- Existing Supabase Storage objects remain where they are. No bulk migration is planned.
- Supabase Database remains the system of record for COD relational data and object metadata.
- COD Cloud manages new object uploads after explicit cutover.
- Existing/legacy file reads continue using the current Supabase path.
- This repository currently has no general-purpose website upload endpoint or provider integration. Do not switch traffic until a real upload use case and its read path are implemented and tested.

## Routing rules
- Try Tigris, then Filebase, then Coritan.
- Check provider storage and request headroom before each upload.
- If usage cannot be verified, or all providers are at their safe limit, reject the upload. Never allow automatic paid overage.
- Persist provider, bucket, object key, byte size, content type, checksum, and lifecycle timestamps in `cod_storage_objects`.
- Do not expose provider credentials to browser code or commit them to Git.
- Keep provider credentials in server-side Cloudflare secrets.

## Retention and cleanup
- Object cleanup is separate from COD database history retention.
- Expiry first marks an object as pending deletion. A server-side cleanup task must delete the physical provider object and confirm success before marking the metadata row deleted.
- Failed deletes remain visible for retry and must not be counted as freed capacity.
- Do not infer that deleting a Season History database row deletes a separate object; only delete objects explicitly linked to that history item.
- Existing Supabase files are outside this cleanup path unless separately and explicitly registered as legacy objects.

## Cutover checklist
1. Confirm real upload use cases and object types.
2. Create and verify private buckets in all three providers.
3. Configure server-only credentials in Cloudflare.
4. Implement signed S3-compatible upload/download/delete and provider usage checks.
5. Test upload, download, checksum, expiry, deletion, provider failover, quota-full behavior, and legacy Supabase reads.
6. Enable the pool only after tests pass and an explicit cutover is approved.

The migration creates metadata/configuration tables only. It does not enable the pool, create buckets, contact providers, migrate files, or change production traffic.
