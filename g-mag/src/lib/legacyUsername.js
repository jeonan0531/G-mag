// Encode the original name directly, independent of article order or cohort.
function legacyUsername(name) {
  return "legacy-" + Array.from(name.normalize("NFC"), c => c.codePointAt(0).toString(36)).join("-");
}

module.exports = { legacyUsername };
