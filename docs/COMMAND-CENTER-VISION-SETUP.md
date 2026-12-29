# CoC AI Command Center — Vision API setup

The recognition endpoint is isolated at `/command-center/recognize`. It is an informational screenshot-analysis API only. It does not control the game, perform attacks, or send troops.

## Cloudflare configuration

Add these as Cloudflare Pages environment variables/secrets for the Command Center deployment:

- `COC_AI_ACCESS_TOKEN` — a long random access token. Keep it private; the browser sends it as a Bearer token.
- `COC_AI_VISION_URL` — HTTPS URL for an OpenAI-compatible Chat Completions endpoint.
- `COC_AI_VISION_KEY` — provider API key (secret).
- `COC_AI_VISION_MODEL` — exact vision-capable model identifier supported by that provider.

Never place provider keys in HTML, JavaScript, GitHub, or Android app source. Do not reuse the production Clash of Donations API secrets.

## Request contract

Send a POST request with `Authorization: Bearer <COC_AI_ACCESS_TOKEN>` and JSON:

```json
{
  "mimeType": "image/png",
  "imageBase64": "<base64 image bytes>"
}
```

Accepted types: PNG, JPEG, WEBP. Maximum image size: 5 MB.

The endpoint returns structured screen type, base elements, troops, heroes, spells, confidence and notes. Results are model estimates and must be checked by a person; unreadable values should remain unknown.

## Provider compatibility

The configured endpoint must accept OpenAI-compatible `/chat/completions` request bodies with image URL content blocks and return `choices[0].message.content` as JSON text. Use the exact provider endpoint URL and model name from its documentation. No provider is selected or billed by this repository.

## Deployment status

This code is committed only to `feature/coc-ai-command-center`. It has not been deployed, merged into the default branch, or connected to a paid vision provider. Configure and test it in an isolated preview before any production deployment.
