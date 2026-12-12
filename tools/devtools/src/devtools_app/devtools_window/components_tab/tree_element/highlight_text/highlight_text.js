const { useProps, types: t } = owl;

export class HighlightText {
  static template = "utils.HighlightText";
  static highlightClass = "highlight-search";

  props = useProps({ originalText: t.function(), searchValue: t.function() });

  splitText() {
    const text = this.props.originalText();
    const search = this.props.searchValue();
    const splitText = this.splitFuzzySearch(text, search);
    return search.length && splitText.length > 1 ? splitText : [text];
  }

  // Logic to split the text to highlight it according to a fuzzy search pattern
  splitFuzzySearch(text, search) {
    if (!search || search.length === 0) {
      return [text];
    }
    let splits = [""];
    let searchIndex = 0;
    for (const letter of text) {
      if (
        !(searchIndex >= search.length) &&
        (letter === search[searchIndex] || letter === search[searchIndex].toUpperCase())
      ) {
        if (splits.length % 2) {
          splits.push(letter);
        } else {
          splits[splits.length - 1] += letter;
        }
        searchIndex++;
      } else {
        if (splits.length % 2) {
          splits[splits.length - 1] += letter;
        } else {
          splits.push(letter);
        }
      }
    }
    return splits;
  }
}
