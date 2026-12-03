# Telegram FAQ reply

This Supabase Edge Function answers common HS OIL questions with preset replies. It does not call OpenAI and does not need an OpenAI API key or credits.

It can answer about fuel prices, opening hours, the city, facilities, and payment methods. Questions it does not recognize are forwarded to the station contact.

## Supabase secrets

Set these as Edge Function secrets; never put their values in GitHub:

- `TELEGRAM_BOT_TOKEN`
- `TELEGRAM_WEBHOOK_SECRET`
- `TELEGRAM_OWNER_CHAT_ID` or the existing `TELEGRAM_CHAT_ID`

Deploy the function as `telegram-faq-reply`, then configure the Telegram bot webhook to use that function URL and the same webhook secret. Keep the webhook secret private.

Fuel prices and business facts are written in `index.ts`; update them there whenever they change.
