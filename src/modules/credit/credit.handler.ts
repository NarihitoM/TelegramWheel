import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { Composer, InlineKeyboard, InputFile, type Context } from "grammy";
import { env } from "../../shared/config/env.js";

const STAR_AMOUNTS = [50, 100, 250, 500] as const;
const KBZPAY_QR_FILES = ["kbzpay-qr.png", "kbzpay-qr.jpg", "kbzpay-qr.jpeg", "kbzpay-qr.webp"] as const;

const CREDIT_MESSAGE = [
  "Spin Wheel Bot made by Narihito",
  "Telegram: @not_narihito",
  "",
  "Enjoying the bot? Send /donate to support it.",
].join("\n");

async function loadLocalKbzQr(): Promise<InputFile | null> {
  for (const fileName of KBZPAY_QR_FILES) {
    try {
      const data = await readFile(join(process.cwd(), "assets", fileName));
      return new InputFile(data, fileName);
    } catch {
      continue;
    }
  }
  return null;
}

async function getKbzQrSource(): Promise<string | InputFile | null> {
  if (env.donateKbzPayQr) {
    return env.donateKbzPayQr;
  }
  return loadLocalKbzQr();
}

function kbzPayCaption(): string {
  return [
    "Support Spin Wheel Bot (KBZPay)",
    "Every donation helps keep the bot running. Thank you!",
    "",
    ...(env.donateKbzPay ? [`KPay: ${env.donateKbzPay}`] : []),
    ...(env.donateName ? [`Name: ${env.donateName}`] : []),
  ].join("\n");
}

function donateMessage(hasKbzPay: boolean): string {
  return [
    "Support Spin Wheel Bot",
    "Every donation helps keep the bot running. Thank you!",
    "",
    hasKbzPay
      ? "Choose Telegram Stars below (worldwide) or KBZPay (Myanmar):"
      : "Choose an amount in Telegram Stars below:",
  ].join("\n");
}

function donateKeyboard(hasKbzPay: boolean): InlineKeyboard {
  const keyboard = new InlineKeyboard();
  for (const amount of STAR_AMOUNTS) {
    keyboard.text(`${amount} Stars`, `d:s:${amount}`);
  }
  if (hasKbzPay) {
    keyboard.row().text("KBZPay (Myanmar)", "d:kpay");
  }
  return keyboard;
}

export const creditHandler = new Composer<Context>();

creditHandler.command("credit", (ctx) => ctx.reply(CREDIT_MESSAGE, { link_preview_options: { is_disabled: true } }));

creditHandler.command(["donate", "support"], async (ctx) => {
  const hasKbzPay = Boolean(env.donateKbzPay || (await getKbzQrSource()));
  await ctx.reply(donateMessage(hasKbzPay), { reply_markup: donateKeyboard(hasKbzPay) });
});

creditHandler.callbackQuery(/^d:s:(\d+)$/, async (ctx) => {
  const amount = Number(ctx.match[1]);
  if (!STAR_AMOUNTS.includes(amount as (typeof STAR_AMOUNTS)[number])) {
    await ctx.answerCallbackQuery({ text: "Invalid amount.", show_alert: true });
    return;
  }
  const chatId = ctx.chat?.id;
  if (chatId === undefined) {
    await ctx.answerCallbackQuery();
    return;
  }
  await ctx.answerCallbackQuery();
  await ctx.api.sendInvoice(
    chatId,
    "Support Spin Wheel Bot",
    "Thank you for supporting Spin Wheel Bot!",
    `donate_stars_${amount}`,
    "XTR",
    [{ label: `${amount} Telegram Stars`, amount }],
  );
});

creditHandler.callbackQuery("d:kpay", async (ctx) => {
  const qr = await getKbzQrSource();
  if (!qr && !env.donateKbzPay) {
    await ctx.answerCallbackQuery({ text: "KBZPay is not set up yet.", show_alert: true });
    return;
  }
  await ctx.answerCallbackQuery();
  const caption = kbzPayCaption();
  if (qr) {
    await ctx.replyWithPhoto(qr, { caption });
  } else {
    await ctx.reply(caption);
  }
});

creditHandler.on("pre_checkout_query", async (ctx) => {
  await ctx.answerPreCheckoutQuery(true);
});

creditHandler.on("message:successful_payment", async (ctx) => {
  const payment = ctx.message.successful_payment;
  if (payment.currency === "XTR") {
    await ctx.reply(`Thank you for supporting Spin Wheel Bot with ${payment.total_amount} Telegram Stars!`);
  }
});
