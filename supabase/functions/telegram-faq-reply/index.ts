import "jsr:@supabase/functions-js/edge-runtime.d.ts";

const botToken = Deno.env.get("TELEGRAM_BOT_TOKEN");
const webhookSecret = Deno.env.get("TELEGRAM_WEBHOOK_SECRET");
const ownerChatId = Deno.env.get("TELEGRAM_OWNER_CHAT_ID") ?? Deno.env.get("TELEGRAM_CHAT_ID");

const handledUpdates = new Set<number>();
const lastMessageAt = new Map<number, number>();

function json(body: unknown, status = 200) {
  return Response.json(body, { status, headers: { "Content-Type": "application/json" } });
}

function normalize(value: string) {
  return value
    .normalize("NFC")
    .toLocaleLowerCase("hy-AM")
    .replace(/[!?.,;:()[\]{}«»"'։՝]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function hasAny(text: string, words: string[]) {
  return words.some((word) => text.includes(word));
}

const prices = {
  diesel: "Դիզել Euro՝ 710 դրամ/լիտր։",
  regular: "Բենզին՝ 600 դրամ/լիտր։",
  premium: "Պրեմիում բենզին՝ 620 դրամ/լիտր։",
  lpg: "Ավտոգազ (LPG)՝ 250 դրամ/լիտր։",
};

function answerFor(text: string): { answer: string; forwardToOwner?: boolean } {
  const message = normalize(text);
  const searchText = message
    .replaceAll("բենզագազալցակայան", "")
    .replaceAll("գազալցակայան", "")
    .replaceAll("gas station", "");

  const diesel = hasAny(searchText, ["դիզել", "դիզվառելիք", "սոլյար", "diesel", "дизель"]);
  const premium = hasAny(searchText, ["պրեմիում", "premium", "премиум"]);
  const regular = hasAny(searchText, ["բենզին", "բենզ", "petrol", "gasoline", "бензин"]);
  const lpg = hasAny(searchText, ["ավտոգազ", "lpg", "пропан", "գազ", "газ"]);
  const asksPrice = hasAny(searchText, ["գին", "արժե", "արժեք", "որքան", "price", "cost", "цена", "сколько"]);

  if (diesel || premium || regular || lpg) {
    const selected = [
      diesel ? prices.diesel : "",
      regular ? prices.regular : "",
      premium ? prices.premium : "",
      lpg ? prices.lpg : "",
    ].filter(Boolean);
    return { answer: selected.join("\n") };
  }
  if (asksPrice) {
    return {
      answer: [
        "Մեր վառելիքի գներն են՝",
        prices.diesel,
        prices.regular,
        prices.premium,
        prices.lpg,
      ].join("\n"),
    };
  }

  if (hasAny(message, ["հասց", "address", "адрес", "փողոց"])) {
    return { answer: "", forwardToOwner: true };
  }
  if (hasAny(message, ["որտեղ", "տեղակայ", "location", "where", "где", "եղեգնաձոր"])) {
    return { answer: "Գտնվում ենք Վայոց ձորի մարզի Եղեգնաձոր քաղաքում։" };
  }

  if (hasAny(message, ["ժամ", "աշխատ", "շուրջօրյա", "24/7", "բաց եք", "opening", "hours", "open", "круглосуточно", "работаете"])) {
    return { answer: "Աշխատում ենք շուրջօրյա՝ 24/7։" };
  }

  if (hasAny(message, ["սպասասրահ", "սպասելու", "սուրճ", "զուգարան", "toilet", "restroom", "coffee", "waiting room", "туалет", "кофе"])) {
    return { answer: "Ունենք սպասասրահ, սուրճի սարք և անվճար զուգարան։" };
  }

  if (hasAny(message, ["կանխիկ", "անկանխիկ", "քարտ", "վճար", "cash", "card", "payment", "налич", "безнал", "оплат"])) {
    return { answer: "Ընդունում ենք կանխիկ և անկանխիկ վճարումներ։" };
  }

  return { answer: "", forwardToOwner: true };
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

Deno.serve(async (request: Request) => {
  if (request.method !== "POST") return json({ error: "Method not allowed" }, 405);
  if (!botToken || !webhookSecret || !ownerChatId) {
    console.error("Telegram FAQ function secrets are incomplete.");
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
    if (handledUpdates.has(updateId)) return json({ ok: true });
    handledUpdates.add(updateId);
    if (handledUpdates.size > 1000) {
      const oldest = handledUpdates.values().next().value;
      if (typeof oldest === "number") handledUpdates.delete(oldest);
    }
  }

  if (text === "/start" || text.startsWith("/start ")) {
    await reply(
      chatId,
      "Բարև։ Ես HS OIL-ի ավտոմատ օգնականն եմ և պատասխանում եմ նախապես հաստատված տեղեկություններով։ Եթե հարցդ չկարողանամ հասկանալ, այն կփոխանցեմ կայանի պատասխանատուին։ Խնդրում եմ մի ուղարկիր գաղտնաբառեր, քարտի տվյալներ կամ այլ գաղտնի տեղեկություններ։",
    );
    return json({ ok: true });
  }
  if (text.startsWith("/")) {
    await reply(chatId, "Գրիր կայանի գների, ժամերի, գտնվելու վայրի կամ ծառայությունների մասին հարց։");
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
    const result = answerFor(text);
    if (result.forwardToOwner) {
      await reply(chatId, "Այս հարցի պատասխանը պետք է ճշտեմ։ Հարցդ փոխանցեցի կայանի պատասխանատուին։");
      await telegram("sendMessage", {
        chat_id: ownerChatId,
        text: `Հաճախորդի հարցին ավտոմատ պատասխան չգտնվեց։ Խնդրում եմ պատասխանել։\nՀարց՝ ${text.slice(0, 1200)}`,
      });
    } else {
      await reply(chatId, result.answer);
    }
  } catch (error) {
    console.error("Telegram FAQ reply failed:", error);
  }

  return json({ ok: true });
});
