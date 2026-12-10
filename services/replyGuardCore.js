// Checks that the AI did not promise something the CRM does not show (step P4.9): payment received, booking confirmed,
// booking saved, payment details sent, or "no proof yet" while a proof is on file. It has no requires and no database,
// so scripts/build-reply-guard.js can paste this exact text into the n8n node "Check AI reply (safety)". The tests and
// the workflow therefore run the same code.
function createReplyGuard(data) {
  const re = {};
  Object.keys(data.patterns).forEach((name) => { re[name] = new RegExp(data.patterns[name].source, data.patterns[name].flags); });
  // A sentence ends at . ! ? the Urdu full stop or a line break.
  const urduStop = String.fromCharCode(0x6d4);
  const sentenceEnd = new RegExp('(?<=[.!?' + urduStop + '\\n])\\s+');
  const splitSentences = (text) => String(text || '').split(sentenceEnd).filter(Boolean);
  // A sentence that asks something or talks about the future is not a claim.
  const claims = (sentences, pattern) => sentences.some((sentence) => !re.questionOrFuture.test(sentence) && pattern.test(sentence));
  const say = (kind, language) => (data.messages[kind][language] || data.messages[kind].en);

  // facts: { hasRecord, anyConfirmed, anyPaymentVerified, proofOnFile, retryAvailable }
  const evaluate = ({ text, language, facts, recentBotReplies }) => {
    const sentences = splitSentences(text);
    const wrongPaid = claims(sentences, re.paidClaim) && !facts.anyPaymentVerified;
    const wrongConfirmed = claims(sentences, re.confirmedClaim) && !facts.anyConfirmed;
    const wrongSaved = claims(sentences, re.savedClaim) && !facts.hasRecord;
    const detailsWereSent = (recentBotReplies || []).slice(0, 4).some((reply) => re.paymentDetailsInChat.test(String(reply || '')));
    const wrongPaymentDetails = claims(sentences, re.paymentDetailsSentClaim) && !detailsWereSent;
    const wrongNoProof = claims(sentences, re.noProofClaim) && facts.proofOnFile;
    if (!wrongPaid && !wrongConfirmed && !wrongSaved && !wrongNoProof && !wrongPaymentDetails) return { guarded: false, reason: '', reply: '' };
    let kind;
    let reason;
    if (!facts.hasRecord) { kind = facts.retryAvailable ? 'notSavedRetry' : 'noRecord'; reason = 'booking_not_saved'; }
    else if (wrongPaymentDetails) { kind = 'paymentDetailsPending'; reason = 'payment_details_not_sent'; }
    else if (facts.proofOnFile) { kind = 'proofReceived'; reason = wrongNoProof ? 'proof_on_file' : 'proof_received'; }
    else if (wrongPaid) { kind = 'needProof'; reason = 'payment_not_verified'; }
    else { kind = 'pending'; reason = 'booking_pending'; }
    return { guarded: true, reason, reply: say(kind, language) };
  };
  return { evaluate, splitSentences };
}

module.exports = { createReplyGuard };
