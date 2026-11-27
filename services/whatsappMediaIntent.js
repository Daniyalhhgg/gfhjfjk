const PAYMENT_PROOF_REQUEST_WINDOW_MS = 7 * 24 * 60 * 60 * 1000;

const isRecentPaymentProofRequest = (message, createdAt, now = Date.now()) => {
  const timestamp = new Date(createdAt).getTime();
  if (!message || !Number.isFinite(timestamp) || timestamp > now) return false;
  if (now - timestamp > PAYMENT_PROOF_REQUEST_WINDOW_MS) return false;

  const requestAction = /(?:send|share|upload|attach|resend|bhej|بھیج)/i;
  const proofTerm = /(?:payment|advance|screenshot|screen\s*shot|receipt|proof|slip|ادائیگی|ایڈوانس|رسید|اسکرین\s*شاٹ)/i;
  const text = String(message);
  const explicitRequest = (
    (requestAction.test(text) && proofTerm.test(text))
    && /(?:send|share|upload|attach|resend|bhej|بھیج).{0,120}(?:payment|advance|screenshot|screen\s*shot|receipt|proof|slip|ادائیگی|ایڈوانس|رسید|اسکرین\s*شاٹ)|(?:payment|advance|screenshot|screen\s*shot|receipt|proof|slip|ادائیگی|ایڈوانس|رسید|اسکرین\s*شاٹ).{0,120}(?:send|share|upload|attach|resend|bhej|بھیج)/is.test(text)
  );
  const awaitingProofToConfirmBooking = proofTerm.test(text)
    && (
      /(?:payment|advance|screenshot|screen\s*shot|receipt|proof|slip).{0,100}(?:milne|milnay|receive|received|verify|verification)/i.test(text)
      || /(?:ادائیگی|ایڈوانس|اسکرین\s*شاٹ|ثبوت|رسید).{0,100}(?:موصول|تصدیق)/u.test(text)
    )
    && (
      /(?:booking|reservation).{0,80}(?:will be confirmed|confirmed only after|confirm hogi|confirm hone ke baad)/i.test(text)
      || /بکنگ.{0,80}کنفرم.{0,40}(?:ہوگی|ہو جائے گی|ہوئے گی)/u.test(text)
    );
  return explicitRequest || awaitingProofToConfirmBooking;
};

const mediaUnreadableReply = (language, mediaType, humanSupportAvailable = false) => {
  const isImage = mediaType === "image";
  if (language === "ur") {
    const item = isImage ? "تصویر دیکھ یا پڑھ" : "فائل کھول یا پڑھ";
    return humanSupportAvailable
      ? `سر، معذرت، میں یہاں ${item} نہیں سکتا۔ اگر آپ چاہیں تو میں آپ کو کسٹمر سروس سے ملا سکتا ہوں؛ وہ آپ کی مدد کر سکتے ہیں۔`
      : `سر، معذرت، میں یہاں ${item} نہیں سکتا۔ کسٹمر سروس اس وقت دستیاب نہیں ہے۔ تصویر میں موجود متن یا اپنا سوال یہاں لکھ دیں، میں مدد کی کوشش کروں گا۔`;
  }
  if (language === "roman") {
    const item = isImage ? "tasveer dekh ya parh" : "file khol ya parh";
    return humanSupportAvailable
      ? `Sir, maazrat, main yahan ${item} nahi sakta. Agar aap chahein to main aapko customer service se connect kar sakta hoon; woh aapki madad kar sakte hain.`
      : `Sir, maazrat, main yahan ${item} nahi sakta. Customer service is waqt available nahi hai. Tasveer ka text ya apna sawal yahan likh dein, main madad ki koshish karunga.`;
  }
  const item = isImage ? "view or read this picture" : "open or read this file";
  return humanSupportAvailable
    ? `Sorry, I can't ${item} here. If you'd like, I can connect you with customer service; they can help you.`
    : `Sorry, I can't ${item} here. Customer service isn't available right now. Please type the text or your question, and I'll try to help.`;
};

module.exports = { isRecentPaymentProofRequest, mediaUnreadableReply };
