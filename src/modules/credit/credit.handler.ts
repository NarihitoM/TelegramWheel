import { access, readFile } from "node:fs/promises";
import { join } from "node:path";
import { Composer, InlineKeyboard, InputFile, type Context } from "grammy";
import { env } from "../../shared/config/env.js";
import { prisma } from "../../shared/lib/prisma.js";

const STAR_AMOUNTS = [50, 100, 250, 500] as const;
const KBZPAY_QR_FILES = ["kbzpay-qr.png", "kbzpay-qr.jpg", "kbzpay-qr.jpeg", "kbzpay-qr.webp"] as const;

const CREDIT_MESSAGE = [
  "Spin Wheel Bot made by Narihito",
  "Telegram: @not_narihito",
  "",
  "Enjoying the bot? Send /donate to support it.",
].join("\n");

async function findLocalKbzQrFile(): Promise<string | null> {
  for (const fileName of KBZPAY_QR_FILES) {
    try {
      await access(join(process.cwd(), "assets", fileName));
      return fileName;
    } catch {
      continue;
    }
  }
  return null;
}

function qrCacheKey(fileName: string): string {
  return `asset_${fileName}_file_id`;
}

async function sendKbzQrPhoto(ctx: Context, fileName: string, caption: string): Promise<void> {
  const key = qrCacheKey(fileName);
  const cached = await prisma.setting.findUnique({ where: { key } }).catch(() => null);
  if (cached?.value) {
    const sent = await ctx.replyWithPhoto(cached.value, { caption }).catch(() => null);
    if (sent) {
      return;
    }
  }

  const data = await readFile(join(process.cwd(), "assets", fileName));
  const sent = await ctx.replyWithPhoto(new InputFile(data, fileName), { caption });
  const fileId = sent.photo.at(-1)?.file_id;
  if (fileId) {
    await prisma.setting
      .upsert({ where: { key }, create: { key, value: fileId }, update: { value: fileId } })
      .catch(() => undefined);
  }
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
  const hasKbzPay = Boolean(env.donateKbzPay || env.donateKbzPayQr || (await findLocalKbzQrFile()));
  await ctx.reply(donateMessage(hasKbzPay), { reply_markup: donateKeyboard(hasKbzPay) });
});

creditHandler.callbackQuery(/^d:s:(\d+)$/, async (ctx) => {
  const amount = Number(ctx.match[1]);
  if (!STAR_AMOUNTS.includes(amount as (typeof STAR_AMOUNTS)[number])) {
    await ctx.answerCallbackQuery({ text: "Invalid amount.", show_alert: true });
    return;
  }

  try {
    await ctx.api.sendInvoice(
      ctx.from.id,
      "Support Spin Wheel Bot",
      "Thank you for supporting Spin Wheel Bot!",
      `donate_stars_${amount}`,
      "XTR",
      [{ label: `${amount} Telegram Stars`, amount }],
      { provider_token: "" },
    );
    const inPrivate = ctx.chat?.type === "private";
    await ctx.answerCallbackQuery(inPrivate ? undefined : { text: "Invoice sent to your private chat." });
  } catch {
    await ctx.answerCallbackQuery({
      text: "Start a private chat with the bot first, then try again.",
      show_alert: true,
    });
  }
});

creditHandler.callbackQuery("d:kpay", async (ctx) => {
  const localFile = env.donateKbzPayQr ? null : await findLocalKbzQrFile();
  if (!env.donateKbzPayQr && !localFile && !env.donateKbzPay) {
    await ctx.answerCallbackQuery({ text: "KBZPay is not set up yet.", show_alert: true });
    return;
  }
  await ctx.answerCallbackQuery();
  const caption = kbzPayCaption();
  if (env.donateKbzPayQr) {
    await ctx.replyWithPhoto(env.donateKbzPayQr, { caption });
  } else if (localFile) {
    await sendKbzQrPhoto(ctx, localFile, caption);
  } else {
    await ctx.reply(caption);
  }
});

creditHandler.on("pre_checkout_query", async (ctx) => {
  const query = ctx.preCheckoutQuery;
  const valid = query.currency === "XTR" && query.invoice_payload.startsWith("donate_stars_");
  if (valid) {
    await ctx.answerPreCheckoutQuery(true);
  } else {
    await ctx.answerPreCheckoutQuery(false, "Invalid donation invoice.");
  }
});

creditHandler.on("message:successful_payment", async (ctx) => {
  const payment = ctx.message.successful_payment;
  if (payment.currency === "XTR") {
    await ctx.reply(`Thank you for supporting Spin Wheel Bot with ${payment.total_amount} Telegram Stars!`);
  }
});
