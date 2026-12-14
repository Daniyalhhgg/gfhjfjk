const MEDIA_TEMPLATE_ENV = {
  image: {
    name: "WHATSAPP_BROADCAST_IMAGE_TEMPLATE_NAME",
    language: "WHATSAPP_BROADCAST_IMAGE_TEMPLATE_LANGUAGE",
  },
  video: {
    name: "WHATSAPP_BROADCAST_VIDEO_TEMPLATE_NAME",
    language: "WHATSAPP_BROADCAST_VIDEO_TEMPLATE_LANGUAGE",
  },
};

// Meta rejects a template field that holds a line break, a tab or more than 4 spaces in a row (error 132018).
// Lines are kept apart with " | " so a multi-line broadcast still reads in order.
function templateParamText(value, max = 1024) {
  return String(value || "")
    .split(/[\r\n]+/)
    .map((line) => line.replace(/[\t ]+/g, " ").trim())
    .filter(Boolean)
    .join(" | ")
    .slice(0, max);
}

function getMediaTemplateConfig(type, env = process.env) {
  const keys = MEDIA_TEMPLATE_ENV[type];
  if (!keys) return null;
  const name = String(env[keys.name] || "").trim();
  if (!name) return null;
  return {
    name,
    language: String(env[keys.language] || "en").trim(),
  };
}

function buildNativeMediaPayload(to, media, caption = "") {
  const payload = {
    messaging_product: "whatsapp",
    to,
    type: media.type,
    [media.type]: {
      link: media.url,
      ...(caption && media.type !== "audio" ? { caption } : {}),
    },
  };
  return payload;
}

function buildMediaTemplatePayload(to, message, media, template) {
  return {
    messaging_product: "whatsapp",
    to,
    type: "template",
    template: {
      name: template.name,
      language: { code: template.language },
      components: [
        {
          type: "header",
          parameters: [{
            type: media.type,
            [media.type]: { link: media.url },
          }],
        },
        {
          type: "body",
          parameters: [{ type: "text", text: templateParamText(message) }],
        },
      ],
    },
  };
}

module.exports = {
  templateParamText,
  getMediaTemplateConfig,
  buildNativeMediaPayload,
  buildMediaTemplatePayload,
};
