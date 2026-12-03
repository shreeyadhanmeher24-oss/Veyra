# Incident investigation providers

Incident investigations are explicitly requested through the API for an incident. They do not run as worker or BullMQ jobs. The API loads bounded, workspace-scoped persisted evidence, builds a deterministic assessment, calls the selected provider, validates its structured response and evidence references, and stores/reuses the result through the existing analysis cache.

AI analysis is advisory. It does not acknowledge or resolve incidents and does not execute remediation.

## Provider selection and configuration

The API supports an OpenAI Responses-compatible provider and Gemini. `AI_PROVIDER` selects the provider and defaults to OpenAI when omitted. Provider credentials remain in the API's server-side environment; they must never be placed in frontend variables.

For OpenAI-compatible requests, configure `AI_API_KEY` and `AI_MODEL`. `AI_BASE_URL` is optional; the default endpoint is used when it is not supplied. A custom base URL must use HTTPS, except local HTTP during development.

For Gemini, configure `GEMINI_API_KEY`; `GEMINI_MODEL` is optional and the source defines its default. Restart the API after changing provider configuration because provider selection occurs at startup.

The API `.env.example` currently contains provider-related entries but omits the API's required database setting names. The root README lists the complete runtime and migration variable names.

## Request and output controls

- Provider requests have a 20-second timeout and a bounded JSON output size/token budget.
- OpenAI-compatible requests use the Responses endpoint, strict JSON-schema output, and disable provider response storage in the request.
- Gemini requests request JSON-schema output and configure a single provider attempt.
- Provider output is parsed against strict schemas. Hypotheses and recommendations must cite supplied evidence IDs; malformed, unsupported, or ungrounded results are rejected before persistence.
- Provider errors are normalized to safe API errors. The API does not use provider error bodies as user-facing diagnostic text.

## Grounding and data limits

The investigation service selects a bounded set of persisted monitor checks, incident events, and similar incident context for the authorized workspace. It includes deterministic assessment and evidence-coverage information. When a monitoring-path failure does not identify its source, the assessment and provider instructions preserve uncertainty across the target, DNS, network path, worker, and other dependencies. The guidance separates persisted evidence from telemetry that is not collected and does not invent worker health or queue findings.

Provider terms, retention, privacy controls, model availability, and pricing can change. Review the current provider terms and the organization's data-handling requirements before sending sensitive incident evidence to an external provider. Automated tests use provider doubles; they do not verify live account configuration or provider policy.
