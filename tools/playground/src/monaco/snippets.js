function isInsideComponentClass(monaco, model, position) {
	const text = model.getValueInRange(
		new monaco.Range(
			1,
			1,
			position.lineNumber,
			position.column
		)
	);

	const matches = [
		...text.matchAll(
			/class\s+\w+(?:\s+extends\s+\w+)?\s*\{/g
		),
	];

	if (!matches.length) {
		return false;
	}

	const lastMatch = matches[matches.length - 1];

	const classBody = text.slice(
		lastMatch.index + lastMatch[0].length
	);

	let depth = 1;

	for (const char of classBody) {
		if (char === "{") depth++;
		if (char === "}") depth--;
	}

	return depth > 0;
}

export function registerOwlSnippets(monaco) {
	return monaco.languages.registerCompletionItemProvider(
		"javascript",
		{
			triggerCharacters: ["c", "p", "s"],

			provideCompletionItems(model, position) {
				const suggestions = [];

				suggestions.push({
					label: "Component class",

					detail: "OWL Component",

					kind:
						monaco.languages.CompletionItemKind.Snippet,

					insertTextRules:
						monaco.languages
							.CompletionItemInsertTextRule
							.InsertAsSnippet,

					insertText: [
						"class ${1:MyComponent} {",
						'  static template = "${2:my.template}";',
						"",
						"  setup() {",
						"    ${3}",
						"  }",
						"}",
					].join("\n"),
				});

				suggestions.push({
					label: "Provider class",

					detail: "OWL provider",

					kind:
						monaco.languages.CompletionItemKind.Snippet,

					insertTextRules:
						monaco.languages
							.CompletionItemInsertTextRule
							.InsertAsSnippet,

					insertText: [
						"class ${1:MyProvider} {",
						"  setup() {",
						"    ${2}",
						"  }",
						"}",
					].join("\n"),
				});

				if (
					isInsideComponentClass(
						monaco,
						model,
						position
					)
				) {
					suggestions.push({
						label: "setup",

						detail: "OWL setup method",

						kind:
							monaco.languages
								.CompletionItemKind.Snippet,

						insertTextRules:
							monaco.languages
								.CompletionItemInsertTextRule
								.InsertAsSnippet,

						insertText: [
							"setup() {",
							"  ${1}",
							"}",
						].join("\n"),
					});
				}

				return {
					suggestions,
				};
			},
		}
	);
}
