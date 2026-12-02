const test = require("node:test");
const assert = require("node:assert/strict");
const cloudinary = require("cloudinary").v2;
const { uploadMenuMedia } = require("../controllers/menuUploadController");

test("audio menu uploads use Cloudinary video resources and request MP3 format", async () => {
  const originalConfig = cloudinary.config;
  const originalUploadStream = cloudinary.uploader.upload_stream;
  const previousEnv = {
    cloudName: process.env.CLOUDINARY_CLOUD_NAME,
    apiKey: process.env.CLOUDINARY_API_KEY,
    apiSecret: process.env.CLOUDINARY_API_SECRET,
  };
  let uploadOptions;
  let uploadedBuffer;
  let responseBody;

  process.env.CLOUDINARY_CLOUD_NAME = "test-cloud";
  process.env.CLOUDINARY_API_KEY = "test-key";
  process.env.CLOUDINARY_API_SECRET = "test-secret";
  cloudinary.config = () => ({});
  cloudinary.uploader.upload_stream = (options, callback) => {
    uploadOptions = options;
    return {
      end(buffer) {
        uploadedBuffer = buffer;
        callback(null, {
          secure_url: "https://res.cloudinary.com/test-cloud/video/upload/menu-voice.mp3",
          format: "mp3",
        });
      },
    };
  };

  try {
    const buffer = Buffer.from("audio data");
    const response = {
      statusCode: 200,
      status(code) {
        this.statusCode = code;
        return this;
      },
      json(body) {
        responseBody = body;
        return this;
      },
    };

    await uploadMenuMedia({
      file: { mimetype: "audio/ogg", originalname: "menu-voice.ogg", buffer },
    }, response);

    assert.equal(uploadOptions.resource_type, "video");
    assert.equal(uploadOptions.format, "mp3");
    assert.equal(uploadOptions.folder, "hotel-crm/menus");
    assert.equal(uploadedBuffer, buffer);
    assert.deepEqual(responseBody, {
      success: true,
      url: "https://res.cloudinary.com/test-cloud/video/upload/menu-voice.mp3",
      resourceType: "video",
      format: "mp3",
    });
  } finally {
    cloudinary.config = originalConfig;
    cloudinary.uploader.upload_stream = originalUploadStream;
    if (previousEnv.cloudName === undefined) delete process.env.CLOUDINARY_CLOUD_NAME;
    else process.env.CLOUDINARY_CLOUD_NAME = previousEnv.cloudName;
    if (previousEnv.apiKey === undefined) delete process.env.CLOUDINARY_API_KEY;
    else process.env.CLOUDINARY_API_KEY = previousEnv.apiKey;
    if (previousEnv.apiSecret === undefined) delete process.env.CLOUDINARY_API_SECRET;
    else process.env.CLOUDINARY_API_SECRET = previousEnv.apiSecret;
  }
});
