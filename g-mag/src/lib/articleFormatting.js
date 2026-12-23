// Both the migration and the editor can encounter the original nested markup.
function normalizeLegacyFormatting(root) {
  const blocks = "p,div,h1,h2,h3,h4,h5,h6,ul,ol,li,blockquote,table,figure,hr";
  for (const mark of root.querySelectorAll("mark")) {
    if (!mark.querySelector(blocks)) continue;
    const nodes = [...mark.childNodes];
    for (const child of nodes) {
      if (child.nodeType === 1 && child.matches(blocks + ",mark")) continue;
      if (!child.textContent.trim()) continue;
      const inline = root.ownerDocument.createElement("mark");
      child.replaceWith(inline);
      inline.append(child);
    }
    mark.replaceWith(...mark.childNodes);
  }
  for (const center of root.querySelectorAll("h2 > div.article-center, h3 > div.article-center")) {
    center.parentElement.classList.add("article-center");
    center.replaceWith(...center.childNodes);
  }
}

module.exports = { normalizeLegacyFormatting };
