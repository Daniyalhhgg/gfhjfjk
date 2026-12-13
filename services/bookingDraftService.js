// Collects a booking one fact at a time and prices it on the server (step P4.11).
// The AI only passes on what the customer said; this service validates it, decides the next question (a template key)
// and produces the quote. A price is produced only when every fact is known, and it never changes after "confirm".
const { bandsOf, buildQuote, findBand } = require("./childPricing");
const { containsWord } = require("./keywordService");

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

// ---- reading numbers ----------------------------------------------------------------------------------------------
// Digits written in Arabic-Indic or Persian forms become 0-9 (they sit in two runs of ten code points).
const DIGIT_RUNS = [0x660, 0x6f0];
const toAsciiDigits = (text) => Array.from(String(text || ""), (char) => {
  const code = char.codePointAt(0);
  const run = DIGIT_RUNS.find((start) => code >= start && code < start + 10);
  return run === undefined ? char : String(code - run);
}).join("");

// entries come from the number_words word list, written "word=number".
const parseEntries = (words) => words
  .map((item) => String(item).split("="))
  .filter(([word, value]) => word && /^\d+$/.test(String(value).trim()))
  .map(([word, value]) => ({ word: word.trim().toLowerCase(), value: Number(value) }))
  .sort((a, b) => b.word.length - a.word.length);

// status: "ok" (one number), "none" (no number found) or "ambiguous" (two different numbers, e.g. "7 log, 2 bachay").
const parseCount = (text, entries) => {
  let rest = toAsciiDigits(text).toLowerCase();
  const values = [];
  for (const { word, value } of entries) {
    if (containsWord(rest, word)) {
      values.push(value);
      rest = rest.split(word).join(" ");
    }
  }
  for (const match of rest.match(/\d+/g) || []) values.push(Number(match));
  const distinct = [...new Set(values)];
  if (!distinct.length) return { status: "none" };
  if (distinct.length > 1) return { status: "ambiguous", values: distinct };
  return { status: "ok", value: distinct[0] };
};

// ---- the draft ----------------------------------------------------------------------------------------------------
const emptyDraft = (restaurantId, customerPhone) => ({
  restaurantId, customerPhone, category: "", date: "", slot: "", adults: null, children: [], childrenAnswered: false,
  guardianAccompanied: null, pendingCounts: null, status: "collecting", quote: null,
  offerText: "", offerId: null, offerRefused: "",
});

const inputsOf = (draft) => JSON.stringify([draft.category, draft.date, draft.slot, draft.adults, draft.children, draft.childrenAnswered, draft.guardianAccompanied, draft.offerText]);

const slotLabelOf = (service, text) => {
  const wanted = String(text || "").trim().toLowerCase();
  return (service.timeSlots || []).find((slot) => String(slot.label).toLowerCase() === wanted || String(slot.startTime) === wanted) || null;
};

const reply = (draft, extra) => ({
  draft: { category: draft.category, date: draft.date, slot: draft.slot, adults: draft.adults, children: draft.children, guardianAccompanied: draft.guardianAccompanied, status: draft.status },
  ...extra,
});
const ask = (draft, nextQuestion, params = {}, code = null) => reply(draft, { status: "need_info", nextQuestion, params, ...(code ? { code } : {}) });

