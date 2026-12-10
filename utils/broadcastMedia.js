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
          parameters: [{ type: "text", text: message.slice(0, 1024) }],
        },
      ],
    },
  };
}

module.exports = {
  getMediaTemplateConfig,
  buildNativeMediaPayload,
  buildMediaTemplatePayload,
};
