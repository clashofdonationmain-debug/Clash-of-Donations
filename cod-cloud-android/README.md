# COD Cloud Android

Native Kotlin + Jetpack Compose control app for the existing private COD infrastructure.

## Connected services
- Existing COD Pages Functions admin login: `/api/admin-auth`
- Authenticated COD infrastructure overview: `/api/cloud-status`
- Private R2 file manager: `/api/cloud-storage`
- Existing Supabase tables remain the source of truth for COD data.

## Build
Open `cod-cloud-android/` in Android Studio, use JDK 17 and Android SDK 35, sync Gradle, then Build > Build APK(s).

## Cloudflare Pages configuration
The two new Pages Functions are:
- `/api/cloud-status`
- `/api/cloud-storage`

For private object storage, create an R2 bucket in the Cloudflare dashboard and add a Pages R2 binding:
- Variable name: `COD_CLOUD_STORAGE`
- Bucket: the private bucket created for COD Cloud

Do not make the bucket public. The API requires the existing COD admin session and only allows objects under the `cod-uploads/` prefix.

The current branch does not deploy itself to production. Review and merge `cod-cloud-foundation` first, then configure the R2 binding in Pages settings and deploy.

## Security and capacity
- The app logs in through the existing COD admin auth endpoint; it does not contain the Supabase service-role key.
- The signed admin token is stored with AndroidX EncryptedSharedPreferences.
- Keep the R2 bucket private and protect the Pages project with HTTPS.
- The file manager has no app-imposed total storage quota. Actual storage is limited by the R2 account's plan, usage policy and physical/provider capacity.
- Object listing reports per-page usage, not total bucket usage when pagination is present.
- Never treat a single cloud account as an unlimited physical storage device. Monitor provider usage and keep separate backups.