// deps: getService(text) -> service | null, getPricing(service) -> { unitPrice, childPolicy }, numberEntries() -> entries,
//       today() -> "YYYY-MM-DD", load(), save(draft), clear()
const updateDraft = async (deps, patch = {}) => {
  if (patch.reset === true) { await deps.clear(); return { status: "reset" }; }
  // fresh:true starts a new booking instead of continuing the old draft.
  const draft = (patch.fresh === true ? null : await deps.load()) || emptyDraft(deps.restaurantId, deps.customerPhone);
  const before = inputsOf(draft);
  const wasQuoted = draft.status === "quoted" || draft.status === "confirmed";
  const previousTotal = draft.quote?.total ?? null;
  const entries = deps.numberEntries();
  let error = null; // { nextQuestion, code, params }

  // The customer may name an offer or its code; the server decides whether it can be used.
  if (patch.offer !== undefined) {
    const text = String(patch.offer || "").trim().slice(0, 120);
    if (text !== draft.offerText) { draft.offerText = text; draft.offerId = null; draft.offerRefused = ""; }
  }
  if (patch.category !== undefined && String(patch.category).trim()) {
    const service = await deps.getService(patch.category);
    if (!service || service.active === false) error = { nextQuestion: "ask_service", code: "SERVICE_UNKNOWN" };
    // Rooms and events are priced by room type or package, so they keep their own booking flow.
    else if (service.kind === "room" || service.kind === "event") error = { nextQuestion: "ask_service", code: "SERVICE_NOT_SUPPORTED" };
    else if (service.name !== draft.category) { draft.category = service.name; draft.slot = ""; }
  }
  const service = draft.category ? await deps.getService(draft.category) : null;
  const policy = service ? (await deps.getPricing(service))?.childPolicy : null;
  const bands = bandsOf(policy);

  if (!error && patch.date !== undefined && String(patch.date).trim()) {
    const date = String(patch.date).trim();
    if (!ISO_DATE.test(date) || Number.isNaN(new Date(`${date}T00:00:00Z`).getTime())) error = { nextQuestion: "ask_date", code: "DATE_INVALID" };
    else if (date < deps.today()) error = { nextQuestion: "ask_date", code: "DATE_PAST" };
    else draft.date = date;
  }
  if (!error && patch.slot !== undefined && String(patch.slot).trim() && service) {
    const slot = slotLabelOf(service, patch.slot);
    if (!slot) error = { nextQuestion: "ask_slot", code: "SLOT_INVALID", params: { SLOTS: service.timeSlots.map((item) => item.label).join(", ") } };
    else draft.slot = slot.label;
  }

  // Counts the AI was not sure about: the customer is asked to confirm them in one short question.
  if (!error && patch.proposedCounts) {
    const adults = Number(patch.proposedCounts.adults);
    const kids = Number(patch.proposedCounts.children);
    if (Number.isInteger(adults) && adults >= 1 && Number.isInteger(kids) && kids >= 0) {
      draft.pendingCounts = { adults, children: kids };
      await deps.save(draft);
      return ask(draft, "confirm_counts", { ADULTS: adults, CHILDREN: kids, TOTAL: adults + kids });
    }
    error = { nextQuestion: "ask_count_again", code: "COUNT_UNCLEAR" };
  }
  if (!error && patch.confirmCounts !== undefined && draft.pendingCounts) {
    const pending = draft.pendingCounts;
    draft.pendingCounts = null;
    if (patch.confirmCounts !== true) error = { nextQuestion: "ask_adults", code: "COUNT_REJECTED" };
    else if (!bands.length) { draft.adults = pending.adults + pending.children; draft.children = []; draft.childrenAnswered = true; }
    else if (pending.children === 0) { draft.adults = pending.adults; draft.children = []; draft.childrenAnswered = true; }
    else if (bands.length === 1) { draft.adults = pending.adults; draft.children = [{ band: 0, count: pending.children }]; draft.childrenAnswered = true; }
    else { draft.adults = pending.adults; error = { nextQuestion: "ask_children", code: "CHILD_BAND_UNCLEAR", params: { BANDS: bands.map((band) => band.ageText).join(", ") } }; }
  }

  if (!error && (patch.adults !== undefined || patch.adultsText !== undefined)) {
    let value = patch.adults;
    if (value === undefined) {
      const parsed = parseCount(patch.adultsText, entries);
      if (parsed.status === "ambiguous") error = { nextQuestion: "ask_count_again", code: "COUNT_AMBIGUOUS" };
      else if (parsed.status === "none") error = { nextQuestion: "ask_adults", code: "COUNT_UNCLEAR" };
      else value = parsed.value;
    }
    if (!error) {
      if (!Number.isInteger(Number(value)) || Number(value) < 1) error = { nextQuestion: "ask_adults", code: "ADULTS_REQUIRED" };
      else draft.adults = Number(value);
    }
  }

  if (!error && (patch.children !== undefined || patch.childrenText !== undefined)) {
    let list = patch.children;
    if (list === undefined) {
      const parsed = parseCount(patch.childrenText, entries);
      if (parsed.status === "ambiguous") error = { nextQuestion: "ask_count_again", code: "COUNT_AMBIGUOUS" };
      else if (parsed.status === "none") error = { nextQuestion: "ask_children", code: "COUNT_UNCLEAR" };
      else if (parsed.value === 0) list = [];
      else if (bands.length === 1) list = [{ band: 0, count: parsed.value }];
      else error = { nextQuestion: "ask_children", code: "CHILD_BAND_UNCLEAR" };
    }
    if (!error) {
      if (!Array.isArray(list)) error = { nextQuestion: "ask_children", code: "CHILD_COUNT_INVALID" };
      else {
        const cleaned = [];
        for (const entry of list) {
          const band = findBand(bands, entry?.band);
          if (bands.length && !band) { error = { nextQuestion: "ask_children", code: "UNKNOWN_BAND" }; break; }
          if (!Number.isInteger(entry?.count) || entry.count < 0) { error = { nextQuestion: "ask_children", code: "CHILD_COUNT_INVALID" }; break; }
          if (entry.count > 0) cleaned.push({ band: band ? band.id : 0, count: entry.count });
        }
        if (!error) { draft.children = cleaned; draft.childrenAnswered = true; }
      }
    }
  }
  if (!error && typeof patch.guardianAccompanied === "boolean") draft.guardianAccompanied = patch.guardianAccompanied;

  const changed = inputsOf(draft) !== before;
  if (error) { await deps.save(draft); return ask(draft, error.nextQuestion, error.params || {}, error.code); }

  // Fixed order of questions.
  if (!draft.category) { await deps.save(draft); return ask(draft, "ask_service"); }
  if (!draft.date) { await deps.save(draft); return ask(draft, "ask_date"); }
  if (service.timeSlots?.length && !draft.slot) { await deps.save(draft); return ask(draft, "ask_slot", { SLOTS: service.timeSlots.map((item) => item.label).join(", ") }); }
  if (!draft.adults) { await deps.save(draft); return ask(draft, "ask_adults"); }
  if (bands.length && !draft.childrenAnswered) {
    await deps.save(draft);
    return ask(draft, "ask_children", { BANDS: bands.map((band) => band.ageText).join(", ") });
  }
  const childTotal = draft.children.reduce((sum, entry) => sum + entry.count, 0);
  if (policy?.requiresGuardian && childTotal > 0 && typeof draft.guardianAccompanied !== "boolean") { await deps.save(draft); return ask(draft, "ask_guardian"); }

  const pricing = await deps.getPricing(service);
  const quote = buildQuote({ unitPrice: pricing.unitPrice, adults: draft.adults, children: draft.children, guardianAccompanied: draft.guardianAccompanied, policy });
  if (!quote.ok) { await deps.save(draft); return reply(draft, { status: "error", code: quote.code, quote }); }

  // An offer the customer named lowers the total only while it is active and its conditions are met (step P3.8).
  draft.offerId = null;
  draft.offerRefused = "";
  if (draft.offerText && deps.findOffer) {
    const found = await deps.findOffer(service, draft.offerText);
    if (!found) draft.offerRefused = "OFFER_NOT_FOUND";
    else {
      const refused = deps.offerRefusedReason ? await deps.offerRefusedReason(found, quote.guests) : null;
      if (refused) draft.offerRefused = refused;
      else {
        const applied = deps.applyOffer(found, { unitPrice: pricing.unitPrice, guests: quote.guests });
        if (applied.applied) {
          quote.offer = { id: String(found._id), title: found.title || "", code: found.code || "", discount: applied.discount, breakdown: applied.breakdown };
          quote.totalBeforeOffer = quote.total;
          quote.total = applied.total;
          quote.lines = [...quote.lines, { kind: "offer", title: found.title || "", amount: -applied.discount }];
          draft.offerId = found._id;
        } else {
          // A text-only offer changes no price; the booking still records which offer the customer came for.
          draft.offerId = found._id;
        }
      }
    }
  }
  if (draft.offerRefused) quote.offerRefused = draft.offerRefused;

  // A confirm only counts when nothing else changed in the same request and a quote was already shown.
  if (patch.confirm === true && draft.status === "quoted" && !changed && draft.quote) {
    draft.status = "confirmed";
    await deps.save(draft);
    return reply(draft, { status: "confirmed", quote: draft.quote });
  }
  if (draft.status === "confirmed" && !changed) return reply(draft, { status: "confirmed", quote: draft.quote });
  if (draft.status === "quoted" && !changed && draft.quote) return reply(draft, { status: "quoted", quote: draft.quote, awaitingConfirmation: true });

  draft.quote = quote;
  draft.status = "quoted";
  await deps.save(draft);
  return reply(draft, {
    status: "quoted", quote, awaitingConfirmation: true,
    ...(wasQuoted && previousTotal !== null && previousTotal !== quote.total ? { priceChanged: true, previousTotal } : {}),
  });
};

module.exports = { updateDraft, parseCount, parseEntries, emptyDraft };
