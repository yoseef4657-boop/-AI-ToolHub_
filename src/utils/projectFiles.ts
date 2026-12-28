export type VirtualFileKey = 'index.html' | 'styles.css' | 'app.js';

export interface VirtualProjectFiles {
  'index.html': string;
  'styles.css': string;
  'app.js': string;
}

const STYLE_PLACEHOLDER = '<!-- STYLES_PLACEHOLDER -->';
const SCRIPT_PLACEHOLDER = '<!-- SCRIPT_PLACEHOLDER -->';

/**
 * Splits a single-file HTML project into 3 clean, editable virtual tabs:
 * index.html, styles.css, and app.js — without breaking the original markup.
 */
export function splitProjectHtml(fullHtml: string): VirtualProjectFiles {
  const source = fullHtml || '';
  if (!source.trim()) {
    return {
      'index.html': '<!DOCTYPE html>\n<html lang="ar" dir="rtl">\n<head>\n  <meta charset="UTF-8" />\n  <meta name="viewport" content="width=device-width, initial-scale=1.0" />\n  <title>مشروع جديد</title>\n  <link rel="stylesheet" href="styles.css" />\n</head>\n<body>\n  <main></main>\n  <script src="app.js" defer></script>\n</body>\n</html>',
      'styles.css': '/* أنماط المشروع */\n',
      'app.js': '// منطق وتفاعلات المشروع\n',
    };
  }

  let working = source;
  const styles: string[] = [];
  const scripts: string[] = [];

  // Extract inline <style>...</style> blocks
  working = working.replace(/<style\b[^>]*>([\s\S]*?)<\/style>/gi, (_match, css: string) => {
    const trimmed = css.trim();
    if (trimmed) styles.push(trimmed);
    return styles.length === 1 ? '<link rel="stylesheet" href="styles.css" />' : '';
  });

  // Extract inline <script>...</script> blocks (skip external src= scripts)
  working = working.replace(
    /<script\b(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/gi,
    (_match, js: string) => {
      const trimmed = js.trim();
      if (trimmed) scripts.push(trimmed);
      return scripts.length === 1 ? '<script src="app.js" defer></script>' : '';
    }
  );

  // Tidy excess blank lines left after extraction
  working = working.replace(/\n{3,}/g, '\n\n').trim();

  return {
    'index.html': working,
    'styles.css': styles.length > 0 ? styles.join('\n\n') : '/* لا توجد أنماط CSS مضمّنة منفصلة */\n',
    'app.js': scripts.length > 0 ? scripts.join('\n\n') : '// لا توجد سكربتات JavaScript منفصلة\n',
  };
}

/**
 * Safely merges edited virtual tabs (index.html, styles.css, app.js) back into
 * a standalone runnable HTML document for live sandboxed preview & export.
 */
export function mergeProjectFiles(files: VirtualProjectFiles): string {
  let html = files['index.html'] || '';
  const css = (files['styles.css'] || '').trim();
  const js = (files['app.js'] || '').trim();

  const hasMeaningfulCss =
    css.length > 0 && !/^\/\*.*\*\/$/.test(css.trim());
  const hasMeaningfulJs =
    js.length > 0 && !/^\/\/[^\n]*$/.test(js.trim());

  const styleBlock = hasMeaningfulCss ? `<style>\n${css}\n</style>` : '';
  // Guard against stray closing </script> inside user-edited JS
  const safeJs = js.replace(/<\/script>/gi, '<\\/script>');
  const scriptBlock = hasMeaningfulJs ? `<script>\n${safeJs}\n</script>` : '';

  if (/<link\b[^>]*href=["']styles\.css["'][^>]*\/?>/i.test(html)) {
    html = html.replace(/<link\b[^>]*href=["']styles\.css["'][^>]*\/?>/i, () =>
      styleBlock || STYLE_PLACEHOLDER
    );
  } else if (styleBlock) {
    if (/<\/head>/i.test(html)) {
      html = html.replace(/<\/head>/i, () => `${styleBlock}\n</head>`);
    } else {
      html = `${styleBlock}\n${html}`;
    }
  }

  if (/<script\b[^>]*src=["']app\.js["'][^>]*>\s*<\/script>/i.test(html)) {
    html = html.replace(
      /<script\b[^>]*src=["']app\.js["'][^>]*>\s*<\/script>/i,
      () => scriptBlock || SCRIPT_PLACEHOLDER
    );
  } else if (scriptBlock) {
    if (/<\/body>/i.test(html)) {
      html = html.replace(/<\/body>/i, () => `${scriptBlock}\n</body>`);
    } else {
      html = `${html}\n${scriptBlock}`;
    }
  }

  return html
    .replace(new RegExp(STYLE_PLACEHOLDER, 'g'), '')
    .replace(new RegExp(SCRIPT_PLACEHOLDER, 'g'), '')
    .trim();
}
