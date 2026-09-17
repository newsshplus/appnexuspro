# Plan: Fix Login and Update AI Models

> **Status:** Preparando implementação

The user reported issues with logging in and requested an update to the AI model list in the Admin panel to include new Groq/OpenRouter models. They also requested that the "Atualizar LLM" button correctly fetch and update these models.

## User Review Required

> [!IMPORTANT]
> - **Login:** I will optimize the authentication hook to prevent session race conditions.
> - **AI Models:** I am adding the specific models you listed (GPT OSS, Whisper, Compound, Qwen, etc.) to the system's registry.
> - **Sync Process:** I will update the synchronization logic to ensure it pulls active models from the selected providers.

## Proposed Changes

### Authentication
#### [src/hooks/useAuth.tsx]
- Reduce the failsafe timeout from 8s to 4s for a snappier recovery if Supabase takes too long to respond.
- Add an explicit check for valid sessions during initial mount to bypass the listener wait if the session is already present in memory.

### AI Model Registry
#### [supabase/functions/sync-ai-models/index.ts]
- Update the sync logic to properly categorize the new models requested (Compound, GPT OSS, etc.).
- Ensure it handles models with the `openai/` prefix as well as `groq/`.

### Admin UI
#### [src/pages/AdminPage.tsx]
- Update the `AI_MODELS` static list to match the new models provided by the user (GPT OSS 120B/20B, Compound, Qwen 3.6, etc.).
- Ensure the "Atualizar LLM" button provides clear feedback when models are being fetched from the registry.

## Technical Details
- The `ai_model_registry` table in the database stores the discovered models.
- The `executeLLMTask` in edge functions (like `analyze-credit-score`) uses this registry to route requests.
- I will ensure the `openai/` models are correctly identified even if the provider is listed as Groq in the UI.
