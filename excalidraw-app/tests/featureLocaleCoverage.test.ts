import ts from "typescript";

const views = import.meta.glob<string>(
  "../{comments,presentation}/**/!(*.test).tsx",
  {
    eager: true,
    query: "?raw",
    import: "default",
  },
);

const displayProps = new Set([
  "alt",
  "label",
  "title",
  "placeholder",
  "aria-label",
  "aria-description",
  "aria-valuetext",
]);

it("localizes visible text and accessible labels in the review and presentation views", () => {
  const missed: string[] = [];
  expect(Object.keys(views).length).toBeGreaterThanOrEqual(4);

  for (const [file, source] of Object.entries(views)) {
    const tree = ts.createSourceFile(
      file,
      source,
      ts.ScriptTarget.Latest,
      true,
      ts.ScriptKind.TSX,
    );
    function check(text: string, node: ts.Node) {
      const words = text.match(/[A-Za-z]+/g) ?? [];
      // Standalone keycaps, file formats, numbers and symbols are language-neutral.
      if (
        words.some(
          (word) =>
            !/^(?:[A-Z]|Ctrl|Cmd|Shift|Alt|Esc|Enter|Home|End|Space|Tab|JSON|SVG|HTML)$/.test(
              word,
            ),
        )
      ) {
        const { line } = tree.getLineAndCharacterOfPosition(
          node.getStart(tree),
        );
        missed.push(`${file}:${line + 1} ${text.trim()}`);
      }
    }
    function checkValue(node: ts.Node | undefined) {
      if (!node) {
        return;
      }
      if (ts.isStringLiteralLike(node)) {
        check(node.text, node);
      } else if (
        ts.isJsxExpression(node) ||
        ts.isParenthesizedExpression(node)
      ) {
        checkValue(node.expression);
      } else if (ts.isConditionalExpression(node)) {
        checkValue(node.whenTrue);
        checkValue(node.whenFalse);
      } else if (ts.isTemplateExpression(node)) {
        check(node.head.text, node.head);
        node.templateSpans.forEach((span) => {
          checkValue(span.expression);
          check(span.literal.text, span.literal);
        });
      } else if (ts.isBinaryExpression(node)) {
        const operator = node.operatorToken.kind;
        if (operator === ts.SyntaxKind.PlusToken) {
          checkValue(node.left);
          checkValue(node.right);
        } else if (
          operator === ts.SyntaxKind.BarBarToken ||
          operator === ts.SyntaxKind.AmpersandAmpersandToken ||
          operator === ts.SyntaxKind.QuestionQuestionToken
        ) {
          checkValue(node.right);
        }
      }
    }
    function visit(node: ts.Node) {
      if (ts.isJsxText(node)) {
        check(node.text, node);
      } else if (
        ts.isJsxAttribute(node) &&
        displayProps.has(node.name.getText(tree))
      ) {
        checkValue(node.initializer);
      } else if (ts.isJsxExpression(node) && !ts.isJsxAttribute(node.parent)) {
        checkValue(node.expression);
      } else if (
        ts.isVariableDeclaration(node) &&
        displayProps.has(node.name.getText(tree))
      ) {
        checkValue(node.initializer);
      } else if (
        ts.isPropertyAssignment(node) &&
        node.name.getText(tree) === "message"
      ) {
        checkValue(node.initializer);
      }
      ts.forEachChild(node, visit);
    }
    visit(tree);
  }
  expect(missed).toEqual([]);
});
