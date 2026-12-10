const { AsyncLocalStorage } = require("node:async_hooks");
const crypto = require("node:crypto");

// Who is acting right now, kept for the length of one request so the activity log can name the actor
// without every controller passing it along. Outside a request (seeds, scripts) the actor is "system".
const storage = new AsyncLocalStorage();

const SYSTEM_ACTOR = Object.freeze({ type: "system", id: "", name: "System" });

const newRefId = () => crypto.randomBytes(5).toString("hex");

const runWithContext = (fn, store = {}) => storage.run({ actor: SYSTEM_ACTOR, refId: newRefId(), ...store }, fn);

const currentContext = () => storage.getStore() || { actor: SYSTEM_ACTOR, refId: "" };

// Called by the sign-in middleware once the caller is known.
const setActor = (actor) => {
  const store = storage.getStore();
  if (store) store.actor = { type: actor.type, id: String(actor.id || ""), name: String(actor.name || "") };
};

module.exports = { runWithContext, currentContext, setActor, SYSTEM_ACTOR };
