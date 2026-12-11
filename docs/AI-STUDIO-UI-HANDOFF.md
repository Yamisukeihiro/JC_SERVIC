# JC Services — Interface / Google AI Studio

Branch design/ai-studio, initially based on production commit 997af56. Synchronize with the final validated V3.1 main before starting design work.

## Scope
Improve existing React/TypeScript/Vite interfaces and responsive ergonomics for JC Store and JC Manager. Keep all existing features, routing, branding, 26 historic offers and 66 historic tariff formulas, four Mobile Money methods, WhatsApp fallback, owner-only access, subscription lifecycle, catalogue management, finance and local PWA. No new business logic, provider, Firebase integration, AI API, paid service or database schema change without explicit approval.

## Safety
Never push to main or deploy production from AI Studio. Never import production credentials, customer data, payment proofs or service-role keys. Preview with synthetic fixtures or a separate disposable test backend. Do not change authentication, RLS, migrations, payment admission or confirmation rules. Keep changes limited to presentation and accessibility. If a business-layer change is necessary, describe it separately and stop before implementing it.

## Acceptance
Run npm ci and npm run check; run existing desktop/mobile browser recipes through CI. Review git diff, compare routes and catalogue counts, verify zero regression of checkout and Manager. Submit a pull request for review. No publication before approval. If AI Studio cannot select the isolated branch, use a separate sandbox repository or ZIP export and integrate via pull request.
