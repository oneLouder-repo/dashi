// Lint rule for translated files (alpha 0.9): interface text must come from t(), not be typed inline.
// It checks the places text usually hides: h() children, and the title, placeholder, aria-label,
// alt and label props. It only runs on files listed in src/i18n/done.js.
const PROPS = new Set(['title', 'placeholder', 'aria-label', 'alt', 'label']);
// Brand words and units read the same in every language.
const BRAND = /\b(dashi|Dashi|ms|px)\b/g;
// Search syntax such as tag: and in:maps is typed as-is in every language.
const wordy = (s) => !/^[a-z]+:[a-z]*$/.test(s) && !/^https?:\/\//.test(s) && !/^\/[\w/.-]*$/.test(s) && /\p{L}{2,}/u.test(s.replace(BRAND, ''));
const isText = (node) => (node.type === 'Literal' && typeof node.value === 'string' && wordy(node.value))
  || (node.type === 'TemplateLiteral' && node.quasis.some((q) => wordy(q.value.cooked ?? '')));
const keyName = (p) => (p.key.type === 'Identifier' ? p.key.name : p.key.type === 'Literal' ? String(p.key.value) : null);

const noLiteralText = {
  meta: { type: 'problem', docs: { description: 'Interface text goes through t() in translated files' }, schema: [], messages: { text: 'Interface text "{{text}}" should come from t() (this file is translated; see src/i18n/done.js).' } },
  create(context) {
    const report = (node) => context.report({ node, messageId: 'text', data: { text: (node.type === 'Literal' ? node.value : context.sourceCode.getText(node)).slice(0, 40) } });
    return {
      CallExpression(node) {
        if (node.callee.type !== 'Identifier' || node.callee.name !== 'h') return;
        const [, props, ...children] = node.arguments;
        for (const c of children) if (isText(c)) report(c);
        if (props?.type === 'ObjectExpression') {
          for (const p of props.properties) if (p.type === 'Property' && PROPS.has(keyName(p)) && isText(p.value)) report(p.value);
        }
      },
    };
  },
};

export default { rules: { 'no-literal-text': noLiteralText } };
