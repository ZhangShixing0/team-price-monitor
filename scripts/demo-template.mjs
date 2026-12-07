// The public site includes an actual merchant review. The demos use invented offers.
export function demoTemplate(html) {
  const template = html.replace(
    /^[ \t]*<!-- review-online:start -->\r?\n[\s\S]*?^[ \t]*<!-- review-online:end -->(?:\r?\n|$)/gm,
    ''
  );
  if (template.includes('<!-- review-online:')) throw new Error('线上核对内容的模板标记不完整。');
  return template;
}
