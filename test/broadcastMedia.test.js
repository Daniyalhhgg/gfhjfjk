const test = require("node:test");
const assert = require("node:assert/strict");
const {
  getMediaTemplateConfig,
  buildNativeMediaPayload,
  buildMediaTemplatePayload,
} = require("../utils/broadcastMedia");

test("loads the matching approved image and video template settings", () => {
  const env = {
    WHATSAPP_BROADCAST_IMAGE_TEMPLATE_NAME: "hotel_offer_image",
    WHATSAPP_BROADCAST_IMAGE_TEMPLATE_LANGUAGE: "en_US",
    WHATSAPP_BROADCAST_VIDEO_TEMPLATE_NAME: "hotel_offer_video",
  };

  assert.deepEqual(getMediaTemplateConfig("image", env), { name: "hotel_offer_image", language: "en_US" });
  assert.deepEqual(getMediaTemplateConfig("video", env), { name: "hotel_offer_video", language: "en" });
  assert.equal(getMediaTemplateConfig("audio", env), null);
});

test("builds native WhatsApp payloads for image, video and audio", () => {
  assert.deepEqual(
    buildNativeMediaPayload("923001234567", { type: "image", url: "https://cdn.example/offer.jpg" }, "Offer text"),
    {
      messaging_product: "whatsapp",
      to: "923001234567",
      type: "image",
      image: { link: "https://cdn.example/offer.jpg", caption: "Offer text" },
    },
  );
  assert.deepEqual(
    buildNativeMediaPayload("923001234567", { type: "video", url: "https://cdn.example/offer.mp4" }),
    {
      messaging_product: "whatsapp",
      to: "923001234567",
      type: "video",
      video: { link: "https://cdn.example/offer.mp4" },
    },
  );
  assert.deepEqual(
    buildNativeMediaPayload("923001234567", { type: "audio", url: "https://cdn.example/offer.mp3" }, "Ignored caption"),
    {
      messaging_product: "whatsapp",
      to: "923001234567",
      type: "audio",
      audio: { link: "https://cdn.example/offer.mp3" },
    },
  );
});

test("builds media-header template payloads with the campaign text parameter", () => {
  assert.deepEqual(
    buildMediaTemplatePayload(
      "923001234567",
      "Weekend offer",
      { type: "video", url: "https://cdn.example/offer.mp4" },
      { name: "hotel_offer_video", language: "en_US" },
    ),
    {
      messaging_product: "whatsapp",
      to: "923001234567",
      type: "template",
      template: {
        name: "hotel_offer_video",
        language: { code: "en_US" },
        components: [
          { type: "header", parameters: [{ type: "video", video: { link: "https://cdn.example/offer.mp4" } }] },
          { type: "body", parameters: [{ type: "text", text: "Weekend offer" }] },
        ],
      },
    },
  );
});
