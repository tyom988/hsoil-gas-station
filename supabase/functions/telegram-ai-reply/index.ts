import "jsr:@supabase/functions-js/edge-runtime.d.ts";

const botToken = Deno.env.get("TELEGRAM_BOT_TOKEN");
const webhookSecret = Deno.env.get("TELEGRAM_WEBHOOK_SECRET");
const openAiKey = Deno.env.get("OPENAI_API_KEY");
const ownerChatId = Deno.env.get("TELEGRAM_OWNER_CHAT_ID");
const model = Deno.env.get("OPENAI_MODEL") ?? "gpt-6-luna";

const facts = `
HS OIL բենզագազալցակայան.
- Գտնվում է Վայոց ձորի մարզի Եղեգնաձոր քաղաքում։
- Աշխատում է շուրջօրյա՝ 24/7։
- Դիզել Euro՝ 710 դրամ/լիտր։
- Բենզին՝ 600 դրամ/լիտր։
- Պրեմիում բենզին՝ 620 դրամ/լիտր։
- Ավտոգազ (LPG)՝ 250 դրամ/լիտր։
- Կան սպասասրահ, սուրճի սարք և անվճար զուգարան։
- Ընդունվում են կանխիկ և անկանխիկ վճարումներ։
`;

const systemInstructions = `Դու HS OIL բենզագազալցակայանի Telegram-ի կարճ ու քաղաքավարի հայերեն օգնականն ես։
Պատասխանիր միայն հետևյալ հաստատված տեղեկություններով, առանց գուշակելու կամ նոր փաստեր հորինելու։
Հաստատված տեղեկություններն են՝
${facts}
Եթե հարցը այս տեղեկություններով պատասխանել հնարավոր չէ, գրիր ճիշտ այս միտքը՝ «Այս հարցին վստահ պատասխան չունեմ։ Հարցը փոխանցեցի կայանի պատասխանատուին, նա կպատասխանի հնարավորության դեպքում»։
Մի խնդրիր հաճախորդից գաղտնաբառ, քարտի տվյալ, կոդ կամ այլ գաղտնի տեղեկություն։ Մի կատարիր վճարում, պատվեր կամ որևէ գործողություն հաճախորդի փոխարեն։ Պատասխանը պահիր կարճ։`;

const corsHeaders = { "Content-Type": "application/json" };
const handledInThisInstance = new Set<number>();
const lastMessageAt = new Map<number, number>();

function json(body: unknown, status = 200) {
  return Response.json(body, { status, headers: corsHeaders });
}

async function telegram(method: string, body: Record<string, unknown>) {
  const response = await fetch(`https://api.telegram.org/bot${botToken}/${method}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  if (!response.ok) {
    console.error(`Telegram ${method} failed:`, response.status);
    throw new Error("Telegram request failed");
  }
  return response.json();
}

async function reply(chatId: number, text: string) {
  await telegram("sendMessage", { chat_id: chatId, text: text.slice(0, 3900) });
}

async function answerWithAi(question: string): Promise<string> {
  const response = await fetch("https://api.openai.com/v1/responses", {
    method: "POST",
    headers: {
      "Authorization": `Bearer ${openAiKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      model,
      instructions: systemInstructions,
      input: question,
      max_output_tokens: 180,
      store: false,
    }),
  });
  if (!response.ok) {
    console.error("OpenAI response failed:", response.status);
    throw new Error("AI request failed");
  }
  const data = await response.json();
  if (typeof data.output_text === "string" && data.output_text.trim()) {
    return data.output_text.trim();
  }
  const text = (data.output ?? [])
    .flatMap((item: { content?: Array<{ type?: string; text?: string }> }) => item.content ?? [])
    .filter((item: { type?: string }) => item.type === "output_text")
    .map((item: { text?: string }) => item.text ?? "")
    .join("\n")
    .trim();
  if (!text) throw new Error("AI returned no answer");
  return text;
}

Deno.serve(async (request: Request) => {
  if (request.method !== "POST") return json({ error: "Method not allowed" }, 405);
  if (!botToken || !webhookSecret || !openAiKey || !ownerChatId) {
    console.error("Telegram AI function secrets are incomplete.");
    return json({ error: "Function is not configured" }, 503);
  }
  if (request.headers.get("x-telegram-bot-api-secret-token") !== webhookSecret) {
    return json({ error: "Unauthorized" }, 401);
  }

  let update: {
    update_id?: number;
    message?: {
      chat?: { id?: number; type?: string };
      text?: string;
      from?: { is_bot?: boolean };
    };
  };
  try {
    update = await request.json();
  } catch {
    return json({ error: "Invalid update" }, 400);
  }

  const message = update.message;
  const chatId = message?.chat?.id;
  const text = message?.text?.trim();
  if (!chatId || message?.chat?.type !== "private" || !text || message.from?.is_bot) {
    return json({ ok: true });
  }

  const updateId = update.update_id;
  if (typeof updateId === "number") {
    if (handledInThisInstance.has(updateId)) return json({ ok: true });
    handledInThisInstance.add(updateId);
    if (handledInThisInstance.size > 500) handledInThisInstance.clear();
  }

  if (text === "/start" || text.startsWith("/start ")) {
    await reply(
      chatId,
      "Բարև։ Ես HS OIL-ի ավտոմատ օգնականն եմ։ Կարող եմ պատասխանել վառելիքի գների, հասցեի, աշխատանքային ժամերի և ծառայությունների մասին։ Հարցերդ մշակվում են AI ծառայության միջոցով։ Խնդրում եմ մի ուղարկիր գաղտնաբառեր, քարտի տվյալներ կամ անձնական գաղտնի տեղեկություններ։",
    );
    return json({ ok: true });
  }
  if (text.startsWith("/")) {
    await reply(chatId, "Օգտագործիր սովորական հաղորդագրություն՝ կայանի մասին հարցնելու համար։");
    return json({ ok: true });
  }
  if (text.length > 1200) {
    await reply(chatId, "Հաղորդագրությունը շատ երկար է։ Խնդրում եմ հարցդ կարճ գրել։");
    return json({ ok: true });
  }

  const now = Date.now();
  const previous = lastMessageAt.get(chatId) ?? 0;
  if (now - previous < 3000) return json({ ok: true });
  lastMessageAt.set(chatId, now);
  if (lastMessageAt.size > 1000) lastMessageAt.clear();

  try {
    const answer = await answerWithAi(text);
    await reply(chatId, answer);
    if (answer.includes("փոխանցեցի կայանի պատասխանատուին")) {
      await telegram("sendMessage", {
        chat_id: ownerChatId,
        text: `Հաճախորդի հարցը պատասխան չի ստացել և փոխանցվել է պատասխանատուին։\nՀարց՝ ${text.slice(0, 1200)}`,
      });
    }
  } catch (error) {
    console.error("Reply flow failed:", error);
    try {
      await reply(chatId, "Այս պահին չեմ կարող պատասխանել։ Հարցդ փոխանցեցի կայանի պատասխանատուին։");
      await telegram("sendMessage", {
        chat_id: ownerChatId,
        text: `AI պատասխանը չստացվեց։ Խնդրում եմ պատասխանել հաճախորդին։\nՀարց՝ ${text.slice(0, 1200)}`,
      });
    } catch (notifyError) {
      console.error("Fallback notification failed:", notifyError);
    }
  }
  return json({ ok: true });
});
